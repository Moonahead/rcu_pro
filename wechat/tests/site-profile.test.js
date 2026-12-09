const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const vm = require('node:vm')
const file = resolve(__dirname, '../cloudfunctions/siteProfile/index.js')

function service(options = {}) {
  const calls = []
  const docs = new Map(Object.entries(options.docs || {}))
  const players = options.players || [{ uid: 13179, name: '虫子', avatar: '13179.jpg', history: [{ rank: 2.5 }] }]
  const meta = { generated_at: '2026-12-03 16:15' }
  const cloud = {
    init() {}, DYNAMIC_CURRENT_ENV: 'test',
    database: () => ({ collection: (collection) => ({ doc: (id) => ({
      get: async () => {
        if (options.readError) throw new Error('db denied')
        return { data: docs.get(collection + '/' + id) || null }
      },
      set: async ({ data }) => {
        if (options.writeError) throw new Error('write denied')
        docs.set(collection + '/' + id, data)
      },
    }) }) }),
  }
  const https = {
    get(url, config, callback) {
      calls.push(url)
      const req = new EventEmitter()
      req.destroy = (error) => { req.emit('error', error); req.emit('close') }
      queueMicrotask(() => {
        const res = new EventEmitter()
        res.statusCode = options.status || 200
        res.resume = () => {}
        res.setEncoding = () => {}
        callback(res)
        res.emit('data', options.badJSON ? 'invalid' : JSON.stringify(url.includes('meta.json') ? meta : players))
        res.emit('end')
        req.emit('close')
      })
      return req
    },
  }
  const exports = {}
  vm.runInNewContext(readFileSync(file, 'utf8'), {
    require: (name) => name === 'https' ? https : cloud,
    exports, console: { error() {}, warn() {} }, Buffer, setTimeout, clearTimeout,
  }, { filename: file })
  return { run: exports.main, calls, docs }
}

test('服务只返回请求的选手全量历史并缓存，不返回整榜', async () => {
  const s = service()
  const r = await s.run({ uid: '13179' })
  assert.equal(r.ok, true)
  assert.equal(r.profile.uid, 13179)
  assert.equal(r.profile.history[0].rank, 2.5)
  assert.equal(r.profile.avatarUrl, 'https://rcu-league.com/rcu-pro/images/players/13179.jpg')
  assert.equal(r.players, undefined)
  assert.equal(s.calls.length, 2)
  assert.ok(s.docs.has('league_ranking/profile_13179'))
  await s.run({ uid: 13179 })
  assert.equal(s.calls.length, 2)
  await s.run({ uid: 13179, refresh: true })
  assert.equal(s.calls.length, 4)
})

test('非法 UID 不读取官网；找不到 UID 不回退演示选手', async () => {
  const s = service()
  assert.equal((await s.run({ uid: '../22226' })).code, 'INVALID_UID')
  assert.equal(s.calls.length, 0)
  const r = await s.run({ uid: '22226' })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'NOT_FOUND')
  assert.equal(r.profile, undefined)
})

test('过期、身份不匹配、与榜单不同版以及旧演示缓存均不使用', async () => {
  for (const override of [
    { fetchedAt: Date.now() - 10 * 60 * 1000 },
    { profile: { uid: '22226', history: [] } },
    { generated_at: 'old-version' },
    { fetchedAt: undefined },
  ]) {
    const s = service({ docs: {
      'league_ranking/current': { generated_at: '2026-12-03 16:15' },
      'league_ranking/profile_13179': {
        profile: { uid: '13179', name: '缓存不应被使用', history: [] },
        fetchedAt: Date.now(), generated_at: '2026-12-03 16:15', ...override,
      },
    } })
    const r = await s.run({ uid: '13179' })
    assert.equal(r.profile.name, '虫子')
    assert.equal(s.calls.length, 2)
  }
})

test('缓存读写失败仍可展示官网数据；HTTP/JSON/历史结构异常不伪造档案', async () => {
  for (const options of [{ readError: true }, { writeError: true }]) {
    assert.equal((await service(options).run({ uid: '13179' })).ok, true)
  }
  for (const options of [{ status: 503 }, { badJSON: true }, { players: [{ uid: 13179 }] }]) {
    const r = await service(options).run({ uid: '13179' })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'SOURCE_UNAVAILABLE')
    assert.equal(r.profile, undefined)
  }
})

test('并发访问共用一次源站读取，按各自 UID 匹配返回', async () => {
  const s = service({ players: [{ uid: 13179, history: [] }, { uid: 22226, history: [] }] })
  const [a, b] = await Promise.all([s.run({ uid: 13179 }), s.run({ uid: 22226 })])
  assert.equal(a.profile.uid, 13179)
  assert.equal(b.profile.uid, 22226)
  assert.equal(s.calls.length, 2)
})
