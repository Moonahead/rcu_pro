// 云函数：同桌开局（创建共享牌桌，让同桌四人都能在录分页看到自己）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

// 确保集合存在（已存在则忽略）
async function ensureCollection(name) {
  try {
    await db.createCollection(name)
  } catch (e) {
    // 已存在，忽略
  }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  const { action, players } = event || {}

  const meRes = await db.collection('players').where({ openid: OPENID }).limit(1).get()
  const me = meRes.data[0]
  if (!me) return { ok: false, msg: '请先登录' }

  await ensureCollection('tables')
  const tables = db.collection('tables')

  // 开局：发起人选齐 4 人后创建进行中的牌桌
  if (action === 'start') {
    const list = Array.isArray(players) ? players : []
    if (list.length !== 4) return { ok: false, msg: '需 4 位选手' }
    const ids = list.map((p) => p.playerId)
    if (new Set(ids).size !== 4) return { ok: false, msg: '四席不可重复' }
    if (!ids.includes(me._id)) return { ok: false, msg: '发起人必须在席' }

    // 关闭自己此前发起、仍在进行中的牌桌
    const old = await tables.where({ status: 'playing', creatorOpenid: OPENID }).get()
    await Promise.all(
      old.data.map((t) =>
        tables.doc(t._id).update({ data: { status: 'abandoned', updatedAt: Date.now() } })
      )
    )

    // 取四人的 openid，供同桌查询「我所在的牌桌」
    const docs = await Promise.all(ids.map((id) => db.collection('players').doc(id).get()))
    const openids = docs.map((d) => d.data && d.data.openid).filter(Boolean)

    const now = Date.now()
    const add = await tables.add({
      data: {
        creatorId: me._id,
        creatorOpenid: OPENID,
        openids,
        seats: list.map((p) => ({
          playerId: p.playerId,
          name: p.name || '',
          dan: p.dan || '',
          wind: p.wind || '',
          score: '',
        })),
        status: 'playing',
        createdAt: now,
        startedAt: now,
        updatedAt: now,
      },
    })
    return { ok: true, tableId: add._id }
  }

  // 查询我当前参与、进行中的牌桌
  if (action === 'current') {
    const res = await tables
      .where({ status: 'playing', openids: OPENID })
      .orderBy('startedAt', 'desc')
      .limit(1)
      .get()
    const t = res.data[0]
    if (!t) return { ok: true, table: null }
    return {
      ok: true,
      table: {
        tableId: t._id,
        creatorId: t.creatorId,
        seats: t.seats || [],
        startedAt: t.startedAt,
      },
    }
  }

  return { ok: false, msg: '未知操作' }
}
