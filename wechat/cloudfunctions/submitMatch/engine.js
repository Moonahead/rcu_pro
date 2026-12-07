// RCU Pro 结算引擎（纯函数，规则 v1.13 首版）
// 输入：4 名玩家当前状态 + 终局点；输出：每人名次 / PT / Rating / 段位点变化

// 段位配置：入段点(entry) / 昇段点(promote)（PRD 2.4）
const DAN_TABLE = {
  '新人': { entry: 0, promote: 0, tier: 0 },
  '初段': { entry: 100, promote: 200, tier: 1 },
  '二段': { entry: 160, promote: 320, tier: 2 },
  '三段': { entry: 220, promote: 440, tier: 3 },
  '四段': { entry: 300, promote: 600, tier: 4 },
  '五段': { entry: 380, promote: 760, tier: 5 },
  '六段': { entry: 480, promote: 960, tier: 6 },
  '七段': { entry: 600, promote: 1200, tier: 7 },
  '八段': { entry: 720, promote: 1440, tier: 8 },
  '九段': { entry: 840, promote: 1680, tier: 9 },
  '十段': { entry: 960, promote: 1920, tier: 10 },
  '麒麟位': { entry: 0, promote: 0, tier: 11 },
}

const DAN_ORDER = ['新人', '初段', '二段', '三段', '四段', '五段', '六段', '七段', '八段', '九段', '十段', '麒麟位']

// 标准顺位点（PRD 2.2）。各段位顺位点表暂未在 PRD 给出，首版统一用标准值；
// 待 v1.13 规则表对齐后替换为分段的 RANK_POINTS_BY_DAN。
const RANK_POINTS = { 1: 15, 2: 5, 3: -5, 4: -15 }

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function round1(v) {
  return Math.round(v * 10) / 10
}

// 顺位点（支持同点均分的小数名次，线性插值）
function rankPoint(rank) {
  const lo = Math.floor(rank)
  const hi = Math.ceil(rank)
  if (lo === hi) return RANK_POINTS[lo] || 0
  const frac = rank - lo
  const a = RANK_POINTS[lo] || 0
  const b = RANK_POINTS[hi] || 0
  return a + (b - a) * frac
}

// 本段位顺位点（首版 = 标准顺位点；分段表待 v1.13 对齐）
function danRankPoint(rank) {
  return rankPoint(rank)
}

// 计算名次（同点均分，1-based，可小数）
function computeRanks(scores) {
  const indexed = scores.map((s, i) => ({ i, s }))
  indexed.sort((a, b) => b.s - a.s)
  const ranks = new Array(scores.length)
  let k = 0
  while (k < indexed.length) {
    let j = k
    while (j + 1 < indexed.length && indexed[j + 1].s === indexed[k].s) j++
    const avg = (k + 1 + j + 1) / 2
    for (let m = k; m <= j; m++) ranks[indexed[m].i] = avg
    k = j + 1
  }
  return ranks
}

// 段位点变化（PRD 2.4）
function applyDanPoint(p, pt) {
  let dan = p.dan
  let danPoint = p.danPoint
  let promoted = false
  let demoted = false

  if (dan === '新人') {
    // 新人：满 5 局 + 至少一次一位 → 升初段（从入段点 100 起算）
    if (p.matches + 1 >= 5 && (p.hasFirstRank || p.rank === 1)) {
      return { dan: '初段', danPoint: 100, promoted: true, demoted: false }
    }
    return { dan, danPoint: 0, promoted: false, demoted: false }
  }

  if (dan === '麒麟位') {
    return { dan, danPoint, promoted: false, demoted: false } // 封顶
  }

  danPoint += pt
  const cur = DAN_TABLE[dan]

  if (danPoint >= cur.promote) {
    const nextIdx = DAN_ORDER.indexOf(dan) + 1
    if (nextIdx < DAN_ORDER.length) {
      dan = DAN_ORDER[nextIdx]
      danPoint = DAN_TABLE[dan].entry
      promoted = true
    }
  } else if (danPoint < 0) {
    if (dan === '初段') {
      danPoint = 0 // 初段不降段
    } else {
      const prevIdx = DAN_ORDER.indexOf(dan) - 1
      const prev = DAN_ORDER[prevIdx]
      dan = prev
      danPoint = DAN_TABLE[prev].promote - 10 // 简化：降到上一段昇段点下方（细节待规则对齐）
      demoted = true
    }
  }

  return { dan, danPoint, promoted, demoted }
}

// 主结算函数
// players: [{ id, name, dan, danPoint, rating, matches, hasFirstRank, score }]
function settle(players) {
  const scores = players.map((p) => p.score)
  const ranks = computeRanks(scores)
  const withRank = players.map((p, i) => ({ ...p, rank: ranks[i] }))

  // 同桌平均 Rating
  const avgR = withRank.reduce((s, p) => s + p.rating, 0) / 4

  // 每席 PT
  const ptRows = withRank.map((p) => {
    const stdPoint = rankPoint(p.rank)
    const ptBase = stdPoint + (p.score - 25000) / 1000
    const kappa = clamp(1 + (avgR - p.rating) / 4000, 0.85, 1.15)
    return { p, ptBase, kappa, raw: ptBase * kappa, danPoint: danRankPoint(p.rank) }
  })
  const avgRaw = ptRows.reduce((s, r) => s + r.raw, 0) / 4

  // Rating（两两 Elo，D=1600）
  const N = 4
  const ratingRows = withRank.map((p) => {
    let sum = 0
    for (const q of withRank) {
      if (q.id === p.id) continue
      const S = p.rank < q.rank ? 1 : p.rank === q.rank ? 0.5 : 0
      const E = 1 / (1 + Math.pow(10, (q.rating - p.rating) / 1600))
      sum += S - E
    }
    const K = p.matches < 20 ? 96 : p.matches < 60 ? 64 : 40
    return { p, delta: (K / (N - 1)) * sum }
  })

  // 组装结果
  return withRank.map((p, i) => {
    const r = ptRows[i]
    const pt = r.raw - avgRaw + (r.danPoint - rankPoint(p.rank))
    const rating = ratingRows[i]
    const danRes = applyDanPoint(p, pt)

    return {
      id: p.id,
      name: p.name,
      rank: p.rank,
      score: p.score,
      ptBase: round1(r.ptBase),
      kappa: round1(r.kappa),
      pt: round1(pt),
      ratingBefore: round1(p.rating),
      ratingAfter: round1(p.rating + rating.delta),
      ratingDelta: round1(rating.delta),
      danBefore: p.dan,
      danAfter: danRes.dan,
      danPointBefore: round1(p.danPoint),
      danPointAfter: round1(danRes.danPoint),
      danPointDelta: round1(danRes.danPoint - p.danPoint),
      promoted: danRes.promoted,
      demoted: danRes.demoted,
    }
  })
}

module.exports = { settle, DAN_TABLE, DAN_ORDER }
