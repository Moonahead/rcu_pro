const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { playerShare, validUid } = require('../miniprogram/utils/playerShare')
const { WIDTH, HEIGHT, posterModel, drawPoster, fitText, loadPosterImages } = require('../miniprogram/utils/playerPoster')
const { buildPlayerCard } = require('../miniprogram/utils/playerCard')
const plain = value => JSON.parse(JSON.stringify(value))
function component(api = {}, utilities = {}) {
  const filename = path.resolve(__dirname, '../miniprogram/components/player-share/index.js')
  let definition
  const events = [], notices = [], draws = [], menus = [], loading = []
  const ctx = { scale: (...args) => draws.push(args) }
  const canvas = { getContext: () => ctx }
  const q = { in() { return this }, select() { return this }, fields() { return this }, exec(fn) { fn([{ node: canvas }]) } }
  const wx = {
    showLoading: () => loading.push('show'), hideLoading: () => loading.push('hide'),
    showShareImageMenu: opts => { menus.push(opts.path); opts.success() },
    createSelectorQuery: () => q,
    canvasToTempFilePath: opts => opts.success({ tempFilePath: '/tmp/player.png' }),
    saveImageToPhotosAlbum: opts => opts.success(),
    showToast: opts => notices.push(opts), showModal: opts => notices.push(opts), openSetting: opts => notices.push(opts), ...api,
  }
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    Component: d => { definition = d }, wx,
    require: () => ({ WIDTH, HEIGHT, posterModel, drawPoster: (context, model) => draws.push(model), loadPosterImages: async () => ({}), ...utilities }),
  })
  const c = { ...definition.methods, data: { ...plain(definition.data), player: { uid: '13179', name: '所选选手', dp: 0, games: 0 }, card: {}, metrics: [] },
    setData(p) { Object.assign(this.data, p) }, triggerEvent(name, detail) { events.push({ name, detail }) } }
  return { c, events, notices, canvas, draws, menus, loading, detached: () => definition.lifetimes.detached.call(c) }
}

test('分享仅使用所选 UID；无效 UID 返回榜单，绝不回退到登录用户', () => {
  assert.ok(validUid('13179')); assert.ok(!validUid('../1')); assert.ok(!validUid(''))
  assert.equal(playerShare({ uid: '42', name: '甲' }).path, '/pages/player-detail/player-detail?uid=42')
  assert.equal(playerShare({ uid: '42', name: '甲' }).title, '甲 · RCU Pro 选手档案')
  assert.equal(playerShare({ uid: 'bad' }).path, '/pages/ranking/ranking')
  assert.equal(playerShare(null).imageUrl, '/images/logo.png')
  assert.equal(playerShare({ uid: '42' }, { uid: '43', shareImage: '/wrong.png' }).imageUrl, '/images/logo.png')
})

test('海报映射保留零值 / 负值 / 缺失值；不生成 PT、段位或假对局', () => {
  const model = posterModel({ uid: 42, name: '甲', dp: -15, dpMax: 120, rating: 0, games: 0 }, { ranks: [1, null, 2.5, 9] }, [{ label: '一位率', value: '0.0%' }])
  assert.equal(model.dp, '-15'); assert.equal(model.rating, '0'); assert.equal(model.games, '0')
  assert.deepEqual(model.ranks, [1, 2.5]); assert.equal(model.stats[1][1], '0.0%')
  assert.equal(model.stats[0][1], '1.75'); assert.equal(model.sourceTime, '')
  assert.throws(() => posterModel({ uid: 'bad' }))
})

