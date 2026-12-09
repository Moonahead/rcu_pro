const { BACKGROUNDS, AVATAR_FRAME } = require('./cardAssets')

// 四圣兽：按最近一场有效整数顺位选卡片主色（1 朱雀 / 2 青龙 / 3 白虎 / 4 玄武）
const BEASTS = {
  1: { key: 'zhuque', name: '朱雀', color: '#d96a4a' },
  2: { key: 'qinglong', name: '青龙', color: '#4f9a80' },
  3: { key: 'baihu', name: '白虎', color: '#c9d2d8' },
  4: { key: 'xuanwu', name: '玄武', color: '#6b7f95' },
}
const BEAST_FALLBACK = BEASTS[1]

// 顺位配色（对齐网页原图）：一位金 / 二位橙 / 三位蓝灰 / 四位红
const RANK_COLORS = ['#e2b452', '#e08a3c', '#8fa6be', '#c9646a']
const RANK_LABELS = ['一位', '二位', '三位', '四位']

// 排行预览与保存图片共用同一份卡片展示数据。
function buildPlayerCard(item = {}, hist) {
  const ranks = hist && Array.isArray(hist.rank) ? hist.rank.filter((r) => r >= 1 && r <= 4) : []
  const n = ranks.length
  let dist = []
  if (n) {
    const counts = [0, 0, 0, 0]
    ranks.forEach((r) => counts[Math.round(r) - 1]++)
    dist = counts.map((c, i) => ({
      label: RANK_LABELS[i],
      value: Math.round((c / n) * 1000) / 10,
      color: RANK_COLORS[i],
    }))
  }
  // 与官网 latestPlacement 对齐：并列顺位跳过，向前找最近的整数顺位。
  const history = hist && Array.isArray(hist.rank) ? hist.rank : []
  let lastRank = 1
  for (let i = history.length - 1; i >= 0; i--) {
    const rank = Number(history[i]), rounded = Math.round(rank)
    if (Number.isFinite(rank) && Math.abs(rank - rounded) < 0.01 && rounded >= 1 && rounded <= 4) {
      lastRank = rounded
      break
    }
  }
  const beast = BEASTS[lastRank] || BEAST_FALLBACK
  const avg = n ? ranks.reduce((a, b) => a + b, 0) / n : 0

  // 连对 / 避四的最长连续纪录：优先用抓取时按完整 history 算好的值
  let maxTop2 = 0
  let runTop2 = 0
  let maxAvoid4 = 0
  let runNoFour = 0
  ranks.forEach((r) => {
    if (r < 2.5) {
      runTop2++
      maxTop2 = Math.max(maxTop2, runTop2)
    } else {
      runTop2 = 0
    }
    if (r !== 4) {
      runNoFour++
      maxAvoid4 = Math.max(maxAvoid4, runNoFour)
    } else {
      runNoFour = 0
    }
  })
  if (hist && hist.maxTop2 != null) maxTop2 = hist.maxTop2
  if (hist && hist.maxAvoid4 != null) maxAvoid4 = hist.maxAvoid4

  return {
    hasChart: n >= 2,
    histLen: n,
    ranks,
    dist,
    avgRankText:
      avg > 0 ? avg.toFixed(2) : item.avgord && item.avgord !== '—' ? item.avgord : '—',
    slogan: item.slogan || '这个人很懒，还没有签名',
    games: item.games || 0,
    top2rate: item.top2rate || '—',
    maxTop2,
    maxAvoid4,
    beastClass: 'pcard--' + beast.key,
    beastName: beast.name,
    bg: BACKGROUNDS[lastRank] || BACKGROUNDS[1],
    frame: AVATAR_FRAME,
  }
}

module.exports = { buildPlayerCard, RANK_COLORS }
