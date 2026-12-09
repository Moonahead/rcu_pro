const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')
const vm = require('node:vm')
const { test } = require('node:test')
const { getProfileStore } = require('../miniprogram/utils/siteProfileCache')
const { buildDetail } = require('../miniprogram/utils/sitePlayer')
const plain = (value) => JSON.parse(JSON.stringify(value))
const pagePath = resolve(__dirname, '../miniprogram/pages/player-detail/player-detail.js')
const profile = (uid = '13179') => ({
  uid, name: '选手' + uid, level: '七段', dp: -12, dp_max: 1200, r: 1762.4,
  games: 4, first_rate: 0.25, top2_rate: 0.5, last_rate: 0.25, avg_rank: 2.5,
  total_pt: -20, max_streak_top2: 2, max_streak_avoid_four: 3,
  history: [
    { t: '2026-11-01 12:00:00', rank: 1, dp: 10, pt: 10, r: 1500, total_pt: 10, lv_name: '初段' },
    { t: '2026-11-02 12:00:00', rank: 2.5, dp: 0, pt: 0, r: 1490, total_pt: 10, lv_name: '初段' },
    { t: '2026-11-03 12:00:00', rank: 4, dp: -12, pt: -30, r: 1480, total_pt: -20, lv_name: '初段' },
    { t: '2026-11-04 12:00:00', rank: 2, dp: null, pt: null, r: null, total_pt: null },
  ],
})
const result = (uid) => ({ ok: true, profile: profile(uid), generated_at: '2026-12-03 16:15', fetchedAt: 1796716800000 })

function createPage(callFunction = async () => ({ result: result('13179') }), sharedApi) {
  let definition
  const calls = []
  let appReads = 0
  const api = sharedApi || {
    cloud: { callFunction: (arg) => { calls.push(arg); return callFunction(arg) } },
    stopPullDownRefresh: () => calls.push('stopRefresh'),
    navigateBack: (arg) => calls.push(arg), switchTab: (arg) => calls.push(arg),
    getMenuButtonBoundingClientRect: () => ({ top: 30, height: 32, left: 278 }),
    getWindowInfo: () => ({ windowWidth: 375, pixelRatio: 2 }),
  }
  vm.runInNewContext(readFileSync(pagePath, 'utf8'), {
    require: createRequire(pagePath), Page: (p) => { definition = p },
    getApp: () => { appReads++; return { globalData: { statusBarHeight: 24, player: { uid: 'other', name: '不应显示的登录用户' } } } },
    wx: api,
    setTimeout: () => 1, clearTimeout() {}, console,
  }, { filename: pagePath })
  return Object.assign({}, definition, {
    data: plain(definition.data), calls, api, appReads: () => appReads,
    setData(patch, callback) { Object.assign(this.data, plain(patch)); if (callback) callback() },
  })
}

test('详情映射使用官网值，零值不当作缺失，缺失值不补假零', () => {
  const detail = buildDetail({ ...profile(), dp: 0, r: 0, valid_rate: 0, avg_score: 0 })
  assert.equal(detail.player.dp, '0.0')
  assert.equal(detail.player.rating, '0.0')
  assert.equal(detail.player.progress, 0)
  assert.equal(detail.metrics.find((m) => m.label === '有效对局率').value, '0.0%')
  assert.equal(detail.records.find((m) => m.label === '平均得点').value, '0')
  assert.equal(detail.records.find((m) => m.label === '最高得点').value, '—')
  assert.equal(detail.matches[0].pt, '—')
  assert.equal(detail.matches[2].pt, '0.0')
  assert.equal(detail.history[3].rating, null)
  assert.equal(detail.history[2].dp, -12)
})

test('并列顺位单列，不把 2.5 位算成三位；分布基于完整历史', () => {
  const detail = buildDetail(profile())
  assert.equal(detail.distributionTotal, 4)
  assert.equal(detail.distribution.find((d) => d.label === '三位').count, 0)
  assert.equal(detail.distribution.find((d) => d.label === '并列').count, 1)
  assert.equal(detail.matches[2].rank, '2.5')
  assert.equal(detail.matches[2].tied, true)
  assert.equal(detail.distribution.reduce((n, d) => n + d.width, 0), 100)
})