test('海报为固定 3:4；长昵称按字宽截断；Logo 和文案在安全边界内', () => {
  assert.equal(WIDTH / HEIGHT, 3 / 4)
  const calls = []
  const ctx = new Proxy({
    measureText: s => ({ width: Array.from(s).length * 20 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    fillText: (s, x, y) => calls.push({ s, x, y }), drawImage: (...args) => calls.push({ image: args }),
  }, { get: (obj, key) => key in obj ? obj[key] : () => {} })
  assert.equal(fitText(ctx, '很长很长的昵称', 70), '很长…')
  drawPoster(ctx, posterModel({ uid: '42', name: '长'.repeat(100) }), { logo: { width: 300, height: 100 } })
  const logo = calls.find(c => c.image).image
  assert.ok(logo[1] + logo[3] < WIDTH); assert.ok(logo[2] + logo[4] <= HEIGHT - 20)
  assert.ok(calls.filter(c => c.y).every(c => c.y < HEIGHT - 22))
  assert.ok(calls.some(c => c.s === '暂无对局分布'))
})

test('保存卡片沿用排行榜快照的背景 / 签名 / 分布 / 连续纪录，不截短顺位', () => {
  const player = { uid: '42', name: '甲', avatar: '/avatar.png', games: 55, progress: 37,
    dp: 40, dpMax: 100, winrate: '18.2%', top2rate: '63.6%', slogan: '排行签名' }
  const card = buildPlayerCard(player, { rank: Array.from({ length: 25 }, (_, i) => i % 4 + 1), maxTop2: 16, maxAvoid4: 28 })
  const model = posterModel({ ...player, bio: '其他简介' }, card)
  assert.equal(model.bg, card.bg); assert.equal(model.frame, card.frame)
  assert.equal(model.avatar, player.avatar); assert.equal(model.slogan, card.slogan)
  assert.deepEqual(model.dist, card.dist); assert.notEqual(model.dist, card.dist)
  assert.deepEqual(model.ranks, card.ranks); assert.equal(model.histLen, 25)
  assert.equal(model.stats[0][1], card.avgRankText); assert.equal(model.stats[2][1], card.top2rate)
  assert.equal(model.maxTop2, '16'); assert.equal(model.maxAvoid4, '28'); assert.equal(model.progress, 37)
  card.ranks[0] = 4; card.dist[0].value = 0
  assert.equal(model.ranks[0], 1); assert.notEqual(model.dist[0].value, 0)
  assert.equal(posterModel({ uid: '43' }).bg, buildPlayerCard({}).bg)
})

test('四张官网背景本地可用，来源与内容校验值对应且控制包体积', () => {
  const crypto = require('node:crypto')
  const dir = path.resolve(__dirname, '../miniprogram/images/card')
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'backgrounds.source.json')))
  assert.equal(manifest.assets.length, 4)
  let total = 0
  const hashes = new Set()
  for (const asset of manifest.assets) {
    const data = fs.readFileSync(path.join(dir, asset.file))
    assert.match(asset.source, /^https:\/\/rcu-league\.com\/rcu-pro\/images\/card\/background-/)
    assert.equal(data.subarray(0, 2).toString('hex'), 'ffd8')
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'), asset.sha256)
    assert.equal(buildPlayerCard({}, { rank: [asset.rank] }).bg, '/images/card/' + asset.file)
    hashes.add(asset.sha256); total += data.length
  }
  assert.equal(hashes.size, 4); assert.ok(total < 1024 * 1024)
})

test('四圣兽按最近有效整数顺位映射；跳过并列与缺失值，默认朱雀', () => {
  const backgrounds = ['main', 'qinglong', 'baihu', 'xuanwu']
  for (const [i, name] of backgrounds.entries()) {
    const card = buildPlayerCard({}, { rank: [4, i + 1, 2.5, null, 'bad'] })
    assert.equal(card.bg, `/images/card/background-${name}.jpg`)
    assert.equal(posterModel({ uid: '42' }, card).bg, card.bg)
  }
  assert.equal(buildPlayerCard({}, { rank: [2, 2.5] }).beastName, '青龙')
  assert.equal(buildPlayerCard({}, { rank: [4, '2', 2.5] }).beastName, '青龙')
  for (const rank of [[], [2.5, null, 0, 5], [1.5, 3.5]]) {
    assert.equal(buildPlayerCard({}, { rank }).beastName, '朱雀')
  }
  // 与官网 0.01 的容差一致；仅影响选图，不篡改对局顺位。
  const ranks = [2, 3.001, 2.5]
  assert.equal(buildPlayerCard({}, { rank: ranks }).beastName, '白虎')
  assert.deepEqual(ranks, [2, 3.001, 2.5])
})

test('导出加载同一组素材；头像或段位素材失败时保留背景、头像框和 Logo', async () => {
  const sources = []
  const canvas = { createImage() {
    return { set src(value) { sources.push(value); queueMicrotask(() => value.includes('missing') ? this.onerror() : this.onload()) } }
  } }
  const images = await loadPosterImages(canvas, { bg: '/bg.jpg', avatar: '/missing-avatar.png', frame: '/frame.png', danImage: '/missing-dan.png' })
  assert.deepEqual(sources, ['/bg.jpg', '/missing-avatar.png', '/frame.png', '/missing-dan.png', '/images/logo.png'])
  assert.ok(images.background); assert.ok(images.frame); assert.ok(images.logo)
  assert.equal(images.avatar, null); assert.equal(images.dan, null)
})

