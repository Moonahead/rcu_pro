const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createProfileStore, getProfileStore, STORAGE_KEY, TTL, MAX_AGE, LIMIT } = require('../miniprogram/utils/siteProfileCache')
const response = (uid = '13179', version = 'v1') => ({ ok: true, profile: { uid, name: '选手' + uid, dp: 0, history: [] }, generated_at: version, fetchedAt: Date.now() })
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function setup(call = async ({ data }) => ({ result: response(data.uid) }), storage = new Map()) {
  let time = Date.now()
  const calls = []
  const api = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, JSON.parse(JSON.stringify(value))),
    cloud: { callFunction: options => { calls.push(options); return call(options) } },
  }
  return { api, calls, storage, store: createProfileStore(api, () => time), advance: delta => { time += delta } }
}

test('再次读取5分钟内的完整档案不再发请求，应用重启可恢复缓存', async () => {
  const { api, store, calls, storage } = setup()
  assert.equal(getProfileStore(api), getProfileStore(api))
  await store.fetch('13179'); await store.fetch('13179')
  assert.equal(calls.length, 1)
  assert.equal(store.read('13179').fresh, true)
  assert.equal(store.read('22226'), null)
  const restarted = createProfileStore(api)
  await restarted.fetch('13179')
  assert.equal(calls.length, 1)
  assert.equal(storage.get(STORAGE_KEY).length, 1)
})

test('卡片预读与详情共用同一请求，数据按UID隔离', async () => {
  const pending = deferred()
  const { store, calls } = setup(({ data }) => data.uid === '13179' ? pending.promise : Promise.resolve({ result: response(data.uid) }))
  const prefetch = store.fetch('13179'), entering = store.fetch('13179')
  assert.equal(prefetch, entering); assert.equal(calls.length, 1)
  await store.fetch('22226')
  assert.equal(store.read('22226').result.profile.uid, '22226')
  assert.equal(store.read('13179'), null)
  pending.resolve({ result: response() }); await entering
  assert.equal(store.read('13179').result.profile.uid, '13179')
  assert.equal(calls.length, 2)
})

test('过期或榜单版本变化时保留可展示的旧档案，并读取新数据', async () => {
  const { store, calls, advance } = setup()
  await store.fetch('13179')
  advance(TTL)
  assert.equal(store.read('13179').fresh, false)
  await store.fetch('13179'); assert.equal(calls.length, 2)
  store.setVersion('v2')
  assert.equal(store.read('13179').fresh, false)
  await store.fetch('13179'); assert.equal(calls.length, 3)
  advance(MAX_AGE)
  assert.equal(store.read('13179'), null)
})

test('手动刷新绕过有效缓存，也不会被进行中的普通预读吞掉', async () => {
  const pending = deferred()
  let count = 0
  const { store, calls } = setup(() => ++count === 1 ? pending.promise : Promise.resolve({ result: response() }))
  const prefetch = store.fetch('13179')
  const refresh = store.fetch('13179', true), refreshAgain = store.fetch('13179', true)
  assert.equal(calls.length, 1)
  pending.resolve({ result: response() })
  await Promise.all([prefetch, refresh, refreshAgain])
  assert.deepEqual(calls.map(call => call.data.refresh), [false, true])
  await store.fetch('13179', true)
  assert.equal(calls.length, 3)
})

test('请求失败可重试，拒绝身份错位和不完整档案，不缓存错误结果', async () => {
  for (const result of [{ ok: false, msg: 'offline' }, response('22226'), { ok: true, profile: { uid: '13179' } }]) {
    let fail = true
    const { store, calls } = setup(async () => ({ result: fail ? result : response() }))
    await assert.rejects(store.fetch('13179'))
    assert.equal(store.read('13179'), null)
    fail = false; await store.fetch('13179')
    assert.equal(calls.length, 2)
  }
  const { store, calls } = setup()
  await assert.rejects(store.fetch('../1'))
  assert.equal(calls.length, 0)
})

test('断网保留旧档案，但官网确认已不存在时清除缓存', async () => {
  let mode = 'ok'
  const { store, advance } = setup(async () => {
    if (mode === 'offline') throw new Error('offline')
    return { result: mode === 'gone' ? { ok: false, code: 'NOT_FOUND' } : response() }
  })
  await store.fetch('13179'); advance(TTL)
  mode = 'offline'; await assert.rejects(store.fetch('13179'))
  assert.ok(store.read('13179'))
  mode = 'gone'; await assert.rejects(store.fetch('13179'))
  assert.equal(store.read('13179'), null)
})

test('损坏、过期、未来时间与非完整档案不恢复，存储失败不影响展示', async () => {
  const now = Date.now()
  const entries = [
    { savedAt: now - MAX_AGE, result: response('1') },
    { savedAt: now + 60000, result: response('2') },
    { savedAt: now, result: { ok: true, profile: { uid: '3' } } },
    { savedAt: now, result: response('../4') },
    { savedAt: now, result: response('5') },
  ]
  const { store } = setup(undefined, new Map([[STORAGE_KEY, entries]]))
  for (const uid of ['1', '2', '3', '../4']) assert.equal(store.read(uid), null)
  assert.equal(store.read('5').fresh, true)
  const failedStorage = setup()
  failedStorage.api.getStorageSync = () => { throw new Error('storage unavailable') }
  failedStorage.api.setStorageSync = () => { throw new Error('quota') }
  await failedStorage.store.fetch('13179')
  assert.equal(failedStorage.store.read('13179').fresh, true)
})

test('缓存限制数量和存储体积，优先保留最近查看的选手', async () => {
  const { store, storage } = setup()
  for (let uid = 1; uid <= LIMIT; uid++) await store.fetch(String(uid))
  store.read('1')
  await store.fetch(String(LIMIT + 1))
  assert.equal(store.read('2'), null); assert.ok(store.read('1'))
  assert.equal(storage.get(STORAGE_KEY).length, LIMIT)
  const large = setup(async ({ data }) => ({ result: { ...response(data.uid), profile: { uid: data.uid, history: [], slogan: '大'.repeat(300000) } } }))
  await large.store.fetch('1'); await large.store.fetch('2')
  assert.ok(JSON.stringify(large.storage.get(STORAGE_KEY)).length * 2 <= 1024 * 1024)
  assert.equal(large.store.read('2').fresh, true)
})
