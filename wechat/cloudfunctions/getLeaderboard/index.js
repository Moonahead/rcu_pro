// 云函数：读取榜单快照（服务端读，绕开数据库前端权限与 1MB 文档读取限制）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database({ throwOnNotFound: false })

exports.main = async () => {
  const r = await db.collection('league_ranking').doc('current').get()
  const d = r && r.data
  if (!d || !Array.isArray(d.players) || !d.players.length) {
    return { ok: false, msg: '榜单快照不存在，请先运行 fetchRanking' }
  }
  return {
    ok: true,
    generated_at: d.generated_at || '',
    syncedAt: d.syncedAt || null,
    players: d.players,
  }
}
