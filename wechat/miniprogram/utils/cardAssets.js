// 排行榜个人卡片素材入口
// 背景同步自官网，来源及校验值见 images/card/backgrounds.source.json
// 按最近一场有效整数顺位选择四圣兽（1 朱雀 / 2 青龙 / 3 白虎 / 4 玄武）
// 并列顺位向前查找；没有有效顺位时默认朱雀。
// 素材文件缺失时会自然回退到卡片自身的 CSS 渐变
const BACKGROUNDS = {
  1: '/images/card/background-main.jpg',
  2: '/images/card/background-qinglong.jpg',
  3: '/images/card/background-baihu.jpg',
  4: '/images/card/background-xuanwu.jpg',
}

// 当前卡片统一使用 0 号古铜蚀刻头像框（方形雕花版，对应网页卡片的方形头像窗）
const AVATAR_FRAME = '/images/card/frames/frame-square-default.png'

module.exports = { BACKGROUNDS, AVATAR_FRAME }
