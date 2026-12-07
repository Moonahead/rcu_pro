// 云函数：按 matches 集合聚合当前登录玩家的档案数据
// 供个人档案页在「真实模式」下渲染趋势 / 顺位分布 / 最近对局
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database({ throwOnNotFound: false })

// 各段位昇段点（即段位点上限），与 submitMatch/engine.js 的 DAN_TABLE 对齐
const DAN_MAX = {
  新人: 120,
  初段: 200,
  二段: 320,
  三段: 440,
  四段: 600,
  五段: 760,
  六段: 960,
  七段: 1200,
  八段: 1440,
  九段: 1680,
  十段: 1920,
  麒麟位: 1920,
}

function round1(v) {
  return Math.round(v * 10) / 10
}

function round2(v) {
  return Math.round(v * 100) / 100
}

function mean(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0
}

// 毫秒时间戳 → "YYYY-MM-DD HH:mm"（东八区）
function fmtTime(ms) {
  const n = ms instanceof Date ? ms.getTime() : Number(ms) || 0
  if (!n) return ''
  const d = new Date(n + 8 * 3600 * 1000)
  const pad = (v) => String(v).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  const { playerId } = event || {}

  // 传 playerId 时按指定玩家聚合（榜单卡片点开任意玩家用）；否则取当前登录用户
  let me = null
  if (playerId) {
    const r = await db.collection('players').doc(String(playerId)).get()
    me = r && r.data
  } else {
    const r = await db.collection('players').where({ openid: OPENID }).limit(1).get()
    me = r.data[0]
  }
  if (!me) return { ok: false, msg: '玩家不存在' }

  // 取最近 100 场含该玩家的对局（集合不存在时按无对局处理）
  let docs = []
  try {
    const r = await db.collection('matches').where({ 'seats.playerId': me._id }).limit(100).get()
    docs = r.data || []
  } catch (e) {
    console.error('[profileStats] read matches failed', e)
    docs = []
  }

  const rows = docs
    .map((m) => {
      const s = (m.settlement || []).find((x) => x.id === me._id)
      if (!s) return null
      return {
        at: m.playedAt instanceof Date ? m.playedAt.getTime() : Number(m.playedAt) || 0,
        t: fmtTime(m.playedAt),
        valid: m.status !== 'invalid',
        rank: s.rank,
        score: s.score,
        pt: round1(Number(s.pt) || 0),
        dp: round1(Number(s.danPointAfter) || 0),
        r: round1(Number(s.ratingAfter) || 0),
        lv: s.danAfter || '新人',
        dpMax: DAN_MAX[s.danAfter] || 120,
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.at - b.at)

  const n = rows.length
  // 无对局：返回空档案，前端继续用玩家基础字段渲染
  const baseProfile = {
    uid: me.uid || '',
    name: me.name || '雀友',
    level: me.dan || '新人',
    dp: round1(Number(me.danPoint) || 0),
    dp_max: DAN_MAX[me.dan] || 120,
    r: round1(Number(me.rating != null ? me.rating : 1500)),
    games: Number(me.matches) || n,
    slogan: me.bio || '',
    avg_rank: 0,
    first_rate: 0,
    top2_rate: 0,
    valid_rate: 0,
    peak_level: me.dan || '新人',
    peak_dp: round1(Number(me.danPoint) || 0),
    best_score: 0,
    avg_score: 0,
    streak_top2: 0,
    total_pt: round1(Number(me.totalPt) || 0),
    history: [],
  }
  if (!n) {
    return { ok: true, generated_at: '', profile: baseProfile, recent: [] }
  }

  const ranks = rows.map((r) => Number(r.rank) || 0)
  const scores = rows.map((r) => Number(r.score) || 0)
  const topCount = rows.filter((r) => r.rank < 1.5).length
  const top2Count = rows.filter((r) => r.rank < 2.5).length
  const validCount = rows.filter((r) => r.valid).length

  // 当前连对（从最近一场往前数连续二位以内）
  let streak = 0
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].rank < 2.5) streak++
    else break
  }

  // 峰值段位 / 峰值段位点
  let peakDp = rows[0].dp
  let peakLv = rows[0].lv
  rows.forEach((r) => {
    if (r.dp > peakDp) {
      peakDp = r.dp
      peakLv = r.lv
    }
  })
  if ((Number(me.danPoint) || 0) > peakDp) {
    peakDp = Number(me.danPoint) || 0
    peakLv = me.dan || peakLv
  }

  // 累计 PT 序列：以玩家当前 totalPt 为终点回填，避免只取最近 N 场时对不齐
  let acc = 0
  const cum = rows.map((r) => {
    acc = round1(acc + r.pt)
    return acc
  })
  const offset = round1((Number(me.totalPt) || 0) - acc)

  const history = rows.map((r, i) => ({
    t: r.t,
    rank: r.rank,
    pt: r.pt,
    dp: r.dp,
    r: r.r,
    total_pt: round1(cum[i] + offset),
    lv: r.lv,
    lv_name: r.lv,
  }))

  const recent = rows
    .slice(-20)
    .reverse()
    .map((r) => ({
      time: r.t,
      score: r.score,
      rank: r.rank,
      pt: r.pt,
      dp: r.dp,
      dpMax: r.dpMax,
    }))

  return {
    ok: true,
    generated_at: fmtTime(rows[rows.length - 1].at),
    profile: Object.assign({}, baseProfile, {
      avg_rank: round2(mean(ranks)),
      first_rate: n ? topCount / n : 0,
      top2_rate: n ? top2Count / n : 0,
      valid_rate: n ? validCount / n : 0,
      peak_level: peakLv,
      peak_dp: round1(peakDp),
      best_score: Math.max(...scores),
      avg_score: Math.round(mean(scores)),
      streak_top2: streak,
      history,
    }),
    recent,
  }
}