test('重复点击只导出一次；选手快照不被异步属性修改污染', async () => {
  let resolveImage
  const image = new Promise(resolve => { resolveImage = resolve })
  const { c, canvas, events, draws, menus, loading } = component({}, { loadPosterImages: () => image })
  const first = c.open(); await c.open()
  c.data.player = { uid: '22226', name: '其他选手' }
  resolveImage(null); await first
  assert.equal(canvas.width, 1320); assert.equal(canvas.height, 1760)
  assert.equal(events.length, 1); assert.equal(events[0].detail.uid, '13179')
  assert.equal(draws.at(-1).uid, '13179'); assert.equal(c.data.previewUid, '13179')
  assert.deepEqual(menus, ['/tmp/player.png']); assert.deepEqual(loading, ['show', 'hide'])
})

test('关闭或组件卸载会丢弃迟到的导出结果', async () => {
  for (const unload of [false, true]) {
    let done
    const { c, events, detached, menus, loading } = component({ canvasToTempFilePath: opts => { done = opts.success } })
    const pending = c.open(); await new Promise(resolve => setImmediate(resolve))
    if (unload) detached(); else c.close()
    done({ tempFilePath: '/old.png' }); await pending
    assert.equal(events.length, 0); assert.equal(c.data.path, '')
    assert.deepEqual(menus, []); assert.deepEqual(loading, ['show', 'hide'])
  }
})

test('保存成功、连点锁、取消、权限拒绝与普通失败都提供正确反馈', async () => {
  let finish
  const success = component({ saveImageToPhotosAlbum: opts => { finish = opts.success } })
  success.c.data.path = '/image.png'
  const pending = success.c.save(); await success.c.save()
  assert.ok(success.c.data.saving); finish(); await pending
  assert.equal(success.notices.length, 1); assert.equal(success.notices[0].title, '卡片已保存到相册')
  for (const [errMsg, title] of [['saveImageToPhotosAlbum:fail auth deny', '需要相册权限'], ['saveImageToPhotosAlbum:fail cancel', null], ['disk full', '保存失败，请重试']]) {
    const { c, notices } = component({ saveImageToPhotosAlbum: opts => opts.fail({ errMsg }) })
    c.data.path = '/image.png'; await c.save()
    assert.equal(c.data.saving, false); assert.equal(notices.length, title ? 1 : 0)
    if (title) assert.equal(notices[0].title, title)
  }
})

test('图片分享使用选手快照，与档案链接分离；连点及保存互斥', async () => {
  const calls = []
  let finish
  const { c } = component({ showShareImageMenu: opts => { calls.push(opts.path); finish = opts.success } })
  const pending = c.open()
  await new Promise(resolve => setImmediate(resolve))
  c.data.player = { uid: '22226', name: '另一个选手' }
  await c.shareCard(); await c.save(); await c.open()
  assert.deepEqual(calls, ['/tmp/player.png'])
  assert.equal(c.data.previewUid, '13179'); assert.equal(c.data.sharing, true)
  finish(); await pending
  assert.equal(c.data.sharing, false)
  c.data.saving = true; await c.shareCard(); assert.equal(calls.length, 1)
  c.data.saving = false; c.data.path = ''; await c.shareCard(); assert.equal(calls.length, 1)
  c.data.path = '/image.png'; c.data.busy = true; await c.shareCard(); assert.equal(calls.length, 1)
})

