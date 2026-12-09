// 只缓存官网完整档案；不与登录用户、模拟档案或榜单的最近20局混用。
const TTL = 5 * 60 * 1000
const MAX_AGE = 24 * 60 * 60 * 1000
const LIMIT = 8
const STORAGE_KEY = 'rcu_site_profiles_v1'
const stores = new WeakMap()
const validUid = uid => /^\d{1,12}$/.test(String(uid == null ? '' : uid))
const validResult = (result, uid) => result && result.ok === true && result.profile &&
  String(result.profile.uid) === String(uid) && Array.isArray(result.profile.history)

function createProfileStore(api, now = Date.now) {
  const entries = new Map(), pending = new Map()
  let version = '', restored = false
  function usable(entry, uid) {
    const age = entry && now() - entry.savedAt
    return entry && Number.isFinite(entry.savedAt) && age >= 0 && age < MAX_AGE && validResult(entry.result, uid)
  }
  function restore() {
    if (restored) return
    restored = true
    try {
      const saved = api.getStorageSync(STORAGE_KEY)
      if (!Array.isArray(saved)) return
      saved.slice(-LIMIT).forEach(entry => {
        const uid = entry && entry.result && entry.result.profile && String(entry.result.profile.uid)
        if (validUid(uid) && usable(entry, uid)) entries.set(uid, entry)
      })
    } catch (_) { /* 存储不可用不影响读取官网。 */ }
  }
  function persist() {
    try {
      // 限制缓存数量和总体积，不让完整历史挤满小程序本地存储。
      const saved = [...entries.values()]
      while (saved.length && JSON.stringify(saved).length * 2 > 1024 * 1024) saved.shift()
      api.setStorageSync(STORAGE_KEY, saved)
    } catch (_) { /* 配额不足时仍可使用本次内存缓存。 */ }
  }
  function read(uid) {
    if (!validUid(uid)) return null
    restore()
    uid = String(uid)
    const entry = entries.get(uid)
    if (!usable(entry, uid)) { entries.delete(uid); return null }
    // 读过的档案移到末尾，优先保留最近查看的选手。
    entries.delete(uid); entries.set(uid, entry)
    return { result: entry.result, fresh: now() - entry.savedAt < TTL && (!version || entry.result.generated_at === version) }
  }
  function fetch(uid, refresh = false) {
    if (!validUid(uid)) return Promise.reject(new Error('无效的选手 UID'))
    uid = String(uid)
    restore()
    const active = pending.get(uid)
    if (active) {
      // 手动刷新必须真正同步官网，不能被普通预读吞掉。
      if (refresh && !active.refresh) return active.promise.catch(() => {}).then(() => fetch(uid, true))
      return active.promise
    }
    if (!refresh) {
      const cached = read(uid)
      if (cached && cached.fresh) return Promise.resolve(cached.result)
    }
    const task = { refresh }
    // 调用本身保留在当前任务中，导航立即复用同一请求。
    task.promise = (async () => {
      const { result } = await api.cloud.callFunction({ name: 'siteProfile', data: { uid, refresh } })
      if (!result || !result.ok) {
        const error = new Error((result && result.msg) || '档案暂时无法读取，请重试。')
        error.code = result && result.code
        if (error.code === 'NOT_FOUND') { entries.delete(uid); persist() }
        throw error
      }
      if (!validResult(result, uid)) throw new Error('档案数据与当前选手不匹配，请重新加载。')
      restore()
      entries.delete(uid); entries.set(uid, { result, savedAt: now() })
      while (entries.size > LIMIT) entries.delete(entries.keys().next().value)
      persist()
      return result
    })().finally(() => { if (pending.get(uid) === task) pending.delete(uid) })
    pending.set(uid, task)
    return task.promise
  }
  return { read, fetch, setVersion(value) { version = String(value || '') } }
}
function getProfileStore(api) {
  if (!stores.has(api)) stores.set(api, createProfileStore(api))
  return stores.get(api)
}
module.exports = { getProfileStore, createProfileStore, STORAGE_KEY, TTL, MAX_AGE, LIMIT }
