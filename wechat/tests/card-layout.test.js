const assert = require('node:assert/strict')
const { test } = require('node:test')
const { cardLayout } = require('../miniprogram/utils/cardLayout')

function assertFits(info, capsule) {
  const layout = cardLayout(info, capsule)
  assert.ok(layout.cardScale > 0 && layout.cardScale <= 1)
  assert.ok(layout.cardDialogWidth <= info.windowWidth - 24)
  assert.ok(layout.cardDialogHeight + layout.cardSafeTop + layout.cardSafeBottom <= info.windowHeight + 0.0001)
  // 关闭区、3:4 卡片、详情入口一起缩放，最后一个按钮完整计入高度。
  const unit = info.windowWidth / 750 * layout.cardScale
  assert.ok(Math.abs(layout.cardDialogWidth - 660 * unit) < 0.0001)
  assert.ok(Math.abs(layout.cardDialogHeight - (86 + 880 + 18 + 80) * unit) < 0.0001)
  return layout
}

test('普通竖屏保持原始卡片大小，不无故放大或压扁', () => {
  const layout = assertFits({ windowWidth: 375, windowHeight: 812, statusBarHeight: 24 }, { bottom: 62 })
  assert.equal(layout.cardScale, 1)
  assert.equal(layout.cardDialogWidth, 330)
  assert.equal(layout.cardDialogHeight, 532)
})

test('预留胶囊/状态栏和底部安全区', () => {
  const layout = assertFits({ windowWidth: 390, windowHeight: 844, screenHeight: 844, statusBarHeight: 47, safeArea: { bottom: 810 } }, { top: 51, height: 32 })
  assert.equal(layout.cardSafeTop, 91)
  assert.equal(layout.cardSafeBottom, 46)
  assert.equal(cardLayout({ statusBarHeight: 50 }, { bottom: 40 }).cardSafeTop, 62)
})

for (const [width, height] of [[320, 568], [375, 568], [430, 568], [667, 375], [812, 375]]) {
  test(`${width}×${height} 短屏/横屏整个弹窗在安全范围内`, () => {
    const layout = assertFits({ windowWidth: width, windowHeight: height, screenHeight: height, safeArea: { bottom: height - 34 } }, { bottom: 62 })
    assert.ok(layout.cardScale < 1)
  })
}

test('缺少窗口信息和无效安全区时使用可用默认值', () => {
  const fallback = cardLayout()
  assert.equal(fallback.cardScale, 1)
  assert.equal(fallback.cardSafeBottom, 12)
  assert.equal(cardLayout({ safeArea: { bottom: null } }).cardSafeBottom, 12)
  assert.equal(cardLayout({ windowWidth: -1, windowHeight: NaN }).cardDialogWidth, 330)
  assert.equal(cardLayout({}, {}, 24).cardSafeTop, 36)
})
