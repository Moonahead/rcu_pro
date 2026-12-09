// 只生成所选官网 UID 的档案链接，不读登录态、不用默认选手兜底。
function validUid(value) { return /^\d{1,12}$/.test(String(value == null ? '' : value)) }
function playerShare(player, image) {
  if (!player || !validUid(player.uid)) {
    return { title: 'RCU Pro · 雀庄榜单', path: '/pages/ranking/ranking', imageUrl: '/images/logo.png' }
  }
  const uid = String(player.uid)
  return {
    title: `${player.name || '选手'} · RCU Pro 选手档案`,
    path: '/pages/player-detail/player-detail?uid=' + encodeURIComponent(uid),
    // 微信会话卡片会裁切 3:4 海报，因此链接缩略图使用 Logo，而非不完整的海报。
    imageUrl: image && image.uid === uid && image.shareImage ? image.shareImage : '/images/logo.png',
  }
}
module.exports = { validUid, playerShare }
