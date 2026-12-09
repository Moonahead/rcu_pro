// 原始 3:4 卡片 + 上方关闭按钮 + 下方详情入口作为一个整体适配。
// 各区块仍用原设计 rpx，统一缩放，避免只压缩容器而把 Logo 裁掉。
const CARD_WIDTH = 660
const DIALOG_HEIGHT = 1064 // 86（关闭区）+ 880（卡片）+ 18（间隔）+ 80（详情按钮）

function positive(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function cardLayout(info = {}, capsule = {}, statusBarHeight = 0) {
  const width = positive(info.windowWidth, 375)
  const height = positive(info.windowHeight, 667)
  const status = Math.max(0, Number(info.statusBarHeight) || Number(statusBarHeight) || 0)
  const capsuleBottom = Number(capsule.bottom) || (Number(capsule.top) || 0) + (Number(capsule.height) || 0)
  const top = Math.max(status + 12, capsuleBottom + 8)
  const screenHeight = positive(info.screenHeight, height)
  const safeBottom = info.safeArea && Number(info.safeArea.bottom)
  const bottom = 12 + (Number.isFinite(safeBottom) && safeBottom > 0 ? Math.max(0, screenHeight - safeBottom) : 0)
  const rpx = width / 750
  const baseWidth = CARD_WIDTH * rpx
  const baseHeight = DIALOG_HEIGHT * rpx
  const scale = Math.min(1, Math.max(1, width - 24) / baseWidth, Math.max(1, height - top - bottom) / baseHeight)
  // 向下取整防止四舍五入导致末尾多出一个像素。
  const fittedScale = Math.floor(scale * 1000000) / 1000000
  return {
    cardScale: fittedScale,
    cardDialogWidth: baseWidth * fittedScale,
    cardDialogHeight: baseHeight * fittedScale,
    cardSafeTop: top,
    cardSafeBottom: bottom,
  }
}

module.exports = { cardLayout }
