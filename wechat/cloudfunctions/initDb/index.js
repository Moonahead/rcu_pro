// 云函数：初始化数据库集合（幂等，已存在则跳过）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const COLLECTIONS = ['players', 'matches', 'events', 'league_meta', 'league_ranking']

exports.main = async () => {
  const created = []
  const existed = []
  for (const name of COLLECTIONS) {
    try {
      await db.createCollection(name)
      created.push(name)
    } catch (e) {
      existed.push(name)
    }
  }
  return { ok: true, created, existed }
}
