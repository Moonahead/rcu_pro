// 云函数：按 uid 查询站点最近对局（读 site_matches 月度文档，内存过滤）
// 入参：uid（必填）、limit（默认 20）、months（可选，默认取最近 3 个月）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database({ throwOnNotFound: false })

exports.main = async (event) => {
  const { uid, limit = 20, months } = event || {}
  if (uid === undefined || uid === null || uid === '') {
    return { ok: false, msg: '缺少 uid' }
  }

  let picks = Array.isArray(months) && months.length ? months : null
  if (!picks) {
    const metaRes = await db.collection('league_meta').doc('current').get()
    const all = (metaRes.data && metaRes.data.months) || []
    picks = all.slice(0, 3)
  }

  const docs = await Promise.all(
    picks.map((m) =>
      db.collection('site_matches').doc(String(m)).get().catch(() => null)
    )
  )

  const rows = []
  docs.forEach((r) => {
    const d = r && r.data
    if (!d || !Array.isArray(d.matches)) return
    d.matches.forEach((m) => {
      const mine = (m.players || []).find((p) => String(p.uid) === String(uid))
      if (!mine) return
      rows.push({
        time: m.time,
        table: m.table || '',
        score: mine.score,
        rank: mine.rank,
        pt: mine.pt,
        dp: mine.dpAfter,
        dpMax: mine.dpMax,
      })
    })
  })

  rows.sort((a, b) => String(b.time).localeCompare(String(a.time)))
  const n = Math.max(1, Math.min(100, Number(limit) || 20))
  return { ok: true, total: rows.length, list: rows.slice(0, n) }
}
