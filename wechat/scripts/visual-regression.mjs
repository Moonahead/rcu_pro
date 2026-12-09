import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
const require = createRequire(import.meta.url)
const { payload, root } = require('../tests/visual/preview.cjs')
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/visual')
const baseline = path.join(dir, 'baselines'), artifacts = path.join(dir, 'artifacts')
const update = process.argv.includes('--update')
fs.mkdirSync(artifacts, { recursive: true }); fs.mkdirSync(baseline, { recursive: true })
function compareBuffers(expected, actual) {
  const a = PNG.sync.read(expected), b = PNG.sync.read(actual)
  if (a.width !== b.width || a.height !== b.height) return { ok: false, reason: `尺寸变化 ${a.width}×${a.height} → ${b.width}×${b.height}` }
  const diff = new PNG({ width: a.width, height: a.height })
  const pixels = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: .1 })
  // 最多允许 30 个噪点，不按整页百分比放宽，避免长页面吞掉局部 Logo 的缺失。
  return { ok: pixels <= 30, reason: `${pixels} 个差异像素`, diff: PNG.sync.write(diff) }
}
// 验证对比确实能发现改变，而不是截图脚本永远通过。
if (process.argv.includes('--self-test')) {
  const a = new PNG({ width: 20, height: 20 }), b = new PNG({ width: 20, height: 20 })
  a.data.fill(255); b.data.fill(255)
  for (let i = 0; i < 400; i++) { b.data[i * 4] = 0; b.data[i * 4 + 1] = 0; b.data[i * 4 + 2] = 0 }
  assert.ok(!compareBuffers(PNG.sync.write(a), PNG.sync.write(b)).ok)
  assert.ok(compareBuffers(PNG.sync.write(a), PNG.sync.write(a)).ok)
  assert.ok(!compareBuffers(PNG.sync.write(a), PNG.sync.write(new PNG({ width: 1, height: 1 }))).ok)
  console.log('PASS 像素差异 / 同图 / 尺寸差异检测自检'); process.exit(0)
}
let failures = 0, count = 0
function checkImage(name, png) {
  count++
  fs.writeFileSync(path.join(artifacts, name + '.actual.png'), png)
  const expected = path.join(baseline, name + '.png')
  if (update) { fs.writeFileSync(expected, png); console.log('UPDATE', name); return }
  if (!fs.existsSync(expected)) { failures++; console.error('MISSING', name, '（请先审阅后运行 test:visual:update）'); return }
  const result = compareBuffers(fs.readFileSync(expected), png)
  if (!result.ok) {
    failures++; if (result.diff) fs.writeFileSync(path.join(artifacts, name + '.diff.png'), result.diff)
    console.error('FAIL', name, result.reason)
  } else console.log('PASS', name)
}
const data = JSON.stringify(payload()).replace(/</g, '\\u003c')
const runtime = fs.readFileSync(path.join(dir, 'runtime.js'), 'utf8')
const html = `<!doctype html><meta charset="UTF-8"><style id="style"></style><div id="app"></div><script>window.payload=${data}</script><script>${runtime}</script>`
const server = http.createServer((req, res) => {
  if (req.url === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); return }
  const file = path.resolve(root, '.' + decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return }
  res.setHeader('Content-Type', file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'application/octet-stream'); res.end(fs.readFileSync(file))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  const executablePath = process.env.RCU_CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined)
  browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'] })
  const environment = { browser: browser.version(), platform: process.platform, node: process.versions.node }
  fs.writeFileSync(path.join(artifacts, 'environment.json'), JSON.stringify(environment, null, 2) + '\n')
  if (update) fs.writeFileSync(path.join(baseline, 'environment.json'), JSON.stringify(environment, null, 2) + '\n')
  for (const [width, height] of [[320, 568], [375, 812], [430, 568], [812, 375]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' })
    const jsErrors = []
    page.on('pageerror', e => jsErrors.push(e.message))
    await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1:') || route.request().url().startsWith('data:') ? route.continue() : route.abort())
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    const load = async name => { await page.evaluate(name => loadPreview(name), name); await page.waitForTimeout(650); await page.evaluate(() => document.fonts.ready) }
    const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `横向溢出 ${width}`)
    const shot = async (name, fullPage = false) => {
      await page.evaluate(async () => { await Promise.all([...document.images].map(img => img.decode().catch(() => {}))) })
      checkImage(`${name}-${width}x${height}`, await page.screenshot({ fullPage }))
    }
    await load('ranking'); await noOverflow(); await shot('ranking')
    const checkRankColumns = async () => {
      await noOverflow()
      const columns = await page.locator('.rank-row').evaluateAll(rows => rows.map(row => {
        const name = row.querySelector('.rank-meta').getBoundingClientRect()
        const value = row.querySelector('.rank-value').getBoundingClientRect()
        return { nameWidth: name.width, nameRight: name.right, valueLeft: value.left, valueRight: value.right, rowRight: row.getBoundingClientRect().right }
      }))
      assert.ok(columns.every(c => c.nameWidth > 40 && c.nameRight <= c.valueLeft + 1 && c.valueRight <= c.rowRight + 1), `报纸榜单姓名和分数不应重叠或溢出 ${width}: ${JSON.stringify(columns)}`)
    }
    await checkRankColumns()
    checkImage(`rank-newspaper-${width}x${height}`, await page.locator('.rank-board').screenshot())
    await page.evaluate(() => page.switchMode({ currentTarget: { dataset: { mode: 'rating' } } }))
    await page.waitForTimeout(300); await checkRankColumns()
    checkImage(`rank-newspaper-rating-${width}x${height}`, await page.locator('.rank-board').screenshot())
    await page.evaluate(() => page.switchMode({ currentTarget: { dataset: { mode: 'dp' } } }))
    await page.waitForTimeout(300)
    if (width === 320) {
      await page.evaluate(() => {
        window.normalRankRows = page.data.list
        page.setData({ list: page.data.list.map((item, i) => i ? item : { ...item, name: '很长的选手昵称'.repeat(8), rankText: '128', games: 12345, dp: 12345, rating: 2345.67 }), failedDanIcons: { 六段: true } })
      })
      await checkRankColumns()
      checkImage(`rank-newspaper-long-${width}x${height}`, await page.locator('.rank-board').screenshot())
      await page.evaluate(() => page.setData({ list: normalRankRows, failedDanIcons: {} }))
    }
    // 定位元素截图会滚动页面；后续仍从页首检查领奖台和加载状态。
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.evaluate(() => page.setData({ loading: true, progressActive: true, progressStage: 0, progressSteps: ['读取快照', '整理排行'] }))
    await noOverflow(); await shot('ranking-loading')
    assert.equal(await page.locator('.progress-step--active').count(), 1, '进度必须标出当前步骤')
    await page.evaluate(() => page.setData({ loading: false, progressActive: true, progressStage: 1, progressSteps: ['同步官网', '读取新快照', '整理排行'] }))
    await noOverflow(); await shot('ranking-refreshing')
    assert.ok(await page.locator('.p-card--1').count(), '后台同步时必须保留已展示的榜单')
    await page.evaluate(() => page.setData({ progressActive: false }))
    await page.locator('.p-card--1').click(); await page.waitForTimeout(180)
    const cardBounds = await page.evaluate(() => {
      const r = s => { const a = document.querySelector(s).getBoundingClientRect(); return { top: a.top, bottom: a.bottom, height: a.height } }
      return { logo: r('.pcard-logo'), card: r('.pcard'), close: r('.pcard-close'), detail: r('.pcard-detail-btn'), poster: r('.pcard-poster-btn') }
    })
    assert.ok(cardBounds.logo.bottom < cardBounds.card.bottom && cardBounds.logo.height > 0, '卡片 Logo 被裁切')
    assert.ok(cardBounds.close.top >= 69.5 && cardBounds.detail.bottom <= height - 45.5 && cardBounds.poster.bottom <= height - 45.5, '操作按钮超出安全区')
    assert.ok(await page.locator('.pcard-logo').evaluate(img => img.complete && img.naturalWidth > 0), 'Logo 资源未加载')
    assert.ok(await page.locator('.pcard-rank-img').evaluate(img => img.complete && img.naturalWidth > 0), '段位图标资源未加载')
    await shot('player-card')
    const rankingCardImage = width === 375 ? await page.locator('.pcard').screenshot() : null
    if (width === 320) {
      await page.evaluate(() => {
        window.normalCard = { modal: page.data.modal, card: page.data.card, failedDanIcons: page.data.failedDanIcons }
        page.setData({ modal: { ...page.data.modal, name: '长昵称测试选手'.repeat(6) }, card: { ...page.data.card, slogan: '测试很长签名'.repeat(20), games: 99999, maxTop2: 9999, maxAvoid4: 9999 }, failedDanIcons: { [page.data.modal.dan]: true } })
        page.drawCardDonut(page.data.card.dist); page.drawCardTrend(page.data.card.ranks)
      })
      assert.ok(await page.evaluate(() => document.querySelector('.pcard-logo').getBoundingClientRect().bottom < document.querySelector('.pcard').getBoundingClientRect().bottom), '长文字裁切 Logo')
      assert.ok(await page.evaluate(() => document.querySelector('.pcard-trend').getBoundingClientRect().bottom <= document.querySelector('.pcard-foot').getBoundingClientRect().top), '长文字挤压底部')
      await shot('long-card-icon-fallback')
      await page.evaluate(() => { page.setData(normalCard); page.drawCardDonut(page.data.card.dist); page.drawCardTrend(page.data.card.ranks) })
    }
    const shareCount = await page.evaluate(() => imageShares.length)
    await page.locator('.pcard-poster-btn').click()
    await page.waitForFunction(count => imageShares.length === count + 1, shareCount)
    const exportSize = await page.evaluate(async () => {
      const img = new Image(); img.src = imageShares.at(-1)
      await img.decode(); return [img.naturalWidth, img.naturalHeight]
    })
    assert.deepEqual(exportSize, [1320, 1760], '保存图片必须完整导出固定 3:4 分辨率')
    if (rankingCardImage) {
      // 将导出图缩回同一尺寸，直接核对原弹窗的背景画面及底部 Logo 区域。
      const original = PNG.sync.read(rankingCardImage)
      const dataUrl = await page.evaluate(async size => {
        const img = new Image(); img.src = imageShares.at(-1); await img.decode()
        const canvas = document.createElement('canvas'); canvas.width = size.width; canvas.height = size.height
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/png')
      }, { width: original.width, height: original.height })
      const exported = PNG.sync.read(Buffer.from(dataUrl.split(',')[1], 'base64'))
      for (const [name, x, y, w, h] of [['左侧背景', 60, 720, 100, 40], ['右侧背景', 500, 720, 100, 40], ['底部 Logo', 273, 822, 114, 38]]) {
        const scale = original.width / 660
        let delta = 0, channels = 0
        for (let py = Math.round(y * scale); py < Math.round((y + h) * scale); py++) {
          for (let px = Math.round(x * scale); px < Math.round((x + w) * scale); px++) {
            const offset = (py * original.width + px) * 4
            for (let c = 0; c < 3; c++) { delta += Math.abs(original.data[offset + c] - exported.data[offset + c]); channels++ }
          }
        }
        assert.ok(delta / channels < 12, `${name}与排行卡片不一致，平均色差 ${delta / channels}`)
      }
    }
    assert.equal(await page.locator('.poster-overlay, .poster-sheet, .poster-image').count(), 0, '不能重复打开卡片预览')
    assert.equal(await page.evaluate(() => imagePreviews.length), 0, '不能回退到另一张预览')
    assert.equal(await page.evaluate(() => loadingVisible), false, '生成完成后应关闭加载提示')
    assert.ok(await page.locator('.pcard').isVisible(), '分享后应保留原来的卡片')
    await shot('share-menu-return')
    if (width === 375) {
      const originalCard = await page.evaluate(() => page.data.card)
      for (const [rank, beast] of [[1, 'zhuque'], [3, 'baihu'], [4, 'xuanwu']]) {
        await page.evaluate(rank => {
          const card = page.buildCard(page.data.modal, { rank: [2, rank, 2.5] })
          page.setData({ card }); page.drawCardDonut(card.dist); page.drawCardTrend(card.ranks)
        }, rank)
        const background = page.locator('.pcard-bg')
        assert.deepEqual(await background.evaluate(async img => { await img.decode(); return [img.naturalWidth, img.naturalHeight] }), [1080, 1440])
        await shot('player-card-' + beast)
        const count = await page.evaluate(() => imageShares.length)
        await page.locator('.pcard-poster-btn').click()
        await page.waitForFunction(count => imageShares.length === count + 1, count)
        const image = await page.evaluate(() => imageShares.at(-1))
        assert.equal(await page.locator('player-share').evaluate(el => el._component.data.previewUid), '900001')
        checkImage('poster-export-' + beast, Buffer.from(image.split(',')[1], 'base64'))
      }
      await page.evaluate(card => { page.setData({ card }); page.drawCardDonut(card.dist); page.drawCardTrend(card.ranks) }, originalCard)
    }
    await page.locator('.pcard-detail-btn').click()
    assert.equal(await page.evaluate(() => navigation.at(-1)), '/pages/player-detail/player-detail?uid=900001')
    await load('detail'); await page.evaluate(() => { clearTimeout(page._drawTimer); page.drawChart(false); page.drawDistribution() })
    assert.equal(await page.evaluate(() => profileRequests.length), 1, '卡片预读和进入详情应只发一次档案请求')
    await load('detail')
    assert.equal(await page.evaluate(() => profileRequests.length), 1, '再次进入档案应直接复用缓存')
    assert.equal(await page.evaluate(() => page.data.ready && !page.data.loading), true, '缓存命中应立即展示档案')
    await page.evaluate(() => { clearTimeout(page._drawTimer); page.drawChart(false); page.drawDistribution() })
    await noOverflow()
    const center = await page.locator('.detail-nav-title').boundingBox(); assert.ok(Math.abs(center.x + center.width / 2 - width / 2) < 1, '档案标题没有居中')
    assert.equal((await page.locator('.detail-back').boundingBox()).x, 0, '返回按钮没有靠边')
    assert.ok(await page.locator('.profile-trend-tab').evaluateAll(nodes => nodes.every(n => n.scrollWidth <= n.clientWidth + 1)), '图表 tab 竖排或溢出')
    const detailTrend = await page.evaluate(() => ({
      direction: getComputedStyle(document.querySelector('.profile-trend-head')).flexDirection,
      background: getComputedStyle(document.querySelector('.profile-trend-canvas-wrap')).backgroundColor,
      tabHeight: document.querySelector('.profile-trend-tab').getBoundingClientRect().height,
    }))
    assert.equal(detailTrend.direction, 'row')
    assert.equal(detailTrend.background, 'rgb(252, 251, 249)')
    assert.ok(detailTrend.tabHeight <= 39 * width / 750 + 1, '详情趋势切换标签应保持原版单行紧凑高度')
    assert.equal(await page.locator('player-share [open-type="share"]').innerText(), '分享档案链接 ↗')
    assert.equal(await page.locator('player-share [open-type="share"]').getAttribute('data-uid'), '900001')
    assert.equal(await page.evaluate(() => page.onShareAppMessage().path), '/pages/player-detail/player-detail?uid=900001')
    assert.ok(await page.locator('player-share .share-action').evaluateAll(nodes => nodes.every(n => n.scrollWidth <= n.clientWidth + 1)), '档案页分享入口不应溢出')
    await shot('player-detail', true)
    if (width === 320) {
      await page.evaluate(() => { window.normalArchive = { archive: page.data.archive, avatarFailed: page.data.avatarFailed, danFailed: page.data.danFailed }; page.setData({ archive: { ...page.data.archive, name: '很长的选手昵称'.repeat(8), bio: '签名内容'.repeat(30) }, avatarFailed: true, danFailed: true }); page.drawChart(false); page.drawDistribution() })
      await noOverflow(); await shot('long-archive-icon-fallback', true)
      await page.evaluate(() => { page.setData(normalArchive); page.drawChart(false); page.drawDistribution() })
    }
    const detailShareCount = await page.evaluate(() => imageShares.length)
    await page.locator('player-share .share-action--primary').click()
    await page.waitForFunction(count => imageShares.length === count + 1, detailShareCount)
    assert.equal(await page.locator('player-share').evaluate(el => el._component.data.previewUid), '900001')
    assert.ok(await page.evaluate(() => imageShares.at(-1).startsWith('data:image/png')), '详情页卡片未生成')
    assert.equal(await page.locator('.poster-overlay, .poster-image').count(), 0, '详情页不应出现重复卡片预览')
    assert.equal(await page.locator('.detail-nav-title').innerText(), '选手档案')
    await page.locator('[data-tab="rating"]').click(); await page.waitForTimeout(600)
    assert.equal(await page.evaluate(() => page.data.chartTab), 'rating')
    await noOverflow()
    await page.locator('[data-tab="pt"]').click(); await page.waitForTimeout(600)
    assert.equal(await page.evaluate(() => page.data.chartTab), 'pt')
    assert.equal(await page.locator('[data-range], .archive-head, .refresh-btn').count(), 0, '选手档案不再显示范围选择、PLAYER 行或顶部刷新入口')
    assert.equal(await page.evaluate(() => page.data.chartCount), await page.evaluate(() => page._history.length), '趋势须展示全部选手历史')
    await page.evaluate(() => { failCloud = true; return page.retry() })
    assert.equal(await page.locator('.error-banner').count(), 1)
    if (width === 320) {
      await page.evaluate(async () => {
        page.setData({ refreshing: true, error: '', progressStage: 1 }); window.scrollTo(0, 0)
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      })
      await noOverflow(); await shot('detail-refreshing')
      assert.ok(await page.locator('.chart-card').count(), '刷新时档案内容不应隐藏')
      await page.evaluate(() => page.setData({ refreshing: false, error: '测试：网络不可用' }))
    }
    await page.evaluate(() => page.setData({ ready: false, loading: false, error: '测试：网络不可用' }))
    await shot('load-error')
    await page.evaluate(() => page.setData({ loading: true }))
    await noOverflow(); await shot('loading')
    await page.evaluate(() => { failCloud = false; emptyCloud = true; return page.retry() })
    if (width === 320) await shot('empty-history', true)
    await page.evaluate(() => { emptyCloud = false })
    if (width !== 812) {
      await load('profile'); await noOverflow()
      const personalTrend = await page.evaluate(() => {
        const style = selector => getComputedStyle(document.querySelector(selector))
        return {
          direction: style('.profile-trend-head').flexDirection,
          tabMinHeight: style('.profile-trend-tab').minHeight,
          background: style('.profile-trend-canvas-wrap').backgroundColor,
          height: document.querySelector('.profile-trend-tab').getBoundingClientRect().height,
        }
      })
      assert.equal(personalTrend.direction, 'row', '个人档案走势应保留 Git 保存版横排标题')
      assert.ok(['auto', '0px'].includes(personalTrend.tabMinHeight), '个人档案原版标签不应被共享触控高度撑大')
      assert.equal(personalTrend.background, 'rgb(252, 251, 249)', '个人档案原版浅色绘图区')
      assert.ok(personalTrend.height < 44, '原版紧凑标签不应变成大切换卡片')
      await shot('personal-profile', true)
      if (width === 320) {
        await page.evaluate(() => page.setData({ progressActive: true, progressStage: 1 }))
        await noOverflow(); await shot('personal-profile-refreshing')
        await page.evaluate(() => page.setData({ ready: false, loggedIn: false, progressStage: 0 }))
        await noOverflow(); await shot('personal-profile-loading')
      }
    }
    assert.deepEqual(await page.evaluate(() => errors), []); assert.deepEqual(jsErrors, [])
    await page.close()
  }
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  const url = await page.evaluate(() => drawPosterPreview())
  checkImage('poster-export-1320x1760', Buffer.from(url.split(',')[1], 'base64'))
  await page.close()
  console.log(`\n${count} 张截图，${failures} 处不匹配；布局 / 导航 / 交互断言通过。`)
  if (failures) process.exitCode = 1
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)) }
