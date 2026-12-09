const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')
const vm = require('node:vm')
const root = resolve(__dirname, '../miniprogram')
const read = (path) => readFileSync(resolve(root, path), 'utf8')

test('两页实际引用同一档案模板和样式，而不是维护两份复制的卡片', () => {
  for (const page of ['profile', 'player-detail']) {
    const wxml = read(`pages/${page}/${page}.wxml`)
    const wxss = read(`pages/${page}/${page}.wxss`)
    assert.match(wxml, /<import src="\.\.\/\.\.\/templates\/player-archive\.wxml"/)
    assert.match(wxml, /<template is="archiveIdentity"/)
    assert.match(wxml, /<template is="archiveMetrics"/)
    assert.doesNotMatch(wxml, /class="pcard-top"|class="stats-grid"/)
    assert.match(wxss, /@import "\.\.\/\.\.\/styles\/player-archive\.wxss";/)
  }
  const template = read('templates/player-archive.wxml')
  assert.match(template, /archive\.matchCount/)
  assert.match(template, /archive\.progressNote/)
  assert.match(template, /wx:if="{{showOnline}}"/)
  assert.match(template, /binderror="onAvatarError"/)
  assert.match(template, /binderror="onDanError"/)
  assert.doesNotMatch(template, /wx\.|getApp|loggedIn|mockProfile/)
})

test('公开详情保留本人不可见入口、错误/空态和并列顺位', () => {
  const wxml = read('pages/player-detail/player-detail.wxml')
  assert.match(wxml, /showOnline: false/)
  assert.match(wxml, /notFound/)
  assert.doesNotMatch(wxml, /data-range=/)
  assert.match(wxml, /detailDistribution/)
  assert.match(wxml, /match-rank--tied/)
  assert.match(wxml, /item\.rating/)
  assert.doesNotMatch(wxml, /bindtap="goLogin"|bindtap="goRecord"|录分结算后自动生成/)
})

test('个人档案仍按自己的模型显示，登录态和图片回退不依赖公开详情', () => {
  const path = resolve(root, 'pages/profile/profile.js')
  let definition
  vm.runInNewContext(readFileSync(path, 'utf8'), {
    require: createRequire(path), Page: (p) => { definition = p },
    wx: {}, setTimeout: () => 1, console,
  })
  const page = {
    ...definition, data: JSON.parse(JSON.stringify(definition.data)),
    setData(patch) { Object.assign(this.data, patch) },
  }
  assert.equal(page.data.loggedIn, false)
  page.applyPlayer({ name: '自己的档案', uid: '22226', dan: '二段', matches: 10, rating: 1600 })
  assert.equal(page.data.loggedIn, true)
  assert.equal(page.data.player.name, '自己的档案')
  assert.equal(page.data.stats.length, 6)
  page.onAvatarError()
  page.onDanError()
  assert.equal(page.data.avatarFailed, true)
  assert.equal(page.data.danFailed, true)
  // 重新加载或切换自己的档案后，允许新的图片正常加载。
  page.applyPlayer({ name: '新的档案' })
  assert.equal(page.data.avatarFailed, false)
  assert.equal(page.data.danFailed, false)
  assert.equal(page.data.player.name, '新的档案')
})

test('共享走势卡片的标题和选项分行，标签不在字内换行', () => {
  const css = read('styles/player-archive.wxss')
  const rule = (selector) => {
    const block = css.slice(css.indexOf(`${selector} {`)).match(/^[^{]+\{([^}]+)\}/)
    assert.ok(block, `缺少 ${selector} 布局规则`)
    return block[1]
  }
  assert.match(rule('.chart-head'), /flex-direction:\s*column/)
  assert.match(rule('.chart-head'), /align-items:\s*stretch/)
  assert.match(rule('.chart-title-line'), /flex-wrap:\s*wrap/)
  assert.match(rule('.chart-title'), /white-space:\s*nowrap/)
  assert.match(rule('.chart-pt-chip'), /white-space:\s*nowrap/)
  assert.match(rule('.chart-tabs'), /width:\s*100%/)
  assert.match(rule('.chart-tabs'), /box-sizing:\s*border-box/)
  assert.match(rule('.chart-tab'), /flex:\s*1 1 0/)
  assert.match(rule('.chart-tab'), /white-space:\s*nowrap/)
  assert.match(rule('.chart-xaxis'), /flex-wrap:\s*wrap/)
  assert.match(rule('.chart-xaxis > text'), /white-space:\s*nowrap/)
})

test('详情移除顶部 PLAYER 和刷新入口以及范围筛选，保留错误重试与下拉刷新', () => {
  const wxml = read('pages/player-detail/player-detail.wxml')
  const css = read('pages/player-detail/player-detail.wxss')
  const js = read('pages/player-detail/player-detail.js')
  assert.doesNotMatch(wxml, /PLAYER \/|刷新数据|archive-head|refresh-btn|data-range|switchRange|近20局|chart-range-row/)
  assert.doesNotMatch(css, /archive-head|eyebrow|refresh-btn|range-tabs?|chart-range-row/)
  assert.doesNotMatch(js, /switchRange|rangeTab/)
  assert.match(wxml, /class="error-banner"/)
  assert.match(wxml, /bindtap="retry"/)
  assert.match(js, /onPullDownRefresh/)
  assert.equal(JSON.parse(read('pages/player-detail/player-detail.json')).enablePullDownRefresh, true)
})

