// 云函数：抓取 RCU Pro 榜单数据（meta + players），精简后写入云数据库
// 数据源为公开静态 JSON：http://rcu-league.com/rcu-pro/data/
// 建议配置定时触发器每日刷新（见 config.json）
const cloud = require('wx-server-sdk')
const http = require('http')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const BASE = 'http://rcu-league.com/rcu-pro/data/'

// 模拟模式个人档案使用的演示选手（中田花落）
const DEMO_UID = '22226'

// 每位选手保留的最近对局数（供榜单卡片画环状图 / 趋势 / 选四圣兽背景）
const HISTORY_KEEP = 20

function round1(v) {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0
}

// 用完整 history 计算最长连续连对 / 连续避四（不受快照只保留 20 局的限制）
function streaks(hist) {
  let maxTop2 = 0
  let runTop2 = 0
  let maxAvoid4 = 0
  let runNo4 = 0
  hist.forEach((x) => {
    const r = Number(x.rank) || 0
    if (!r) return
    if (r < 2.5) {
      runTop2++
      if (runTop2 > maxTop2) maxTop2 = runTop2
    } else {
      runTop2 = 0
    }
    if (r !== 4) {
      runNo4++
      if (runNo4 > maxAvoid4) maxAvoid4 = runNo4
    } else {
      runNo4 = 0
    }
  })
  return { maxTop2, maxAvoid4 }
}

// 无依赖 http GET，返回解析后的 JSON
// 注意：站点走 CDN，不加随机参数会命中原有缓存（抓到旧数据），必须 cache-bust
function getJSON(url) {
  const full = url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now()
  return new Promise((resolve, reject) => {
    http
      .get(full, { headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } }, (res) => {
        if (res.statusCode !== 200) {
          reject(new Error('HTTP ' + res.statusCode + ' ' + full))
          res.resume()
          return
        }
        let raw = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (raw += c))
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw))
          } catch (e) {
            reject(new Error('JSON 解析失败: ' + e.message))
          }
        })
      })
      .on('error', reject)
  })
}

// 确保集合存在（已存在则忽略报错）
async function ensureCollection(name) {
  try {
    await db.createCollection(name)
  } catch (e) {
    // 已存在，忽略
  }
}

exports.main = async () => {
  const [meta, playersRaw] = await Promise.all([
    getJSON(BASE + 'meta.json'),
    getJSON(BASE + 'players.json'),
  ])

  // 只保留榜单/卡片实际用到的字段（原始 players.json 带大量冗余字段，会撑爆单文档）
  const FIELDS = [
    'uid', 'name', 'avatar', 'level', 'dp', 'dp_max', 'r', 'games',
    'first_rate', 'top2_rate', 'last_rate', 'avg_rank', 'cert', 'slogan',
  ]

  // 每位选手都带最近 20 局压缩序列（全量约 360KB，仍在单文档/云函数返回限制内）
  const players = playersRaw.map((p) => {
    const core = {}
    FIELDS.forEach((k) => {
      if (p[k] !== undefined && p[k] !== null) core[k] = p[k]
    })
    core.avatarUrl = 'https://rcu-league.com/rcu-pro/images/players/' + (p.avatar || '')
    const full = Array.isArray(p.history) ? p.history : []
    if (full.length) {
      const hist = full.slice(-HISTORY_KEEP)
      const st = streaks(full)
      // 并行数组压缩存储：rank / 段位点 / 单局PT / Rating
      core.h = {
        rank: hist.map((x) => Math.round(Number(x.rank) || 0)),
        dp: hist.map((x) => round1(x.dp)),
        pt: hist.map((x) => round1(x.pt)),
        r: hist.map((x) => round1(x.r)),
        maxTop2: st.maxTop2,
        maxAvoid4: st.maxAvoid4,
      }
    }
    return core
  })

  const now = db.serverDate()

  await ensureCollection('league_meta')
  await ensureCollection('league_ranking')

  // 元数据
  await db.collection('league_meta').doc('current').set({
    data: Object.assign({}, meta, { syncedAt: now }),
  })

  // 榜单快照：单文档存精简后的玩家数组（段位榜 + Rating 榜共用此数据，小程序端本地排序/筛选）
  await db.collection('league_ranking').doc('current').set({
    data: {
      generated_at: meta.generated_at,
      syncedAt: now,
      players,
    },
  })

  // 演示选手完整档案（含 history）+ 最近对局，供模拟模式的个人档案页使用
  const demo = playersRaw.find((p) => String(p.uid) === DEMO_UID)
  let demoRecent = []
  if (demo) {
    // 只抓最近一个月，减少云函数耗时（演示档案的最近对局够用即可）
    const months = (meta.months || []).slice(0, 1)
    for (const month of months) {
      if (demoRecent.length >= 20) break
      try {
        const rows = await getJSON(BASE + 'matches/' + month + '.json')
        rows.forEach((m) => {
          const mine = (m.players || []).find((x) => String(x.uid) === DEMO_UID)
          if (mine) {
            demoRecent.push({
              time: m.time,
              table: m.table || '',
              score: mine.score,
              rank: mine.rank,
              pt: mine.pt,
              dp: mine.dp_after,
              dpMax: mine.dp_max || 0,
            })
          }
        })
      } catch (e) {
        // 单月失败不影响其它月份
      }
    }
    demoRecent.sort((a, b) => String(b.time).localeCompare(String(a.time)))
    demoRecent = demoRecent.slice(0, 20)

    await db.collection('league_ranking').doc('profile_' + DEMO_UID).set({
      data: {
        generated_at: meta.generated_at,
        syncedAt: now,
        profile: Object.assign({}, demo, {
          avatarUrl: 'https://rcu-league.com/rcu-pro/images/players/' + (demo.avatar || ''),
        }),
        recent: demoRecent,
      },
    })
  }

  return {
    ok: true,
    playerCount: players.length,
    matchCount: meta.match_count,
    generatedAt: meta.generated_at,
    demoMatches: demoRecent.length,
    // 精简后体积，供评估云数据库占用
    bytes: JSON.stringify(players).length,
  }
}