test('历史数量不足时如实标注；最近对局只取最后20条并按新到旧展示', () => {
  const p = profile()
  p.games = 80
  p.history = Array.from({ length: 35 }, (_, i) => ({ t: String(i), rank: i % 4 + 1, dp: i }))
  const detail = buildDetail(p)
  assert.equal(detail.historyCount, 35)
  assert.equal(detail.matches.length, 20)
  assert.equal(detail.matches[0].time, '34')
  assert.equal(detail.matches[19].time, '15')
  assert.equal(detail.distributionTotal, 35)
  assert.match(detail.historyNote, /与总对局数不同/)
  assert.equal(buildDetail({ ...p, dp: 5000 }).player.progress, 100)
})

test('按指定 UID 调用官网档案服务，不读取登录玩家或模拟模式', async () => {
  const page = createPage()
  page.onLoad({ uid: '13179' })
  await new Promise(setImmediate)
  assert.equal(page.data.ready, true)
  assert.equal(page.data.player.uid, '13179')
  assert.equal(page.data.player.name, '选手13179')
  assert.equal(page.data.generatedAt, '2026-12-03 16:15')
  assert.equal(page.data.navHeight, 44)
  assert.equal(page.data.capsuleSpace, 105)
  assert.deepEqual(plain(page.calls[0]), { name: 'siteProfile', data: { uid: '13179', refresh: false } })
  assert.equal(page.appReads(), 1)
  assert.equal(page.data.chartValue, '-12.0')
  // 保存卡片保留同一 UID 的最近顺位及官网全局纪录，不能只传一条 ranks 数组。
  assert.deepEqual(page.data.posterCard.ranks, [1, 2.5, 4, 2])
  assert.equal(page.data.posterCard.maxTop2, 2)
  assert.equal(page.data.posterCard.maxAvoid4, 3)
  assert.equal(page.data.posterCard.games, '4')
  assert.equal(page.data.posterCard.top2rate, '50.0%')
  assert.equal(page.data.posterCard.bg, '/images/card/background-qinglong.jpg')
})

test('未传或非法 UID 不发云请求，不回退本人或演示选手', () => {
  for (const uid of [undefined, '', '../22226', 'null', '123&uid=22226', '1'.repeat(13)]) {
    const page = createPage()
    page.onLoad({ uid })
    assert.equal(page.calls.length, 0)
    assert.equal(page.data.ready, false)
    assert.equal(page.data.loading, false)
    assert.equal(page.data.notFound, true)
  }
})

test('云端返回另一个人或不完整档案时拒绝显示', async () => {
  for (const response of [result('22226'), { ok: true, profile: { uid: '13179' } }]) {
    const page = createPage(async () => ({ result: response }))
    page._uid = '13179'
    await page.loadProfile()
    assert.equal(page.data.ready, false)
    assert.match(page.data.error, /不匹配/)
    assert.deepEqual(page.data.player, {})
  }
})

test('官网不存在与未部署服务显示明确状态，无假数据', async () => {
  const page = createPage(async () => ({ result: { ok: false, code: 'NOT_FOUND', msg: '官网暂未找到这位选手' } }))
  page._uid = '13179'
  await page.loadProfile()
  assert.equal(page.data.notFound, true)
  assert.equal(page.data.ready, false)
  const missing = createPage(async () => { throw { errMsg: 'FUNCTION_NOT_FOUND' } })
  missing._uid = '13179'
  await missing.loadProfile()
  assert.match(missing.data.error, /部署 siteProfile/)
  assert.equal(missing.data.loading, false)
})

test('刷新失败保留已读取档案，重试强制同步官网而非更换玩家', async () => {
  let count = 0
  const page = createPage(async () => {
    if (++count > 1) throw new Error('offline')
    return { result: result('13179') }
  })
  page._uid = '13179'
  await page.loadProfile()
  await page.retry()
  assert.equal(page.data.ready, true)
  assert.equal(page.data.player.uid, '13179')
  assert.equal(page.data.refreshing, false)
  assert.equal(page.data.error, 'offline')
  assert.equal(page.calls.filter((c) => c.name)[1].data.refresh, true)
})