test('详情标题对称预留胶囊安全区，返回按钮容器从屏幕左边缘开始', () => {
  const wxml = read('pages/player-detail/player-detail.wxml')
  const css = read('pages/player-detail/player-detail.wxss')
  assert.match(wxml, /class="detail-nav-title" style="left: {{capsuleSpace}}px; right: {{capsuleSpace}}px;/)
  assert.match(css, /\.detail-nav-inner\s*\{[^}]*position:\s*relative/)
  assert.match(css, /\.detail-nav-leading\s*\{[^}]*left:\s*0/)
  assert.match(css, /\.detail-nav-title\s*\{[^}]*justify-content:\s*center/)
  assert.match(css, /\.detail-page \.detail-back\s*\{[^}]*width:\s*44px/)
  assert.doesNotMatch(wxml, /padding-right: {{capsuleSpace}}px/)
  assert.match(wxml, /profile-trend-card card trend-panel/)
  assert.doesNotMatch(css, /background:\s*#121921[^}]*border-color:\s*#26313d/)
})

test('个人档案趋势图恢复保存版紧凑横排，并与共享趋势图样式隔离', () => {
  const wxml = read('pages/profile/profile.wxml')
  const trend = wxml.split('<!-- PT 走势 -->')[1].split('<!-- 顺位分布 -->')[0]
  const css = read('styles/profile-trend.wxss')
  const rule = selector => {
    const match = css.match(new RegExp(`\\.${selector} \\{([^}]+)\\}`))
    assert.ok(match, `缺少 ${selector}`)
    return match[1]
  }
  // 不再命中共享图表的纵向布局、等宽标签或 44px 最小高度。
  assert.doesNotMatch(trend, /\bclass="chart-|[' ]chart-/)
  assert.match(trend, /id="ptChart"/)
  assert.equal((trend.match(/bindtap="switchChart"/g) || []).length, 3)
  assert.match(rule('profile-trend-head'), /align-items:\s*center/)
  assert.match(rule('profile-trend-head'), /justify-content:\s*space-between/)
  assert.doesNotMatch(rule('profile-trend-head'), /flex-direction|gap:/)
  assert.match(rule('profile-trend-tab'), /padding:\s*6rpx 12rpx/)
  assert.doesNotMatch(rule('profile-trend-tab'), /min-height|flex:|width:/)
  assert.doesNotMatch(rule('profile-trend-tabs'), /width:|flex:/)
  assert.match(rule('profile-trend-canvas-wrap'), /background:\s*#fcfbf9/)
  assert.match(rule('profile-trend-canvas'), /height:\s*352rpx/)
  assert.doesNotMatch(rule('profile-trend-xaxis'), /flex-wrap|gap:/)
  const shared = read('styles/player-archive.wxss') + read('styles/interactions.wxss')
  assert.doesNotMatch(shared, /profile-trend-/)
  assert.match(wxml, /<loading-progress/)
})


test('排行榜详情与个人档案使用同一份原版趋势卡片样式，不再使用黑底和彩色标签覆盖', () => {
  for (const page of ['profile', 'player-detail']) {
    const css = read(`pages/${page}/${page}.wxss`)
    const wxml = read(`pages/${page}/${page}.wxml`)
    assert.match(css, /@import "\.\.\/\.\.\/styles\/profile-trend\.wxss";/)
    for (const name of ['card', 'head', 'head-left', 'title-line', 'title', 'pt-chip', 'sub', 'tabs', 'tab', 'canvas-wrap', 'canvas', 'xaxis']) {
      assert.ok(wxml.includes(`profile-trend-${name}`), `${page} 未复用 ${name}`)
    }
    assert.equal((wxml.match(/<view[^>]+data-tab=/g) || []).length, 3)
    assert.doesNotMatch(css, /\.profile-trend-(head|tab|canvas-wrap)\s*\{|trend-panel--/)
  }
  const detail = read('pages/player-detail/player-detail.wxml')
  assert.match(detail, /id="detailTrend"/)
  assert.doesNotMatch(detail, /data-range=/)
  assert.doesNotMatch(detail, /trend-panel--|class="chart-tabs"/)
  const ownDrawing = read('pages/profile/profile.js')
  const detailDrawing = read('pages/player-detail/player-detail.js')
  for (const color of ['#16a34a', '#b45309', '#3e7e8e', '#e5e7eb', '#9ca3af', 'rgba(22,163,74,0.20)', 'rgba(180,83,9,0.20)', 'rgba(62,126,142,0.18)']) {
    assert.ok(ownDrawing.includes(color), `个人档案缺少原版色值 ${color}`)
    assert.ok(detailDrawing.includes(color), `排行榜详情未沿用原版色值 ${color}`)
  }

})
