// 只读取官网公开数据，不读取当前登录用户，不重算段位 / Rating。
const cloud = require('wx-server-sdk')
const https = require('https')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database({ throwOnNotFound: false })
const BASE = 'https://rcu-league.com/rcu-pro/'
const TTL = 5 * 60 * 1000
let sourceCache = null
let pending = null

function getJSON(path) {
  return new Promise((resolve, reject) => {
    let timer
    const request = https.get(BASE + path + '?t=' + Date.now(), {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    }, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        reject(new Error('HTTP ' + res.statusCode))
        return
      }
      let raw = ''
      let bytes = 0
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        bytes += Buffer.byteLength(chunk)
        if (bytes > 16 * 1024 * 1024) request.destroy(new Error('源站响应过大'))
        else raw += chunk
      })
      res.on('error', reject)
      res.on('end', () => {
        try { resolve(JSON.parse(raw)) } catch (error) { reject(error) }
      })
    })
    // 总超时（不只是 socket 空闲超时），避免详情页无限等待。
    timer = setTimeout(() => request.destroy(new Error('源站请求超时')), 12000)
    request.on('close', () => clearTimeout(timer))
    request.on('error', reject)
  })
}

async function loadSource(force, expectedVersion) {
  if (!force && sourceCache && Date.now() - sourceCache.at < TTL &&
      (!expectedVersion || sourceCache.meta.generated_at === expectedVersion)) return sourceCache
  if (pending) return pending
  pending = Promise.all([getJSON('data/meta.json'), getJSON('data/players.json')])
    .then(([meta, players]) => {
      if (!meta || !meta.generated_at || !Array.isArray(players)) throw new Error('源站档案格式异常')
      sourceCache = { meta, players, at: Date.now() }
      return sourceCache
    }).finally(() => { pending = null })
  return pending
}

exports.main = async (event = {}) => {
  const uid = String(event.uid == null ? '' : event.uid)
  if (!/^\d{1,12}$/.test(uid)) return { ok: false, code: 'INVALID_UID', msg: '无效的选手 UID' }
  try {
    // 与榜单版本对照；旧的固定演示档案没有 fetchedAt，不会被误当作有效缓存。
    const [ranking, cached] = await Promise.all([
      db.collection('league_ranking').doc('current').get().catch(() => null),
      db.collection('league_ranking').doc('profile_' + uid).get().catch(() => null),
    ])
    const version = ranking && ranking.data && ranking.data.generated_at
    const data = cached && cached.data
    if (!event.refresh && data && data.profile && String(data.profile.uid) === uid &&
        Array.isArray(data.profile.history) && Number.isFinite(data.fetchedAt) &&
        Date.now() - data.fetchedAt >= 0 && Date.now() - data.fetchedAt < TTL &&
        (!version || version === data.generated_at)) {
      return { ok: true, profile: data.profile, generated_at: data.generated_at, fetchedAt: data.fetchedAt }
    }
    const source = await loadSource(!!event.refresh, version)
    const player = source.players.find((p) => String(p.uid) === uid)
    if (!player) return { ok: false, code: 'NOT_FOUND', msg: '官网暂未找到这位选手' }
    // 防止误用不完整的源站响应；空 history 数组是合法的无历史档案。
    if (!Array.isArray(player.history)) throw new Error('源站缺少历史记录字段')
    const profile = Object.assign({}, player, {
      avatarUrl: player.avatar ? BASE + 'images/players/' + encodeURIComponent(player.avatar) : '',
    })
    const result = {
      profile,
      generated_at: source.meta.generated_at,
      fetchedAt: source.at,
    }
    // 缓存写入失败不影响展示真实官网档案；函数返回值不含云数据库内部字段。
    await db.collection('league_ranking').doc('profile_' + uid).set({ data: result })
      .catch((error) => console.warn('[siteProfile] cache write failed', error))
    return Object.assign({ ok: true }, result)
  } catch (error) {
    console.error('[siteProfile] source unavailable', error)
    return { ok: false, code: 'SOURCE_UNAVAILABLE', msg: '官网档案暂时读取失败，请稍后重试' }
  }
}