test('三种走势固定显示全部历史；全缺测与单点数据都不生成模拟曲线', async () => {
  const page = createPage()
  page._uid = '13179'
  await page.loadProfile()
  page.switchChart({ currentTarget: { dataset: { tab: 'rating' } } })
  assert.equal(page.data.chartTitle, 'Rating')
  assert.equal(page.data.chartValue, '1480.0')
  assert.equal(page._chartValues[3], null)
  page.switchChart({ currentTarget: { dataset: { tab: 'pt' } } })
  assert.equal(page.data.chartValue, '-20.0')
  page._history = Array.from({ length: 30 }, (_, i) => ({ time: String(i), totalPt: i }))
  page.updateChart()
  assert.equal(page.data.chartCount, 30)
  assert.equal(page._chartValues.length, 30)
  assert.equal(page._chartValues[0], 0)
  assert.equal(page._chartValues[29], 29)
  page._history = [{ time: '', totalPt: null }]
  page.updateChart()
  assert.equal(page.data.chartEmpty, true)
  page._history = [{ time: '', totalPt: 0 }]
  page.updateChart()
  assert.equal(page.data.chartEmpty, false)
  assert.equal(page.data.chartValue, '0.0')
})

test('空历史仍显示真实身份与统计，图表和最近对局为空', async () => {
  const response = result('13179')
  response.profile.history = []
  response.profile.games = 0
  const page = createPage(async () => ({ result: response }))
  page._uid = '13179'
  await page.loadProfile()
  assert.equal(page.data.ready, true)
  assert.equal(page.data.player.games, '0')
  assert.equal(page.data.chartEmpty, true)
  assert.equal(page.data.distributionTotal, 0)
  assert.deepEqual(page.data.matches, [])
})

test('请求期间离开页面，异步结果不再写入已销毁页面；重复点击不重复请求', async () => {
  let finish
  const page = createPage(() => new Promise((resolve) => { finish = resolve }))
  page._uid = '13179'
  const promise = page.loadProfile()
  await page.loadProfile()
  assert.equal(page.calls.length, 1)
  page.onUnload()
  finish({ result: result('13179') })
  await promise
  assert.equal(page.data.ready, false)
})

test('图片失败回退、返回兜底和详情路由配置完整', () => {
  const page = createPage()
  page.onAvatarError()
  page.onDanError()
  assert.equal(page.data.avatarFailed, true)
  assert.equal(page.data.danFailed, true)
  page.goBack()
  page.calls[0].fail()
  assert.equal(page.calls[1].url, '/pages/ranking/ranking')
  const app = JSON.parse(readFileSync(resolve(__dirname, '../miniprogram/app.json')))
  assert.ok(app.pages.includes('pages/player-detail/player-detail'))
  const source = readFileSync(pagePath, 'utf8')
  assert.doesNotMatch(source, /mockProfile|demoSnapshot|profileStats|getSimulateMode/)
})

test('Canvas 保留负数和缺口，单点与常数曲线可绘制，退出后不再画', () => {
  const lines = []
  const strokeLines = []
  let path = []
  const dots = []
  const labels = []
  const ctx = {
    scale() {}, clearRect() {}, beginPath() { path = [] }, stroke() { strokeLines.push(...path) }, fill() {}, closePath() {},
    createLinearGradient() { return { addColorStop() {} } },
    moveTo(x, y) { lines.push(['move', x, y]) },
    lineTo(x, y) { lines.push(['line', x, y]); path.push([x, y]) },
    arc(x, y, r) { dots.push([x, y, r]) },
    fillText(label) { labels.push(label) },
  }
  let definition
  const canvas = { getContext: () => ctx }
  const query = {
    in() { return query }, select() { return query }, fields() { return query },
    exec(fn) { fn([{ node: canvas, width: 300, height: 180 }]) },
  }
  vm.runInNewContext(readFileSync(pagePath, 'utf8'), {
    require: createRequire(pagePath), Page: (p) => { definition = p },
    wx: { createSelectorQuery: () => query, getWindowInfo: () => ({ pixelRatio: 2 }) },
    setTimeout, clearTimeout,
  })
  const page = { ...definition, data: { chartEmpty: false, chartTab: 'rating' }, _chartValues: [-12, null, 0, 10] }
  page.drawChart(false)
  assert.equal(canvas.width, 600)
  assert.equal(canvas.height, 360)
  assert.equal(dots.length, 3)
  // 前四条 lineTo 是网格；数据线只连接 0→10，不能跨 null 将 -12 连到 0。
  assert.equal(strokeLines.length, 5)
  assert.ok(labels.some((label) => Number(label) < 0))
  for (const values of [[0], [5, 5, 5]]) {
    page._chartValues = values
    page.drawChart(false)
    assert.ok(lines.every((row) => Number.isFinite(row[1]) && Number.isFinite(row[2])))
    assert.ok(dots.every((row) => row.every(Number.isFinite)))
  }
  const before = lines.length
  page._destroyed = true
  page.drawChart(false)
  assert.equal(lines.length, before)
})

