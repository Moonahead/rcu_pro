// 云函数：微信一键登录（openid 身份），首次自动建档，头像非必须
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

// 简单字符串哈希（用于生成确定性的选手编号/默认昵称后缀）
function hash(s) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

exports.main = async () => {
  const { OPENID } = cloud.getWXContext()
  const players = db.collection('players')
  const res = await players.where({ openid: OPENID }).limit(1).get()
  let player = res.data[0] || null

  if (!player) {
    // 首次登录：自动建档。头像非必须 —— avatar 留空，前端用昵称首字 + 哈希色占位
    const now = Date.now()
    const uid = String(10000 + (hash(OPENID) % 90000))
    const doc = {
      openid: OPENID,
      uid,
      name: '雀友' + uid.slice(-4),
      avatar: '',
      bio: '',
      dan: '新人',
      danPoint: 0,
      danPointMax: 120,
      rating: 1500,
      matches: 0,
      topRate: 0,
      top2Rate: 0,
      lastRate: 0,
      avgRank: 0,
      totalPt: 0,
      hasFirstRank: false,
      createdAt: now,
      updatedAt: now,
    }
    const addRes = await players.add({ data: doc })
    player = Object.assign({ _id: addRes._id }, doc)
    return { openid: OPENID, player, isNew: true }
  }

  return { openid: OPENID, player, isNew: false }
}
