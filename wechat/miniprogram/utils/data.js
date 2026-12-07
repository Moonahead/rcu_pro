// 段位与头像辅助 + 静态 Mock 数据（功能接入前用于 1:1 复刻 UI）

// 段位层级 → 颜色（依据 DESIGN.md 段位徽章规范）
const DAN_TIERS = {
  novice: { solid: '#a8a29a', chipBg: '#f2f0ee', chipFg: '#7a756d' },
  low: { solid: '#6e8b74', chipBg: '#eaf1ec', chipFg: '#4c6d55' },
  mid: { solid: '#3e7e8e', chipBg: '#e7f1f3', chipFg: '#2f6a78' },
  high: { solid: '#6b5b8e', chipBg: '#efecf5', chipFg: '#574978' },
  top: { solid: '#b81d24', chipBg: '#fbeaeb', chipFg: '#9c1a20' },
  kirin: { solid: '#d9a441', chipBg: '#fdf3dd', chipFg: '#8a6410' },
}

function danTier(dan) {
  if (dan === '麒麟位') return 'kirin'
  if (dan === '新人') return 'novice'
  const n = parseInt(dan)
  if (n <= 3) return 'low'
  if (n <= 6) return 'mid'
  if (n <= 9) return 'high'
  return 'top'
}

function danColor(dan) {
  return DAN_TIERS[danTier(dan)].solid
}

function danChip(dan) {
  return DAN_TIERS[danTier(dan)]
}

// 段位晋升顺序（用于「距下一段」文案）
const DAN_ORDER = ['新人', '初段', '二段', '三段', '四段', '五段', '六段', '七段', '八段', '九段', '十段', '麒麟位']
function nextDan(dan) {
  const i = DAN_ORDER.indexOf(dan)
  if (i < 0 || i >= DAN_ORDER.length - 1) return '巅峰'
  return DAN_ORDER[i + 1]
}

// 段位毛笔字图标（取自 rcu-league.com/rcu-pro 的 images/card/ranks，已本地化）
const DAN_ICONS = {
  新人: '/images/ranks/xinren.png',
  初段: '/images/ranks/chuduan.png',
  二段: '/images/ranks/erduan.png',
  三段: '/images/ranks/sanduan.png',
  四段: '/images/ranks/siduan.png',
  五段: '/images/ranks/wuduan.png',
  六段: '/images/ranks/liuduan.png',
  七段: '/images/ranks/qiduan.png',
  八段: '/images/ranks/baduan.png',
  九段: '/images/ranks/jiuduan.png',
  十段: '/images/ranks/shiduan.png',
  麒麟位: '/images/ranks/qilin.png',
}
function danIcon(dan) {
  return DAN_ICONS[dan] || ''
}

// 头像占位色：按昵称哈希取色
const AVATAR_COLORS = ['#14170f', '#3e7e8e', '#6b5b8e', '#b0743a', '#845400', '#2e8b6f', '#b81d24', '#1b3a2d']
function avatarColor(name) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

// 当前登录用户（中田花落）
const me = {
  name: '中田花落',
  id: '#22226',
  dan: '三段',
  danPoint: 386.6,
  danPointMax: 440,
  rating: 1530.3,
  ratingDelta: '+14.2',
  matchCount: 122,
  bio: '根本赢不了，我听不懂',
  verified: true,
  pro: true,
  peakRating: '1540+',
  // 六宫格统计
  topRate: '22.1%',
  topCount: '共 27 回一位',
  renchanRate: '51.6%',
  renchanCount: '共 63 回连对',
  avgOrder: '2.48',
  validRate: '100.0%',
  validNote: '连对6 / 避四15',
  avoidFour: '6局',
}

