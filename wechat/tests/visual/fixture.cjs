// 完全虚构、固定的展示夹具：不访问生产官网 / 云数据库，不包含真实用户信息。
const ranks = [1, 2, 2.5, 4, 3, 1, 1, 2]
const players = Array.from({ length: 9 }, (_, i) => ({
  uid: String(900001 + i), name: i === 0 ? '测试选手 · Clover' : `测试雀友 ${i + 1}`,
  level: ['六段', '五段', '四段'][i % 3], dp: 560 - i * 17, dp_max: 960,
  r: 1790.5 - i * 22, games: 34 + i, first_rate: .25, top2_rate: .625, last_rate: .125,
  avg_rank: 2.125, total_pt: 128.5, valid_rate: 1, slogan: '仅用于布局回归的虚构档案，不代表真实战绩。',
  max_streak_top2: 5, max_streak_avoid_four: 8, peak_level: '六段', avg_score: 25600, best_score: 42000,
  history: Array.from({ length: 34 }, (_, n) => ({
    time: `2026-12-${String(1 + Math.floor(n / 7)).padStart(2, '0')} 18:${String(n % 60).padStart(2, '0')}`,
    level: '六段', rank: ranks[n % ranks.length], pt: [-15, 24, 0, 36][n % 4],
    dp: n === 2 ? null : n * 18 - 40, r: n === 5 ? null : 1600 + n * 5 + Math.sin(n) * 12,
    total_pt: n === 3 ? null : n * 5 - 45,
  })),
  h: { rank: ranks, dp: [-40, -20, null, 10, 36, 40, 78, 100] },
}))
module.exports = { players, generatedAt: '2026-12-05 18:00', fetchedAt: 1796464800000 }
