// 云函数：玩家列表（录分选人用）
// 返回全部注册玩家；带 checkIn（在店）状态，在店玩家在前端可置顶展示
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async (event) => {
  const { keyword = '' } = event || {}
  const players = db.collection('players')
  let query = players
  if (keyword) {
    query = players.where({
      name: db.RegExp({ regexp: keyword, options: 'i' }),
    })
  }
  const res = await query.limit(100).get()
  const now = Date.now()

  // 只返回公开字段；checkIn 过期视为离店
  // 字段同时供录分选人与站内天梯榜单使用
  const list = res.data
    .map((p) => {
      const c = p.checkIn
      const inStore = !!(c && c.expiresAt > now)
      return {
        id: p._id,
        name: p.name || '未命名',
        avatar: p.avatar || '',
        uid: p.uid || '',
        dan: p.dan || '新人',
        danPoint: p.danPoint || 0,
        danPointMax: p.danPointMax || 120,
        rating: p.rating != null ? p.rating : 1500,
        matches: p.matches || 0,
        topRate: p.topRate || 0,
        top2Rate: p.top2Rate || 0,
        lastRate: p.lastRate || 0,
        avgRank: p.avgRank || 0,
        totalPt: p.totalPt || 0,
        inStore,
        location: inStore ? c.locationName : '',
        lastPlayedAt: p.lastPlayedAt || 0,
      }
    })
    // 在店在前；店内再按签到时间近的在前（此处按返回顺序近似）；其余按最近活跃在前
    .sort((a, b) => {
      if (a.inStore !== b.inStore) return a.inStore ? -1 : 1
      return (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0)
    })

  // 店铺聚合（当前有人签到的店铺）
  const locations = {}
  list.forEach((p) => {
    if (p.inStore && p.location) locations[p.location] = (locations[p.location] || 0) + 1
  })

  return { ok: true, list, locations }
}