test('旧客户端或菜单失败只提供下载回退，不重复打开图片预览', async () => {
  for (const supported of [false, true]) {
    const saved = [], prompts = []
    const { c, notices } = component({
      showShareImageMenu: supported ? opts => opts.fail({ errMsg: 'showShareImageMenu:fail unavailable' }) : undefined,
      previewImage: () => assert.fail('不应打开第二张卡片预览'),
      showModal: opts => { prompts.push(opts); opts.success({ confirm: true }) },
      saveImageToPhotosAlbum: opts => { saved.push(opts.filePath); opts.success() },
    })
    c.data.path = '/selected.png'; await c.shareCard()
    assert.deepEqual(saved, ['/selected.png']); assert.equal(prompts[0].confirmText, '下载图片')
    assert.equal(notices[0].title, '卡片已保存到相册'); assert.equal(c.data.sharing, false)
    assert.equal(c.data.saving, false)
  }
  const cancel = component({ showShareImageMenu: opts => opts.fail({ errMsg: 'showShareImageMenu:fail cancel' }) })
  cancel.c.data.path = '/selected.png'; await cancel.c.shareCard()
  assert.equal(cancel.notices.length, 0); assert.equal(cancel.c.data.sharing, false)
  const dismissed = component({ showShareImageMenu: undefined, showModal: opts => opts.success({ confirm: false }),
    saveImageToPhotosAlbum: () => assert.fail('取消后不应保存') })
  dismissed.c.data.path = '/selected.png'; await dismissed.c.shareCard()
  assert.equal(dismissed.c.data.sharing, false); assert.equal(dismissed.notices.length, 0)
  const fail = component({ showShareImageMenu: undefined, showModal: opts => opts.fail({ errMsg: 'failed' }) })
  fail.c.data.path = '/selected.png'; await fail.c.shareCard()
  assert.equal(fail.notices[0].title, '暂时无法分享，请重试'); assert.equal(fail.c.data.sharing, false)
})

test('生成加载提示先关闭再打开原生菜单；取消后可再次点击', async () => {
  const order = []
  const { c } = component({
    showLoading: () => order.push('show'), hideLoading: () => order.push('hide'),
    showShareImageMenu: opts => { order.push('menu'); opts.fail({ errMsg: 'cancel' }) },
  })
  await c.open(); await c.open()
  assert.deepEqual(order, ['show', 'hide', 'menu', 'show', 'hide', 'menu'])
  assert.equal(c.data.busy, false); assert.equal(c.data.sharing, false)
})

test('卸载后忽略迟到的分享失败，不再打开预览或弹提示', async () => {
  let fail
  const calls = []
  const { c, notices, detached } = component({
    showShareImageMenu: opts => { fail = opts.fail },
    previewImage: opts => { calls.push(opts.current); opts.success() },
  })
  c.data.path = '/selected.png'; const pending = c.shareCard()
  detached(); fail({ errMsg: 'unavailable' }); await pending
  c.setData = () => assert.fail('卸载后不能更新组件')
  await c.open(); await c.shareCard(); await c.save()
  assert.equal(calls.length, 0); assert.equal(notices.length, 0)
})

test('分享组件入口语义明确，不再创建重复的卡片预览', () => {
  const wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/player-share/index.wxml'), 'utf8')
  const [inline, preview] = wxml.split('<!-- 固定独立绘图尺寸')
  assert.match(inline, /bindtap="open"[^>]*>分享卡片图片/)
  assert.match(inline, /open-type="share"[^>]*data-uid="{{player.uid}}"[^>]*>分享档案链接/)
  assert.match(preview, /id="posterCanvas"/)
  assert.doesNotMatch(wxml, /poster-overlay|poster-sheet|poster-image|poster-close/)
  assert.doesNotMatch(preview, /open-type="share"/)
})

test('导出失败可重试、无效 UID 不打开预览；缺少 canvas 不崩溃', async () => {
  const fail = component({ canvasToTempFilePath: opts => opts.fail(new Error('failed')) })
  await fail.c.open(); assert.ok(fail.c.data.error); assert.equal(fail.c.data.busy, false)
  fail.c.data.player.uid = ''; fail.c.close(); await fail.c.open()
  assert.equal(fail.menus.length, 0); assert.equal(fail.c.data.busy, false)
  assert.deepEqual(fail.loading, ['show', 'hide'])
  const missing = component({ createSelectorQuery: () => ({ in() { return this }, select() { return this }, fields() { return this }, exec(fn) { fn([]) } }) })
  await missing.c.open(); assert.ok(missing.c.data.error)
})

test('两页接入原生分享和相同的反馈组件，不引入重型运行时 UI 库', () => {
  for (const name of ['ranking', 'player-detail']) {
    const base = path.resolve(__dirname, '../miniprogram/pages', name, name)
    const config = JSON.parse(fs.readFileSync(base + '.json'))
    assert.ok(config.enablePullDownRefresh)
    assert.equal(config.usingComponents['player-share'], '/components/player-share/index')
    assert.equal(config.usingComponents['rcu-state'], '/components/rcu-state/index')
    assert.match(fs.readFileSync(base + '.js', 'utf8'), /onShareAppMessage/)
  }
})