test('共用档案模型完整映射所选 UID，保留缺失值与官网进度含义', () => {
  const detail = buildDetail({ ...profile(), slogan: '选手签名', provisional: true })
  assert.equal(detail.archive.uid, '13179')
  assert.equal(detail.archive.id, '#13179')
  assert.equal(detail.archive.name, detail.player.name)
  assert.equal(detail.archive.matchCount, detail.player.games)
  assert.equal(detail.archive.dan, detail.player.level)
  assert.equal(detail.archive.danPoint, detail.player.dp)
  assert.equal(detail.archive.danPointMax, detail.player.dpMax)
  assert.equal(detail.archive.progressNote, detail.player.progressNote)
  assert.equal(detail.archive.provisional, true)
  assert.equal(detail.archive.bio, '选手签名')
  assert.equal(detail.archive.peakLabel, '记录峰值 R')
  assert.equal(detail.metrics.length, 6)
  const empty = buildDetail({ uid: '22226', history: [] })
  assert.equal(empty.archive.id, '#22226')
  assert.equal(empty.archive.matchCount, '—')
  assert.equal(empty.archive.peakRating, '—')
  assert.equal(empty.archive.danPoint, '—')
  assert.equal(empty.averageRank, '—')
})

test('环形分布保留并列扇区，零值不画，销毁后不画', () => {
  let definition
  const arcs = []
  const colors = []
  const ctx = {
    scale() {}, beginPath() {},
    arc(...args) { arcs.push(args) },
    stroke() { colors.push(this.strokeStyle) },
  }
  const canvas = { getContext: () => ctx }
  const selectors = []
  const query = {
    in() { return query }, select(id) { selectors.push(id); return query }, fields() { return query },
    exec(fn) { fn([{ node: canvas, width: 104, height: 104 }]) },
  }
  vm.runInNewContext(readFileSync(pagePath, 'utf8'), {
    require: createRequire(pagePath), Page: (p) => { definition = p },
    wx: { createSelectorQuery: () => query, getWindowInfo: () => ({ pixelRatio: 2 }) },
    setTimeout, clearTimeout,
  })
  const detail = buildDetail(profile())
  const page = { ...definition, data: detail }
  page.drawDistribution()
  assert.equal(canvas.width, 208)
  assert.equal(canvas.height, 208)
  const nonzero = detail.distribution.filter((row) => row.count)
  assert.equal(arcs.length, nonzero.length)
  assert.deepEqual(colors, nonzero.map((row) => row.color))
  assert.ok(selectors.every((id) => id === '#detailDistribution'))
  assert.ok(arcs.every((args) => args[4] > args[3]))
  // 单个极小并列扇区仍为正向，不能画成几乎一整圈。
  page.data = { distributionTotal: 100000, distribution: [{ count: 1, color: '#123' }] }
  page.drawDistribution()
  const last = arcs.at(-1)
  assert.ok(last[4] > last[3] && last[4] - last[3] < 0.001)
  const before = arcs.length
  page._destroyed = true
  page.drawDistribution()
  assert.equal(arcs.length, before)
  page._destroyed = false
  page.data.distributionTotal = 0
  page.drawDistribution()
  assert.equal(arcs.length, before)
})

test('无可用走势但有顺位记录时，仍绘制环形分布', () => {
  let definition
  let timer
  vm.runInNewContext(readFileSync(pagePath, 'utf8'), {
    require: createRequire(pagePath), Page: (p) => { definition = p },
    wx: {}, setTimeout: (fn) => { timer = fn; return 1 }, clearTimeout() {},
  })
  const calls = []
  const page = {
    ...definition, data: { chartEmpty: true, distributionTotal: 1 },
    drawChart() { calls.push('chart') }, drawDistribution() { calls.push('distribution') },
  }
  page.queueDraw()
  timer()
  assert.deepEqual(calls, ['chart', 'distribution'])
})

