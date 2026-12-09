const { danIcon, avatarColor } = require('./data')
const { validUid } = require('./playerShare')
const { buildPlayerCard, RANK_COLORS } = require('./playerCard')
const WIDTH = 660
const HEIGHT = 880
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", "Microsoft YaHei", sans-serif'
function firstPresent(...values) { return values.find(value => value != null && value !== '') }
function text(value) { return value == null || value === '' ? '—' : String(value) }
function posterModel(player = {}, card = {}, metrics = [], sourceTime = '') {
  if (!validUid(player.uid)) throw new Error('该选手暂无官网档案，无法生成卡片')
  const metric = label => (metrics.find(m => m.label === label) || {}).value
  const base = buildPlayerCard({ ...player, slogan: player.slogan || player.bio,
    top2rate: firstPresent(player.top2rate, metric('连对率')),
  }, { rank: Array.isArray(card.ranks) ? card.ranks.filter(r => Number.isFinite(r) && r >= 1 && r <= 4) : [] })
  // 优先保留弹窗已经展示的卡片快照，包括完整分布、平均顺位及全历史连续纪录。
  const display = { ...base, ...card }
  const ranks = base.ranks.slice()
  const dp = Number(player.dp), max = Number(player.dpMax)
  return {
    uid: String(player.uid), name: player.name || '未命名选手',
    avatar: player.avatar || '', initial: player.initial || Array.from(player.name || '未')[0],
    avColor: player.avColor || avatarColor(player.name || '未命名选手'),
    slogan: display.slogan, bg: display.bg, frame: display.frame,
    dan: player.level || player.dan || '未认定',
    danImage: player.danIcon || danIcon(player.level || player.dan || ''),
    rating: text(player.rating), dp: text(player.dp), dpMax: text(player.dpMax), games: text(display.games),
    progress: Math.max(0, Math.min(100, Number.isFinite(player.progress) ? player.progress : max > 0 && Number.isFinite(dp) ? dp / max * 100 : 0)),
    stats: [
      ['平均顺位', text(display.avgRankText)],
      ['一位率', text(firstPresent(player.winrate, metric('一位率')))],
      ['连对率', text(display.top2rate)],
    ],
    maxTop2: text(display.maxTop2), maxAvoid4: text(display.maxAvoid4),
    ranks, dist: display.dist.map(row => ({ ...row })), hasChart: display.hasChart,
    histLen: display.histLen, sourceTime: String(sourceTime || ''),
  }
}
function textWidth(ctx, value, spacing = 0) {
  const chars = Array.from(String(value))
  return ctx.measureText(chars.join('')).width + Math.max(0, chars.length - 1) * spacing
}
function fitText(ctx, value, maxWidth, spacing = 0) {
  let s = String(value)
  if (textWidth(ctx, s, spacing) <= maxWidth) return s
  const chars = Array.from(s)
  while (chars.length && textWidth(ctx, chars.join('') + '…', spacing) > maxWidth) chars.pop()
  return chars.join('') + '…'
}
function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath(); ctx.moveTo(x + radius, y); ctx.lineTo(x + width - radius, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius)
  ctx.lineTo(x + width, y + height - radius); ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  ctx.lineTo(x + radius, y + height); ctx.quadraticCurveTo(x, y + height, x, y + height - radius)
  ctx.lineTo(x, y + radius); ctx.quadraticCurveTo(x, y, x + radius, y); ctx.closePath()
}
function drawImage(ctx, image, x, y, width, height, cover = false) {
  if (!image || !image.width || !image.height) return
  if (cover) {
    const scale = Math.max(width / image.width, height / image.height)
    const sw = width / scale, sh = height / scale
    ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, y, width, height)
  } else {
    const scale = Math.min(width / image.width, height / image.height)
    const w = image.width * scale, h = image.height * scale
    ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h)
  }
}
// CSS 渐变角度按整个矩形投影换算，保持与 .pcard / .pcard-shade 一致。
function gradient(ctx, degrees, stops) {
  const angle = degrees / 180 * Math.PI, dx = Math.sin(angle), dy = -Math.cos(angle)
  const half = (Math.abs(WIDTH * dx) + Math.abs(HEIGHT * dy)) / 2
  const fill = ctx.createLinearGradient(WIDTH / 2 - dx * half, HEIGHT / 2 - dy * half, WIDTH / 2 + dx * half, HEIGHT / 2 + dy * half)
  stops.forEach(([offset, color]) => fill.addColorStop(offset, color))
  return fill
}
function drawPoster(ctx, model, images = {}) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT)
  ctx.save(); roundedRect(ctx, 0, 0, WIDTH, HEIGHT, 24); ctx.clip()
  ctx.fillStyle = gradient(ctx, 155, [[0, '#13181c'], [.56, '#0d1013'], [1, '#141a17']])
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  drawImage(ctx, images.background, 0, 0, WIDTH, HEIGHT, true)
  ctx.fillStyle = gradient(ctx, 100, [[0, 'rgba(6,7,8,.88)'], [.44, 'rgba(6,7,8,.6)'], [.74, 'rgba(6,7,8,.26)'], [1, 'rgba(6,7,8,.44)']])
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  const label = (value, x, y, size, color = '#f2ede0', weight = '', align = 'left', maxWidth, spacing = 0) => {
    ctx.font = `${weight ? weight + ' ' : ''}${size}px ${FONT}`
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'
    const s = maxWidth ? fitText(ctx, value, maxWidth, spacing) : String(value)
    const w = textWidth(ctx, s, spacing)
    let left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x
    if (spacing) {
      for (const char of Array.from(s)) { ctx.fillText(char, left, y); left += ctx.measureText(char).width + spacing }
    } else ctx.fillText(s, left, y)
    return w
  }
  const muted = 'rgba(240,235,220,.5)'
  // 以下坐标与排行榜 .pcard 的 660 × 880 rpx 原始布局一一对应。
  ctx.save(); roundedRect(ctx, 40, 40, 168, 168, 12); ctx.clip()
  ctx.fillStyle = model.avColor; ctx.fillRect(40, 40, 168, 168)
  if (images.avatar) drawImage(ctx, images.avatar, 40, 40, 168, 168, true)
  else label(model.initial, 124, 124, 64, '#fff', 'bold', 'center')
  ctx.restore()
  drawImage(ctx, images.frame, 26, 26, 196, 196, true)
  label('◆ RCU PRO PROFILE', 246, 42, 16, muted, '', 'left', 388, 3)
  label(model.name, 246, 83.3, 46, '#fff', 'bold', 'left', 388, 2)
  label('“' + model.slogan + '”', 246, 127.6, 20, 'rgba(240,235,220,.6)', '', 'left', 388)
  label('RATING', 634, 155.9, 14, 'rgba(240,235,220,.42)', '', 'right', null, 3)
  label(model.rating, 634, 193.4, 56, '#e6c37a', 'bold', 'right', 388)

  if (images.dan) drawImage(ctx, images.dan, 26, 232, 152, 64)
  else label(model.dan, 26, 264, 36, '#e6c37a', 'bold', 'left', 152)
  label('RANK EXP', 200, 260.6, 16, muted, '', 'left', null, 2)
  const maxText = ' / ' + model.dpMax + ' PT'
  const maxWidth = label(maxText, 634, 259, 17, muted, '600', 'right')
  label(model.dp, 634 - maxWidth, 255, 30, '#f2ede0', 'bold', 'right', 250 - maxWidth)
  ctx.fillStyle = 'rgba(255,255,255,.14)'; roundedRect(ctx, 200, 281, 434, 10, 5); ctx.fill()
  if (model.progress > 0) {
    ctx.save(); roundedRect(ctx, 200, 281, 434, 10, 5); ctx.clip()
    const fill = ctx.createLinearGradient(200, 0, 200 + 434 * model.progress / 100, 0)
    fill.addColorStop(0, '#c9a25a'); fill.addColorStop(1, '#f0d18c')
    ctx.fillStyle = fill; ctx.fillRect(200, 281, 434 * model.progress / 100, 10); ctx.restore()
  }

  if (model.hasChart) {
    const lw = 176 * .17, radius = 88 - lw / 2 - 176 * .02
    ctx.beginPath(); ctx.arc(114, 426, radius, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = lw; ctx.stroke()
    const total = model.dist.reduce((sum, row) => sum + row.value, 0)
    let start = -Math.PI / 2
    model.dist.forEach(row => {
      const angle = total ? row.value / total * Math.PI * 2 : 0
      if (angle <= 0) return
      ctx.beginPath(); ctx.arc(114, 426, radius, start + .02, start + angle - .02)
      ctx.strokeStyle = row.color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.stroke(); start += angle
    })
  }
  label(model.stats[0][1], 114, 426, 40, '#f2ede0', '600', 'center', 140)
  // 4 行图例（18 × 1.5 行高，9 间距）；缺图时与弹窗相同显示空状态。
  const legendHeight = model.dist.length * 27 + Math.max(0, model.dist.length - 1) * 9 + (model.hasChart ? 0 : (model.dist.length ? 9 : 0) + 25.5)
  const legendTop = 426 - legendHeight / 2
  model.dist.forEach((row, i) => {
    const y = legendTop + 13.5 + i * 36
    ctx.beginPath(); ctx.arc(216, y, 6, 0, Math.PI * 2); ctx.fillStyle = row.color; ctx.fill()
    label(row.label, 230, y, 18, 'rgba(240,235,220,.82)')
    label(row.value + '%', 364, y, 18, '#f2ede0', '600', 'right')
  })
  if (!model.hasChart) label('暂无对局分布', 210, legendTop + model.dist.length * 36 + 12.75, 17, 'rgba(240,235,220,.4)')
  const rows = [ ['对局数', model.games, '半庄'], ['一位率', model.stats[1][1]], ['连对率', model.stats[2][1]],
    ['最长连对', model.maxTop2, '半庄'], ['最长避四', model.maxAvoid4, '半庄'] ]
  rows.forEach(([name, value, unit], i) => {
    const top = 312 + (i ? i * 46 - 2 : 0), y = top + (i ? 23 : 21)
    if (i) { ctx.fillStyle = 'rgba(240,235,220,.1)'; ctx.fillRect(370, top, 264, 1) }
    const unitWidth = unit ? label(unit, 634, y + 2, 16, muted, '', 'right') + 8 : 0
    const valueWidth = label(value, 634 - unitWidth, y, 25, '#f2ede0', 'bold', 'right', 150)
    label(name, 626 - unitWidth - valueWidth, y + 2, 17, 'rgba(240,235,220,.55)', '', 'right')
  })

  if (model.hasChart) {
    label('近 ' + model.histLen + ' 半庄顺位', 26, 562, 18, 'rgba(240,235,220,.6)', '', 'left', 608, 1)
    for (let i = 0; i < 4; i++) {
      label(i + 1, 37, 595.25 + i * 28.5, 15, 'rgba(240,235,220,.45)', '', 'center')
      const y = 598 + i * 80 / 3
      ctx.beginPath(); ctx.moveTo(74, y); ctx.lineTo(618, y)
      ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 2; ctx.lineCap = 'butt'; ctx.stroke()
    }
    const points = model.ranks.map((r, i) => [74 + i / (model.ranks.length - 1) * 544, 598 + (r - 1) / 3 * 80])
    ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
    ctx.strokeStyle = '#d9b26a'; ctx.lineWidth = 2.8; ctx.lineJoin = 'round'; ctx.stroke()
    points.forEach(([x, y], i) => { ctx.beginPath(); ctx.arc(x, y, 6.4, 0, Math.PI * 2); ctx.fillStyle = RANK_COLORS[Math.round(model.ranks[i]) - 1]; ctx.fill() })
  }
  label('◆ RCU 立直联盟', 330, 806, 18, 'rgba(240,235,220,.55)', '', 'center', null, 3)
  ctx.save(); ctx.globalAlpha = .9; drawImage(ctx, images.logo, 273, 822, 114, 38); ctx.restore()
  ctx.strokeStyle = 'rgba(217,164,65,.22)'; ctx.lineWidth = 2
  roundedRect(ctx, 1, 1, WIDTH - 2, HEIGHT - 2, 23); ctx.stroke()
  ctx.restore()
}
function loadCanvasImage(canvas, src) {
  return new Promise(resolve => {
    if (!src) return resolve(null)
    const image = canvas.createImage()
    const timer = setTimeout(() => resolve(null), 4000)
    image.onload = () => { clearTimeout(timer); resolve(image) }
    image.onerror = () => { clearTimeout(timer); resolve(null) }
    image.src = src
  })
}
async function loadPosterImages(canvas, model) {
  const sources = { background: model.bg, avatar: model.avatar, frame: model.frame, dan: model.danImage, logo: '/images/logo.png' }
  const images = await Promise.all(Object.entries(sources).map(async ([key, src]) => [key, await loadCanvasImage(canvas, src)]))
  return Object.fromEntries(images)
}
module.exports = { WIDTH, HEIGHT, posterModel, fitText, drawPoster, loadCanvasImage, loadPosterImages }
