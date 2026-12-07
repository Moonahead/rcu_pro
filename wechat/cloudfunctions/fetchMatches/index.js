// 云函数：抓取站点月度对局数据（data/matches/<month>.json）写入 site_matches
// 每月一个文档（_id = month），精简只保留卡片/档案需要的字段
// 入参 months: ['2026-11', ...] 可选；不传则只抓最新一个月
const cloud = require('wx-server-sdk')
const http = require('http')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const BASE = 'http://rcu-league.com/rcu-pro/data/'

function getJSON(url) {
  // 站点走 CDN，必须加随机参数避免抓到缓存旧数据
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

async function ensureCollection(name) {
  try {
    await db.createCollection(name)
  } catch (e) {
    // 已存在，忽略
  }
}

// 单场对局 → 精简结构（去掉规则中间量，控制文档体积）
function trimMatch(m) {
  return {
    id: m.id,
    time: m.time,
    table: m.table || '',
    players: (m.players || []).map((p) => ({
      uid: p.uid,
      score: p.score,
      rank: p.rank,
      pt: p.pt,
      dpAfter: p.dp_after,
      dpMax: p.dp_max,
      level: p.level,
    })),
  }
}

exports.main = async (event) => {
  const { months } = event || {}
  const meta = await getJSON(BASE + 'meta.json')
  const allMonths = meta.months || []
  // 默认只抓最新一个月，避免一次执行过久；可传 months 批量补齐
  const targets = Array.isArray(months) && months.length ? months : allMonths.slice(0, 1)

  await ensureCollection('site_matches')
  const now = Date.now()
  const done = []

  for (const month of targets) {
    if (!/^\d{4}-\d{2}$/.test(String(month))) continue
    try {
      const rows = await getJSON(BASE + 'matches/' + month + '.json')
      const matches = (rows || []).map(trimMatch)
      await db.collection('site_matches').doc(String(month)).set({
        data: {
          month: String(month),
          generatedAt: meta.generated_at || '',
          count: matches.length,
          syncedAt: now,
          matches,
        },
      })
      done.push({ month, count: matches.length })
    } catch (e) {
      done.push({ month, error: (e && e.message) || String(e) })
    }
  }

  return {
    ok: true,
    total: done.reduce((n, d) => n + (d.count || 0), 0),
    months: done,
  }
}