// 可控时钟同时覆盖 Canvas RAF 与老环境 setTimeout 回退，不依赖真实计时。
function animatedCanvas({ fallback = false, delayedQuery = false } = {}) {
  let definition
  let now = 0
  let id = 0
  const pending = new Map()
  const cancelled = []
  const queries = []
  const paints = []
  const strokes = []
  const fills = []
  let path = []
  const ctx = {
    scale() {}, clearRect() { paints.push(now) },
    beginPath() { path = [] }, closePath() {},
    moveTo(x, y) { path.push([x, y]) }, lineTo(x, y) { path.push([x, y]) },
    arc() {}, fillText() {},
    stroke() { strokes.push({ color: this.strokeStyle, path: path.slice() }) },
    fill() { fills.push(this.fillStyle) },
    createLinearGradient() { return { addColorStop() {} } },
  }
  const enqueue = (fn) => { const key = id++; pending.set(key, fn); return key }
  const cancel = (key) => { cancelled.push(key); pending.delete(key) }
  const canvas = { getContext: () => ctx }
  if (!fallback) Object.assign(canvas, { requestAnimationFrame: enqueue, cancelAnimationFrame: cancel })
  const response = [{ node: canvas, width: 300, height: 180 }]
  const query = {
    in() { return query }, select() { return query }, fields() { return query },
    exec(fn) { if (delayedQuery) queries.push(() => fn(response)); else fn(response) },
  }
  vm.runInNewContext(readFileSync(pagePath, 'utf8'), {
    require: createRequire(pagePath), Page: (p) => { definition = p },
    wx: { createSelectorQuery: () => query, getWindowInfo: () => ({ pixelRatio: 2 }) },
    Date: { now: () => now }, setTimeout: enqueue, clearTimeout: cancel,
  })
  const page = {
    ...definition, data: plain(definition.data), _chartValues: [-12, null, 0, 10],
    setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb() },
  }
  page.data.chartEmpty = false
  return {
    page, pending, cancelled, paints, strokes, fills, queries,
    tick(time) { now = time; const jobs = [...pending.values()]; pending.clear(); jobs.forEach((fn) => fn()) },
  }
}

test('三种指标与个人档案同色，均有原版渐变面积填充', () => {
  const h = animatedCanvas()
  for (const [tab, color, filled] of [['dp', '#16a34a', true], ['pt', '#b45309', true], ['rating', '#3e7e8e', true]]) {
    h.strokes.length = 0
    h.fills.length = 0
    h.page.data.chartTab = tab
    h.page.drawChart(false)
    assert.ok(h.strokes.some((s) => s.color === color && s.path.length > 1))
    assert.equal(h.fills.some((f) => typeof f === 'object'), filled)
    assert.equal(h.pending.size, 0)
  }
})

test('切换后曲线重新逐帧生长，500ms 到终点；取消帧号 0 也有效', () => {
  const h = animatedCanvas()
  h.page.drawChart()
  const staleFrame = [...h.pending.values()][0]
  assert.equal(h.pending.size, 1)
  h.page.data.chartTab = 'pt'
  h.page.drawChart()
  assert.ok(h.cancelled.includes(0))
  const before = h.paints.length
  staleFrame()
  assert.equal(h.paints.length, before, '已经取消的帧不能重画旧图')
  h.tick(250)
  assert.equal(h.pending.size, 1)
  const partial = h.strokes.filter((s) => s.color === '#b45309').at(-1).path.at(-1)[0]
  assert.ok(partial > 46 && partial < 288)
  h.tick(500)
  assert.equal(h.pending.size, 0)
  assert.equal(h.strokes.filter((s) => s.color === '#b45309').at(-1).path.at(-1)[0], 288)
})

test('快速切换只保留最后的查询，空态、隐藏、退出立即取消动画', () => {
  const h = animatedCanvas({ delayedQuery: true })
  h.page.drawChart()
  h.page.data.chartTab = 'rating'
  h.page.drawChart()
  h.queries[0]()
  assert.equal(h.paints.length, 0, '过期 selectorQuery 不能画旧图')
  h.queries[1]()
  assert.equal(h.pending.size, 1)
  h.page.onHide()
  assert.equal(h.pending.size, 0)
  const before = h.paints.length
  h.page.drawChart()
  assert.equal(h.queries.length, 2)
  h.page._hidden = false
  h.page.data.chartEmpty = true
  h.page.drawChart()
  assert.equal(h.paints.length, before)
  h.page.data.chartEmpty = false
  h.page.drawChart()
  h.queries.at(-1)()
  assert.equal(h.pending.size, 1)
  h.page.onUnload()
  assert.equal(h.pending.size, 0)
})

