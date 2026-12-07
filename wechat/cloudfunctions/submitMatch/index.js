// 云函数：提交对局（四人半庄录分 + 结算 + 落库）
const cloud = require('wx-server-sdk')
const { settle, DAN_TABLE } = require('./engine')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
// throwOnNotFound=false：事务里 doc.get 读不到记录时返回 data 为空，而不是直接抛错
const db = cloud.database({ throwOnNotFound: false })

function round1(v) {
  return Math.round(v * 10) / 10
}

// 段位点上限（昇段点），用于前端进度条；麒麟位按十段上限展示
function danPointMax(dan) {
  if (dan === '麒麟位') return 1920
  const t = DAN_TABLE[dan]
  return (t && t.promote) || 120
}

// 增量更新比率：oldRate 为旧比率（0-1），prevCount 为旧对局数
function mixRate(oldRate, prevCount, hit, nextCount) {
  const v = ((Number(oldRate) || 0) * prevCount + (hit ? 1 : 0)) / nextCount
  return Math.round(v * 10000) / 10000
}

// 集合不存在时自动创建（首次使用 matches 集合时必需）
async function ensureCollection(name) {
  try {
    await db.createCollection(name)
  } catch (e) {
    // 已存在会报错，忽略
  }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  const { seats, remark = '', tableId } = event || {}

  // 1. 基础校验
  if (!Array.isArray(seats) || seats.length !== 4) {
    return { ok: false, msg: '需 4 席玩家' }
  }
  const ids = seats.map((s) => s.playerId)
  if (new Set(ids).size !== 4) {
    return { ok: false, msg: '四席不可重复' }
  }

  let total = 0
  for (const s of seats) {
    const sc = Number(s.score)
    // 日麻终局点数可能为负（箱下），只校验为整数并限制极端值
    if (!Number.isInteger(sc) || Math.abs(sc) > 1000000) {
      return { ok: false, msg: '点数需为整数' }
    }
    total += sc
  }
  if (total !== 100000) {
    return { ok: false, msg: '四家点数合计需等于 100000（当前 ' + total + '）' }
  }

  // 2. 发起人必须在席
  const meRes = await db.collection('players').where({ openid: OPENID }).limit(1).get()
  if (!meRes.data.length) {
    return { ok: false, msg: '请先登录' }
  }
  const myId = meRes.data[0]._id
  if (!ids.includes(myId)) {
    return { ok: false, msg: '发起人必须在席' }
  }

  // 3. 读 4 玩家当前状态
  let players
  try {
    const reads = await Promise.all(ids.map((id) => db.collection('players').doc(id).get()))
    if (reads.some((r) => !r.data)) {
      return { ok: false, msg: '有玩家档案不存在，无法结算' }
    }
    players = reads.map((r, i) => {
      const p = r.data
      return {
        id: p._id,
        name: p.name || '未命名',
        dan: p.dan || '新人',
        danPoint: p.danPoint || 0,
        rating: p.rating != null ? p.rating : 1500,
        matches: p.matches || 0,
        totalPt: p.totalPt || 0,
        topRate: p.topRate || 0,
        top2Rate: p.top2Rate || 0,
        validRate: p.validRate || 0,
        avgRank: p.avgRank || 0,
        hasFirstRank: !!p.hasFirstRank,
        score: Number(seats[i].score),
      }
    })
  } catch (e) {
    console.error('[submitMatch] read players failed', e)
    return { ok: false, msg: '读取玩家数据失败：' + ((e && (e.errMsg || e.message)) || e) }
  }

  // 4. 结算
  let settlement
  try {
    settlement = settle(players)
  } catch (e) {
    console.error('[submitMatch] settle failed', e)
    return { ok: false, msg: '结算计算失败：' + ((e && e.message) || e) }
  }

  // 首次使用时集合可能还不存在
  await ensureCollection('matches')
  if (tableId) await ensureCollection('tables')

  // 5. 事务写入 matches + 更新 4 玩家派生缓存
  try {
    const result = await db.runTransaction(async (transaction) => {
      // 事务内不使用 db.serverDate()，统一用数值时间戳
      const now = Date.now()

      // 若来自共享牌桌：事务内校验牌桌仍在进行中，避免同桌多人重复结算
      let tableRef = null
      if (tableId) {
        const tRes = await transaction.collection('tables').doc(tableId).get()
        const t = tRes && tRes.data
        if (!t) throw new Error('TABLE_MISSING')
        if (t.status !== 'playing') throw new Error('TABLE_CLOSED')
        if (!(t.openids || []).includes(OPENID)) throw new Error('NOT_IN_TABLE')
        const tableIds = (t.seats || []).map((s) => s.playerId).sort().join(',')
        if (tableIds !== ids.slice().sort().join(',')) throw new Error('SEATS_MISMATCH')
        tableRef = transaction.collection('tables').doc(tableId)
      }

      const matchAdd = await transaction.collection('matches').add({
        data: {
          playedAt: now,
          createdBy: OPENID,
          createdAt: now,
          remark: String(remark || '').slice(0, 10),
          ruleVersion: 'v1.13',
          status: 'valid',
          seats: settlement.map((s) => ({
            playerId: s.id,
            nickname: s.name,
            score: s.score,
            rank: s.rank,
          })),
          settlement,
        },
      })

      for (const s of settlement) {
        const src = players.find((x) => x.id === s.id)
        const prev = src.matches || 0
        const next = prev + 1
        await transaction.collection('players').doc(s.id).update({
          data: {
            dan: s.danAfter,
            danPoint: s.danPointAfter,
            danPointMax: danPointMax(s.danAfter),
            rating: s.ratingAfter,
            matches: next,
            totalPt: round1((src.totalPt || 0) + s.pt),
            // 顺位统计：一位率 / 连对率 / 平均顺位 / 有效对局率
            topRate: mixRate(src.topRate, prev, s.rank < 1.5, next),
            top2Rate: mixRate(src.top2Rate, prev, s.rank < 2.5, next),
            validRate: mixRate(src.validRate, prev, true, next),
            avgRank: Math.round((((Number(src.avgRank) || 0) * prev + s.rank) / next) * 100) / 100,
            hasFirstRank: src.hasFirstRank || s.rank === 1,
            lastPlayedAt: now,
            updatedAt: now,
          },
        })
      }

      // 关闭共享牌桌，防止同桌其他人再次提交
      if (tableRef) {
        await tableRef.update({
          data: {
            status: 'done',
            matchId: matchAdd._id,
            finishedAt: now,
            finishedBy: OPENID,
          },
        })
      }

      return { matchId: matchAdd._id }
    })

    return { ok: true, matchId: result.matchId, settlement }
  } catch (e) {
    const code = e && e.message
    const tip = {
      TABLE_CLOSED: '该桌已结算，不能重复录分',
      TABLE_MISSING: '牌桌不存在（可能已被删除），请重新开局',
      NOT_IN_TABLE: '你不在该桌',
      SEATS_MISMATCH: '选手与开局时不一致',
    }[code]
    if (!tip) {
      // 打印完整错误，便于在云函数日志中定位
      console.error('[submitMatch] transaction failed', e)
    }
    const errCode = e && e.errCode != null ? '(' + e.errCode + ')' : ''
    const raw = (e && (e.errMsg || e.message)) || String(e)
    return { ok: false, msg: tip || '结算写入失败' + errCode + '：' + raw }
  }
}