// 榜单 Mock：取自 rcu-league.com/rcu-pro（段位榜 / Rating 榜前 12 并集，含真实头像与选手ID）
// 仅作为「模拟模式」在抓取数据不可用时的本地兜底预览
const ranking = {
  podium: [
    { rank: 1, name: '赤木辉', dan: '六段', tag: '653 半庄', dp: '932.7', dpMax: '960', rating: '1691.8', matches: '653半庄', winrate: '28.9%', dealrate: '21.3%', avgord: '2.39', id: '#39443', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/39443.jpg' },
    { rank: 2, name: '虫子', dan: '六段', tag: '307 半庄', dp: '915.4', dpMax: '960', rating: '1681.0', matches: '307半庄', winrate: '28.3%', dealrate: '19.7%', avgord: '2.35', id: '#13179', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/13179.jpg' },
    { rank: 3, name: '冰美式不要钱', dan: '六段', tag: '225 半庄', dp: '791.8', dpMax: '960', rating: '1699.0', matches: '225半庄', winrate: '31.3%', dealrate: '14.2%', avgord: '2.25', id: '#30590', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/30590.jpg' },
  ],
  list: [
    { rank: 0, name: '中田花落', dan: '三段', tag: '已达标 · 122半庄', dp: '386.6', dpMax: '440', rating: '1530.3', matches: '122半庄', winrate: '25.5%', dealrate: '21.5%', avgord: '2.48', id: '#22226', verified: true, avatar: 'https://rcu-league.com/rcu-pro/images/players/22226.jpg', me: true },
    { rank: 4, name: '陶三通', dan: '六段', tag: '362 半庄', dp: '713.8', dpMax: '960', rating: '1780.9', matches: '362半庄', winrate: '33.1%', dealrate: '24.9%', avgord: '2.36', id: '#44365', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/44365.jpg' },
    { rank: 5, name: '小鸟', dan: '五段', tag: '360 半庄', dp: '639.6', dpMax: '760', rating: '1593.6', matches: '360半庄', winrate: '28.6%', dealrate: '23.6%', avgord: '2.41', id: '#31352', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/31352.jpg' },
    { rank: 6, name: '五云', dan: '六段', tag: '279 半庄', dp: '610', dpMax: '960', rating: '1722.2', matches: '279半庄', winrate: '31.5%', dealrate: '22.9%', avgord: '2.35', id: '#46868', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/46868.jpg' },
    { rank: 7, name: 'katouha', dan: '六段', tag: '343 半庄', dp: '554.7', dpMax: '960', rating: '1603.5', matches: '343半庄', winrate: '26.2%', dealrate: '18.5%', avgord: '2.38', id: '#18881', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/18881.jpg' },
    { rank: 8, name: 'Rubick', dan: '四段', tag: '153 半庄', dp: '512.8', dpMax: '600', rating: '1738.3', matches: '153半庄', winrate: '33.7%', dealrate: '17.6%', avgord: '2.27', id: '#31358', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/31358.jpg' },
    { rank: 9, name: '惊蛰', dan: '四段', tag: '116 半庄', dp: '491.1', dpMax: '600', rating: '1749.8', matches: '116半庄', winrate: '37.1%', dealrate: '20.7%', avgord: '2.25', id: '#24645', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/24645.jpg' },
    { rank: 10, name: 'Vo', dan: '六段', tag: '755 半庄', dp: '471.5', dpMax: '960', rating: '1483.2', matches: '755半庄', winrate: '25.6%', dealrate: '21.5%', avgord: '2.47', id: '#44934', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/44934.jpg' },
    { rank: 11, name: '麻里奈', dan: '五段', tag: '105 半庄', dp: '463.1', dpMax: '760', rating: '1723.3', matches: '105半庄', winrate: '35.2%', dealrate: '16.2%', avgord: '2.25', id: '#1065', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/1065.jpg' },
    { rank: 12, name: '星雨似梦', dan: '五段', tag: '336 半庄', dp: '451.2', dpMax: '760', rating: '1536.2', matches: '336半庄', winrate: '24.1%', dealrate: '22.2%', avgord: '2.46', id: '#43108', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/43108.jpg' },
    { rank: 13, name: '阿德哥', dan: '三段', tag: '46 半庄', dp: '246.3', dpMax: '440', rating: '1813.9', matches: '46半庄', winrate: '28.3%', dealrate: '8.7%', avgord: '2.08', id: '#25059', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/25059.jpg' },
    { rank: 14, name: '阿超里', dan: '二段', tag: '37 半庄', dp: '160', dpMax: '320', rating: '1804.0', matches: '37半庄', winrate: '35.1%', dealrate: '13.5%', avgord: '2.05', id: '#12957', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/12957.jpg' },
    { rank: 15, name: '好运蓝蓝', dan: '五段', tag: '98 半庄', dp: '410.8', dpMax: '760', rating: '1791.9', matches: '98半庄', winrate: '32.6%', dealrate: '13.3%', avgord: '2.15', id: '#44911', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/44911.jpg' },
    { rank: 16, name: '粉子', dan: '四段', tag: '73 半庄', dp: '437.5', dpMax: '600', rating: '1780.5', matches: '73半庄', winrate: '37.0%', dealrate: '16.4%', avgord: '2.18', id: '#41373', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/41373.jpg' },
    { rank: 17, name: '萨日朗', dan: '三段', tag: '123 半庄', dp: '392.5', dpMax: '440', rating: '1758.2', matches: '123半庄', winrate: '33.7%', dealrate: '13.8%', avgord: '2.16', id: '#36924', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/36924.jpg' },
    { rank: 18, name: '萌新土块', dan: '初段', tag: '14 半庄', dp: '100', dpMax: '200', rating: '1741.0', matches: '14半庄', winrate: '42.9%', dealrate: '14.3%', avgord: '1.93', id: '#14584', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/14584.jpg' },
    { rank: 19, name: 'xhx', dan: '三段', tag: '20 半庄', dp: '249.7', dpMax: '440', rating: '1731.4', matches: '20半庄', winrate: '45.0%', dealrate: '15.0%', avgord: '2.15', id: '#19284', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/19284.jpg' },
    { rank: 20, name: 'pull', dan: '初段', tag: '17 半庄', dp: '100', dpMax: '200', rating: '1731.4', matches: '17半庄', winrate: '35.3%', dealrate: '11.8%', avgord: '2.06', id: '#19229', verified: false, avatar: 'https://rcu-league.com/rcu-pro/images/players/19229.jpg' },
  ],
}

// 录分页 Mock
const record = {
  location: '秋叶原雀庄 · 松江分店',
  inStore: ['ERIS', 'WXW', 'XX', '两家立直狂A红五美', '傀桑', '佐佐木花人'],
  seats: [
    { wind: '东', name: '佐佐木花人', score: 0 },
    { wind: '南', name: 'XX', score: 0 },
    { wind: '西', name: 'WXW', score: 0 },
    { wind: '北', name: 'ERIS', score: 0 },
  ],
}

// 个人档案 - 最近对局 Mock
const recentMatches = [
  { time: '11-08 18:40', score: '28,500', rank: 2, pt: '+10.0', dp: '386.6' },
  { time: '11-08 16:58', score: '500', rank: 4, pt: '-39.4', dp: '376.6' },
  { time: '11-08 13:58', score: '21,600', rank: 3, pt: '-3.4', dp: '416.0' },
  { time: '11-01 21:13', score: '37,300', rank: 1, pt: '+29.9', dp: '419.5' },
  { time: '11-01 19:53', score: '27,900', rank: 2, pt: '+9.7', dp: '389.6' },
  { time: '11-01 18:50', score: '52,100', rank: 1, pt: '+44.8', dp: '379.9' },
  { time: '11-01 17:40', score: '23,300', rank: 2, pt: '+5.8', dp: '335.0' },
]

// 顺位分布
const distribution = [
  { label: '一位', value: 22.1, color: '#d97706' },
  { label: '二位', value: 29.5, color: '#0284c7' },
  { label: '三位', value: 27.1, color: '#64748b' },
  { label: '四位 (拉闸)', value: 21.3, color: '#dc2626' },
]

// 模拟档案：聚合「个人中心/个人档案」所需的完整模拟数据（模拟模式使用）
function mockProfile() {
  const progress = Math.round((me.danPoint / me.danPointMax) * 1000) / 10
  const gap = (me.danPointMax - me.danPoint).toFixed(1)
  return {
    player: {
      name: me.name,
      id: me.id,
      dan: me.dan,
      danPoint: me.danPoint,
      danPointMax: me.danPointMax,
      rating: me.rating,
      ratingDelta: me.ratingDelta,
      ratingDeltaDisplay: '▲ +14.2',
      ratingDeltaTone: 'delta-up',
      matchCount: me.matchCount,
      qualified: me.matchCount >= 30,
      bio: me.bio,
      peakRating: me.peakRating,
      avgOrder: me.avgOrder,
      initial: me.name.charAt(0),
      avColor: avatarColor(me.name),
      avatar: 'https://rcu-league.com/rcu-pro/images/players/22226.jpg',
      progress,
      gap,
      nextDan: nextDan(me.dan),
      danIcon: danIcon(me.dan),
    },
    telemetry: [
      { label: '总半庄', value: '122' },
      { label: '连对率', value: '51.6%', accent: true },
      { label: '平顺', value: '2.48' },
      { label: '避四防线', value: '6局', accent2: true },
    ],
    stats: [
      { label: '对局数', value: '122', unit: '半庄', note: '全部历史常规对局', tone: '' },
      { label: '平均顺位', value: '2.48', unit: '', note: '四麻期望稳定段位', tone: 'green' },
      { label: '一位率 (TOP)', value: '22.1%', unit: '', note: '共 27 回一位', tone: 'orange' },
      { label: '连对率 (1/2位)', value: '51.6%', unit: '', note: '共 63 回连对', tone: 'blue' },
      { label: '有效对局率', value: '100.0%', unit: '', note: '连对6 / 避四15', tone: 'emerald' },
      { label: '最高段位', value: '三段', unit: '', note: '峰值 419.5 pt', tone: 'orange' },
    ],
    matches: recentMatches,
    distribution,
    extremes: [
      { label: '最高得点', value: '65,700' },
      { label: '平均得点', value: '25,669' },
      { label: '当前连对', value: '1 局' },
    ],
  }
}

module.exports = {
  danTier,
  danColor,
  danChip,
  DAN_ORDER,
  nextDan,
  danIcon,
  DAN_ICONS,
  avatarColor,
  me,
  ranking,
  record,
  recentMatches,
  distribution,
  mockProfile,
}