test('无 Canvas RAF 时定时器仍能完成动画，更新全量历史时作废旧帧', () => {
  const h = animatedCanvas({ fallback: true })
  h.page.drawChart()
  h.tick(250)
  assert.equal(h.pending.size, 1)
  h.tick(500)
  assert.equal(h.pending.size, 0)
  h.page.drawChart()
  const staleFrame = [...h.pending.values()][0]
  h.page._history = Array.from({ length: 25 }, (_, i) => ({ time: '2026-12-01', dp: i }))
  h.page.updateChart()
  const before = h.paints.length
  staleFrame()
  assert.equal(h.paints.length, before)
  assert.equal(h.page.data.chartCount, 25)
  assert.equal(h.pending.size, 1, '只剩布局后的重绘计时器')
})

test('详情分享沿用指定 UID，不读登录用户；海报顺位仅取已有最后 20 局', async () => {
  const page = createPage()
  page._uid = '13179'
  await page.loadProfile()
  assert.equal(page.onShareAppMessage().path, '/pages/player-detail/player-detail?uid=13179')
  assert.deepEqual(plain(page.data.posterCard.ranks), [1, 2.5, 4, 2])
  assert.equal(page.appReads(), 0)
  page.data.ready = false
  assert.equal(page.onShareAppMessage().path, '/pages/ranking/ranking')
})

test('加载中的下拉刷新不重复发请求，也不会留下刷新转圈', () => {
  const page = createPage()
  page._uid = '13179'; page._loading = true
  page.onPullDownRefresh()
  assert.deepEqual(page.calls, ['stopRefresh'])
})

test('详情进度跟随当前 UID 的请求，刷新失败退出进度并保留原档案', async () => {
  let resolve, reject
  const pending = () => new Promise((yes, no) => { resolve = yes; reject = no })
  const page = createPage(pending)
  page._uid = '13179'
  const initial = page.loadProfile()
  assert.equal(page.data.loading, true)
  assert.equal(page.data.progressStage, 0)
  assert.equal(page.data.ready, false)
  resolve({ result: result('13179') })
  await initial
  assert.equal(page.data.loading, false)
  assert.equal(page.data.progressStage, 2)
  const original = plain(page.data.player)
  const refresh = page.loadProfile(true)
  assert.equal(page.data.refreshing, true)
  assert.equal(page.data.loading, false)
  assert.equal(page.data.progressStage, 0)
  reject(new Error('网络断开'))
  await refresh
  assert.equal(page.data.refreshing, false)
  assert.deepEqual(plain(page.data.player), original)
  assert.match(page.data.error, /网络断开/)
})

test('退出后再次进入同一档案立即展示完整缓存，不再调用云函数', async () => {
  let count = 0
  const first = createPage(async () => { count++; return { result: result('13179') } })
  first._uid = '13179'; await first.loadProfile(); first.onUnload()
  const second = createPage(undefined, first.api)
  second.onLoad({ uid: '13179' })
  assert.equal(second.data.ready, true)
  assert.equal(second.data.loading, false)
  assert.equal(second.data.refreshing, false)
  assert.equal(count, 1)
  assert.equal(second.data.historyCount, 4)
  assert.deepEqual(second.data.posterCard.ranks, [1, 2.5, 4, 2])
})

test('进入详情直接复用卡片预读；旧版缓存先展示，后台失败仍保留', async () => {
  let finish, count = 0
  const page = createPage(() => { count++; return new Promise(resolve => { finish = resolve }) })
  const store = getProfileStore(page.api)
  const prefetch = store.fetch('13179')
  page._uid = '13179'
  const enter = page.loadProfile()
  assert.equal(count, 1)
  finish({ result: result('13179') }); await Promise.all([prefetch, enter])
  assert.equal(page.data.ready, true)
  page.onUnload()
  store.setVersion('new-version')
  const second = createPage(undefined, page.api)
  second.onLoad({ uid: '13179' })
  assert.equal(second.data.ready, true)
  assert.equal(second.data.loading, false)
  assert.equal(second.data.refreshing, true)
  assert.equal(count, 2)
  finish({ result: { ok: false, msg: '网络断开' } })
  await new Promise(setImmediate)
  assert.equal(second.data.ready, true)
  assert.equal(second.data.refreshing, false)
  assert.equal(second.data.error, '网络断开')
  assert.equal(second.data.player.uid, '13179')
})
