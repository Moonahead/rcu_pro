// 云函数：创建 / 更新玩家档案（字段与 login 建档一致：平铺字段）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

function hash(s) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  const { nickname, avatarUrl } = event || {}

  // 部分更新：只传昵称只改昵称，只传头像只改头像
  const patch = {}
  if (nickname !== undefined) {
    const name = String(nickname || '').trim()
    if (name.length < 2 || name.length > 10) {
      return { ok: false, msg: '昵称需 2-10 字' }
    }
    if (!/[0-9a-zA-Z\u4e00-\u9fa5]/.test(name)) {
      return { ok: false, msg: '昵称不能为纯符号' }
    }
    patch.name = name
  }
  if (avatarUrl !== undefined) {
    patch.avatar = String(avatarUrl || '')
  }
  if (!Object.keys(patch).length) {
    return { ok: false, msg: '无更新内容' }
  }

  const players = db.collection('players')
  const exist = await players.where({ openid: OPENID }).limit(1).get()

  if (exist.data.length) {
    const id = exist.data[0]._id
    await players.doc(id).update({
      data: Object.assign({}, patch, { updatedAt: db.serverDate() }),
    })
    return { ok: true, playerId: id, created: false }
  }

  const now = db.serverDate()
  const addRes = await players.add({
    data: Object.assign({
      openid: OPENID,
      bio: '',
      uid: String(10000 + (hash(OPENID) % 90000)),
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
    }, patch, { name: patch.name || '雀友' + String(1000 + (hash(OPENID) % 9000)), avatar: patch.avatar || '' }),
  })
  return { ok: true, playerId: addRes._id, created: true }
}
