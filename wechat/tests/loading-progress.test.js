const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')
const vm = require('node:vm')
const pagePath = resolve(__dirname, '../miniprogram/pages/profile/profile.js')
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function createProfile({ player = { uid: '123', name: '本人的档案', matches: 12 }, login, simulate = false, call = async () => ({ result: { ok: true } }), mockGet } = {}) {
  let definition
  const patches = [], requests = []
  const app = { globalData: { player }, getSimulateMode: () => simulate, _loginPromise: login }
  vm.runInNewContext(readFileSync(pagePath, 'utf8'), {
    Page: p => { definition = p }, require: createRequire(pagePath), getApp: () => app,
    wx: { cloud: { callFunction: o => { requests.push(o); return call(o) }, database: () => ({ collection: () => ({ doc: () => ({ get: mockGet }) }) }) } },
    setTimeout: () => 1, clearTimeout() {}, console,
  })
  const page = { ...definition, data: JSON.parse(JSON.stringify(definition.data)),
    setData(patch) { patches.push(patch); Object.assign(this.data, patch) } }
  return { page, patches, requests, app }
}

test('个人档案等待静默登录时有进度，登录后读取本人的战绩并结束', async () => {
  const login = deferred(), stats = deferred()
  const { page, app, requests, patches } = createProfile({ player: null, login: login.promise, call: () => stats.promise })
  const task = page.onShow()
  assert.equal(page.data.progressActive, true)
  assert.equal(page.data.ready, false)
  assert.equal(page.data.progressStage, 0)
  app.globalData.player = { uid: '123', name: '本人的档案' }
  login.resolve()
  await new Promise(setImmediate)
  assert.equal(page.data.progressStage, 1)
  assert.equal(page.data.player.name, '本人的档案')
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [{ name: 'profileStats' }])
  stats.resolve({ result: { ok: true } })
  await task
  assert.equal(page.data.progressActive, false)
  assert.ok(patches.some(p => p.progressStage === 2))
})

test('个人档案读取失败结束进度、保留本人资料，重试可恢复', async () => {
  let fail = true
  const { page } = createProfile({ call: async () => {
    if (fail) throw new Error('offline')
    return { result: { ok: true } }
  } })
  await page.onShow()
  assert.equal(page.data.progressActive, false)
  assert.equal(page.data.player.name, '本人的档案')
  assert.match(page.data.profileLoadError, /读取失败/)
  fail = false
  await page.onShow()
  assert.equal(page.data.profileLoadError, '')
  assert.equal(page.data.progressActive, false)
})

test('未登录和登录失败均结束进度，不会无限等待', async () => {
  const { page, requests } = createProfile({ player: null })
  await page.onShow()
  assert.equal(page.data.progressActive, false)
  assert.equal(page.data.ready, true)
  assert.equal(page.data.loggedIn, false)
  assert.equal(requests.length, 0)
  const login = deferred()
  const second = createProfile({ player: null, login: login.promise }).page
  const task = second.onShow()
  login.reject(new Error('offline'))
  await task
  assert.equal(second.data.progressActive, false)
  assert.equal(second.data.ready, true)
})

test('离开个人档案后迟到的请求不更新页面', async () => {
  const stats = deferred()
  const { page, patches } = createProfile({ call: () => stats.promise })
  const task = page.onShow()
  page.onUnload()
  const count = patches.length
  stats.resolve({ result: { ok: true } })
  await task
  assert.equal(patches.length, count)
})

test('新一轮档案请求不会被上一轮的失败关闭进度或显示错误', async () => {
  const old = deferred(), current = deferred()
  let count = 0
  const { page } = createProfile({ call: () => ++count === 1 ? old.promise : current.promise })
  const first = page.onShow(), second = page.onShow()
  old.reject(new Error('old request failed'))
  await first
  assert.equal(page.data.progressActive, true)
  assert.equal(page.data.profileLoadError, '')
  current.resolve({ result: { ok: true } })
  await second
  assert.equal(page.data.progressActive, false)
})

test('模拟档案云端读取失败时按原有路径回退本地快照并结束进度', async () => {
  const { page } = createProfile({ simulate: true, mockGet: async () => { throw new Error('offline') } })
  let fallback = 0
  page.buildFromSnapshot = () => { fallback++; page.setData({ ready: true, loggedIn: true }) }
  await page.onShow()
  assert.equal(fallback, 1)
  assert.equal(page.data.progressStage, 1)
  assert.equal(page.data.progressActive, false)
  assert.equal(page.data.profileLoadError, '')
})

test('退出模拟模式后即使 UID 相同也不用模拟档案冒充本人战绩', async () => {
  const { page } = createProfile({ call: async () => { throw new Error('offline') } })
  page.setData({ ready: true, loggedIn: true, player: { id: '#123', name: '模拟档案' } })
  page._usingDemoProfile = true
  await page.onShow()
  assert.equal(page.data.player.name, '本人的档案')
  assert.equal(page._usingDemoProfile, false)
  assert.equal(page.data.progressActive, false)
})
