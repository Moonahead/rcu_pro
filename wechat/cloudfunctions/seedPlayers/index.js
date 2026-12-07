// 云函数：批量创建虚拟测试账号（幂等，重复运行会先清掉旧虚拟账号再重建）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

// 虚拟账号标记：openid 前缀 + tag 字段，便于识别与清理
const MOCK_OPENID_PREFIX = 'mock_'
const now = Date.now()

// 8 个虚拟账号：昵称、段位、段位点、Rating、半庄数各不相同，方便测试各种结算分支
const MOCK_PLAYERS = [
  { name: '斗牌Jerry',   dan: '三段', danPoint: 386.6, danPointMax: 440,  rating: 1530.3, matches: 122, topRate: 0.221, top2Rate: 0.516, lastRate: 0.213, avgRank: 2.48, totalPt: 386.6, bio: '根本赢不了，我听不懂' },
  { name: '朱雀在野',   dan: '初段', danPoint: 120,    danPointMax: 200,  rating: 1465.2, matches: 45,  topRate: 0.178, top2Rate: 0.422, lastRate: 0.289, avgRank: 2.61, totalPt: 120,    bio: '东南西北中发白' },
  { name: '染谷真人',   dan: '五段', danPoint: 620,    danPointMax: 760,  rating: 1611.8, matches: 233, topRate: 0.244, top2Rate: 0.548, lastRate: 0.198, avgRank: 2.42, totalPt: 620,    bio: '沉默是金' },
  { name: '小林正宏',   dan: '新人', danPoint: 0,      danPointMax: 120,  rating: 1500,   matches: 0,   topRate: 0,     top2Rate: 0,     lastRate: 0,     avgRank: 0,    totalPt: 0,      bio: '新手请多关照' },
  { name: '宫永咲',     dan: '二段', danPoint: 210.4,  danPointMax: 320,  rating: 1489.6, matches: 67,  topRate: 0.194, top2Rate: 0.463, lastRate: 0.254, avgRank: 2.55, totalPt: 210.4,  bio: '立直一发' },
  { name: '原村和',     dan: '四段', danPoint: 455,    danPointMax: 600,  rating: 1572.4, matches: 98,  topRate: 0.214, top2Rate: 0.52,  lastRate: 0.204, avgRank: 2.49, totalPt: 455,    bio: '数据不会说谎' },
  { name: '天江衣',     dan: '六段', danPoint: 830,    danPointMax: 960,  rating: 1688.5, matches: 310, topRate: 0.262, top2Rate: 0.586, lastRate: 0.178, avgRank: 2.35, totalPt: 830,    bio: '猩红的枪弹' },
  { name: '福姬酱',     dan: '新人', danPoint: 0,      danPointMax: 120,  rating: 1512.7, matches: 3,   topRate: 0.333, top2Rate: 0.333, lastRate: 0.333, avgRank: 2.67, totalPt: 12.5,   bio: '今天也是元气满满' },
]

function hash(s) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

exports.main = async () => {
  const players = db.collection('players')

  // 1. 清理旧虚拟账号（幂等）
  let removed = 0
  try {
    const del = await players.where({ isMock: true }).remove()
    removed = del.stats ? del.stats.removed : 0
  } catch (e) { /* 首次运行无数据，忽略 */ }

  // 2. 批量写入虚拟账号
  const added = []
  for (const p of MOCK_PLAYERS) {
    const openid = MOCK_OPENID_PREFIX + hash(p.name) // 伪 openid，不会被真实登录覆盖
    const res = await players.add({
      data: {
        openid,
        isMock: true, // 虚拟账号标记
        name: p.name,
        avatar: '',
        bio: p.bio,
        uid: String(10000 + (hash(openid) % 90000)),
        dan: p.dan,
        danPoint: p.danPoint,
        danPointMax: p.danPointMax,
        rating: p.rating,
        matches: p.matches,
        topRate: p.topRate,
        top2Rate: p.top2Rate,
        lastRate: p.lastRate,
        avgRank: p.avgRank,
        totalPt: p.totalPt,
        hasFirstRank: p.matches > 0,
        createdAt: now,
        updatedAt: now,
      },
    })
    added.push({ id: res._id, name: p.name, dan: p.dan })
  }

  return { ok: true, removed, count: added.length, players: added }
}
