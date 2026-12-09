// 官网选手档案的纯展示映射：不结算、不用演示值填补缺失数据。
const { avatarColor, danIcon } = require('./data')

function number(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
function fixed(value, digits = 1) {
  const n = number(value)
  return n == null ? '—' : n.toFixed(digits)
}
function percent(value) {
  const n = number(value)
  return n == null ? '—' : (n * 100).toFixed(1) + '%'
}
function signed(value) {
  const n = number(value)
  return n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1)
}
function normalizeHistory(history) {
  if (!Array.isArray(history)) return []
  // 官网 history 为旧→新；保留每一局的位置，包括缺测值，不跨缺口连线。
  return history.filter((h) => h && typeof h === 'object').map((h) => ({
    time: String(h.t || ''), rank: number(h.rank), dp: number(h.dp),
    pt: number(h.pt), rating: number(h.r), totalPt: number(h.total_pt),
    level: String(h.lv_name || ''),
  }))
}
function distribution(history) {
  const counts = [0, 0, 0, 0, 0]
  history.forEach((h) => {
    if (h.rank == null || h.rank < 1 || h.rank > 4) return
    if (Number.isInteger(h.rank)) counts[h.rank - 1]++
    else counts[4]++ // 不把 1.5 / 2.5 / 3.5 位四舍五入到另一顺位。
  })
  const total = counts.reduce((a, b) => a + b, 0)
  const labels = ['一位', '二位', '三位', '四位', '并列']
  const colors = ['#b38330', '#37796a', '#7b8b91', '#ad6256', '#9580a4']
  return {
    total,
    rows: counts.map((count, i) => ({
      label: labels[i], count, color: colors[i],
      width: total ? count / total * 100 : 0,
      rate: total ? (count / total * 100).toFixed(1) + '%' : '—',
    })).filter((row, i) => i < 4 || row.count),
  }
}
function buildDetail(profile) {
  const history = normalizeHistory(profile.history)
  const name = profile.name || '未命名选手'
  const games = number(profile.games)
  const dp = number(profile.dp)
  const max = number(profile.dp_max)
  const progress = dp != null && max > 0 ? Math.max(0, Math.min(100, dp / max * 100)) : 0
  const ratings = history.map((h) => h.rating).filter((v) => v != null)
  const currentRating = number(profile.r)
  if (currentRating != null) ratings.push(currentRating)
  const dist = distribution(history)
  const metrics = [
    ['平均顺位', fixed(profile.avg_rank, 2), '越低越好'],
    ['一位率', percent(profile.first_rate), '官网全局统计'],
    ['连对率', percent(profile.top2_rate), '一位 / 二位'],
    ['四位率', percent(profile.last_rate), '官网全局统计'],
    ['累计 PT', signed(profile.total_pt), '官网累计值'],
    ['有效对局率', percent(profile.valid_rate), '官网有效率'],
  ].map(([label, value, note], i) => ({ label, value, note, tone: ['green', 'orange', 'blue', '', 'emerald', 'green'][i] }))
  const player = {
    uid: String(profile.uid), name, initial: name.charAt(0), avColor: avatarColor(name),
    avatar: profile.avatarUrl || '', bio: profile.slogan || '这位选手还没有留下签名',
    level: profile.level || '未认定', danIcon: danIcon(profile.level || ''),
    dp: fixed(dp), dpMax: max > 0 ? fixed(max, 0) : '—', progress,
    rating: fixed(profile.r), provisional: profile.provisional === true,
    games: games == null ? '—' : String(games), lastGame: profile.last_game || '—',
    progressNote: max > 0 && dp != null ? '距当前段位上限 ' + fixed(Math.max(0, max - dp)) + ' PT' : '官网未提供段位上限',
  }
  return {
    history,
    player,
    // 对接共用个人档案模板；只映射官网数据，不读取当前登录用户。
    archive: {
      ...player, id: '#' + player.uid, matchCount: player.games,
      dan: player.level, danPoint: player.dp, danPointMax: player.dpMax,
      peakRating: ratings.length ? fixed(Math.max(...ratings)) : '—', peakLabel: '记录峰值 R',
    },
    averageRank: fixed(profile.avg_rank, 2),
    metrics, distribution: dist.rows, distributionTotal: dist.total,
    historyCount: history.length,
    historyNote: '官网历史记录 ' + history.length + ' 半庄' + (games != null && games !== history.length ? ' · 与总对局数不同，图表仅展示已有记录' : ''),
    records: [
      { label: '最高段位', value: profile.peak_level || '—' },
      { label: '最高 Rating', value: ratings.length ? fixed(Math.max(...ratings)) : '—' },
      { label: '平均得点', value: fixed(profile.avg_score, 0) },
      { label: '最高得点', value: fixed(profile.best_score, 0) },
      { label: '最长连对', value: number(profile.max_streak_top2) == null ? '—' : profile.max_streak_top2 + ' 半庄' },
      { label: '最长避四', value: number(profile.max_streak_avoid_four) == null ? '—' : profile.max_streak_avoid_four + ' 半庄' },
    ],
    matches: history.slice(-20).reverse().map((h, i) => ({
      key: String(i), time: h.time || '时间未提供', level: h.level || '段位未提供',
      rank: h.rank == null ? '—' : String(h.rank),
      tied: h.rank != null && !Number.isInteger(h.rank),
      pt: signed(h.pt), positive: h.pt != null && h.pt > 0, negative: h.pt != null && h.pt < 0,
      dp: fixed(h.dp), rating: fixed(h.rating),
    })),
  }
}
module.exports = { number, fixed, normalizeHistory, distribution, buildDetail }
