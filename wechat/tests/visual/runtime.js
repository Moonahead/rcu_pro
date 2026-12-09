/* 浏览器近似渲染器：使用真实 WXML/WXSS/页面逻辑；不宣称是微信原生渲染测试。 */
const { modules, pages, components, fixture } = window.payload
window.errors = []; window.navigation = []; window.failCloud = false; window.emptyCloud = false
window.profileRequests = []; window.imageShares = []; window.imagePreviews = []; window.loadingVisible = false
window.getApp = () => ({ globalData: { statusBarHeight: 24 } })
window.Page = d => { window.definition = d }
window.Component = d => { window.componentDefinition = d }
window.wx = {
  getWindowInfo: () => ({ windowWidth: innerWidth, windowHeight: innerHeight, screenHeight: innerHeight, statusBarHeight: 24, pixelRatio: 1, safeArea: { bottom: innerHeight - 34 } }),
  getSystemInfoSync: () => ({ pixelRatio: 1 }),
  getMenuButtonBoundingClientRect: () => ({ top: 30, height: 32, bottom: 62, left: innerWidth - 97 }),
  cloud: { callFunction: async ({ name, data }) => {
    if (name === 'siteProfile') profileRequests.push({ ...data })
    if (failCloud) throw new Error('测试：网络不可用')
    const profile = emptyCloud ? { uid: data.uid, name: '测试：暂无历史的选手', games: 0, history: [] } : fixture.players.find(p => p.uid === data.uid)
    return { result: { ok: true, profile, generated_at: fixture.generatedAt, fetchedAt: fixture.fetchedAt } }
  } },
  stopPullDownRefresh() {},
  navigateTo(o) { navigation.push(o.url); o.success?.(); o.complete?.() },
  navigateBack() { navigation.push('back') }, switchTab(o) { navigation.push(o.url) },
  showToast() {}, showModal() {}, openSetting() {},
  showLoading() { window.loadingVisible = true }, hideLoading() { window.loadingVisible = false },
  saveImageToPhotosAlbum(o) { o.success() },
  showShareImageMenu(o) { imageShares.push(o.path); o.success() },
  previewImage(o) { imagePreviews.push(o.current); o.success() },
  canvasToTempFilePath(o) { o.success({ tempFilePath: o.canvas.toDataURL('image/png') }) },
  createSelectorQuery() {
    let selector, scope = document
    const q = { in(component) { scope = component._root || document; return q }, select(s) { selector = s; return q }, fields() { return q }, exec(fn) {
      const node = scope.querySelector(selector)
      if (node) node.createImage = () => new Image()
      fn(node ? [{ node, width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height }] : [])
    } }; return q
  },
}
const cache = {}
function requireModule(file) {
  if (cache[file]) return cache[file].exports
  const module = { exports: {} }; cache[file] = module
  const require = ref => {
    const dirs = file.split('/'); dirs.pop()
    for (const part of ref.split('/')) { if (part === '..') dirs.pop(); else if (part !== '.') dirs.push(part) }
    return requireModule(dirs.join('/') + '.js')
  }
  new Function('require', 'module', 'exports', modules[file])(require, module, module.exports)
  return module.exports
}
function expr(source, scope) {
  try { return new Function('scope', `with(scope){return (${source})}`)(scope) }
  catch (e) { errors.push(source + ': ' + e.message); return '' }
}
function interpolate(source, scope) { return source.replace(/{{([\s\S]*?)}}/g, (_, s) => String(expr(s, scope) ?? '')) }
function value(source, scope) { return /^{{[\s\S]*}}$/.test(source) ? expr(source.slice(2, -2), scope) : interpolate(source, scope) }
function parse(source) {
  source = source.replace(/wx:/g, 'wx-').replace(/<([\w-]+)([^>]*?)\s*\/>/g, '<$1$2></$1>')
  return new DOMParser().parseFromString(source, 'text/html').body
}
function children(parent, scope, owner) {
  const frag = document.createDocumentFragment(); let passed = false
  for (const node of parent.childNodes) {
    if (node.nodeType !== 1) { if (node.nodeType === 3) frag.append(document.createTextNode(interpolate(node.textContent, scope))); continue }
    const condition = node.getAttribute('wx-if'), elif = node.getAttribute('wx-elif'), otherwise = node.hasAttribute('wx-else')
    if (condition !== null) { passed = !!value(condition, scope); if (!passed) continue }
    else if (elif !== null) { if (passed) continue; passed = !!value(elif, scope); if (!passed) continue }
    else if (otherwise) { if (passed) continue; passed = true }
    else passed = false
    if (node.hasAttribute('wx-for')) {
      const list = value(node.getAttribute('wx-for'), scope) || []
      list.forEach((item, index) => frag.append(element(node, { ...scope, item, index }, owner)))
    } else frag.append(element(node, scope, owner))
  }
  return frag
}
const baseCSS = '*,*::before,*::after{box-sizing:border-box}button{font-family:inherit;cursor:pointer;border:0}img{object-fit:contain}canvas{display:block}'
function makeComponent(node, scope, owner) {
  const spec = components[node.tagName.toLowerCase()]
  // 清空模块缓存以便每次得到组件定义；工具函数缓存仍可复用。
  delete cache[spec.module]; requireModule(spec.module)
  const d = window.componentDefinition
  const host = document.createElement(node.tagName.toLowerCase())
  const shadow = host.attachShadow({ mode: 'open' })
  const initial = {}
  for (const [key, def] of Object.entries(d.properties || {})) initial[key] = def.value ?? (def === Boolean ? false : def === Array ? [] : def === Object ? {} : '')
  for (const a of node.attributes) if (!a.name.startsWith('wx-') && !a.name.startsWith('bind')) {
    initial[a.name.replace(/-([a-z])/g, (_, s) => s.toUpperCase())] = value(a.value, scope)
    if (a.name === 'id') host.id = a.value
  }
  const component = { ...d.methods, data: { ...initial, ...structuredClone(d.data || {}) }, _root: shadow,
    setData(patch) { Object.assign(this.data, patch); render() },
    triggerEvent(name, detail) { const handler = node.getAttribute('bind' + name); if (handler) owner[handler]?.({ detail }) },
  }
  const template = parse(spec.template)
  function render() {
    const style = document.createElement('style'); style.textContent = baseCSS + spec.style.replace(/:host/g, ':host') + '*{animation:none!important;transition:none!important}'
    shadow.replaceChildren(style, children(template, component.data, component))
  }
  host._component = component; render(); return host
}
function element(node, scope, owner) {
  const tag = node.tagName.toLowerCase()
  if (tag === 'block') return children(node, scope, owner)
  if (tag === 'archive-fragment') return children(node, expr('({' + node.getAttribute('data-scope') + '})', scope), owner)
  if (components[tag]) return makeComponent(node, scope, owner)
  const map = { view: 'div', text: 'span', image: 'img', 'scroll-view': 'div' }
  const el = document.createElement(map[tag] || tag), dataset = {}
  for (const a of node.attributes) {
    if (a.name.startsWith('wx-')) continue
    if (a.name.startsWith('bind') || a.name.startsWith('catch')) {
      const event = a.name.endsWith('tap') ? 'click' : a.name === 'binderror' ? 'error' : a.name === 'bindinput' ? 'input' : null
      if (event) el.addEventListener(event, e => { e.stopPropagation(); owner[a.value]?.({ currentTarget: { dataset }, detail: { value: e.target.value } }) })
      continue
    }
    const result = value(a.value, scope)
    if (a.name.startsWith('data-')) dataset[a.name.slice(5)] = result
    if (a.name === 'disabled') { el.disabled = result === true; continue }
    el.setAttribute(a.name, interpolate(a.value, scope))
  }
  if (el.tagName !== 'IMG' && el.tagName !== 'INPUT') el.append(children(node, scope, owner))
  return el
}
window.loadPreview = mode => {
  if (window.page?.onUnload) window.page.onUnload()
  const spec = pages[mode]
  delete cache[spec.module]; requireModule(spec.module)
  const template = parse(spec.template)
  window.page = { ...window.definition, data: structuredClone(window.definition.data),
    selectComponent: id => document.querySelector(id)?._component,
    setData(patch, cb) { Object.assign(this.data, patch); render(); cb?.() },
  }
  document.querySelector('#style').textContent = baseCSS + 'body{margin:0}' + spec.style + '*{animation:none!important;transition:none!important}'
  function render() { document.querySelector('#app').replaceChildren(children(template, page.data, page)) }
  if (mode === 'ranking') {
    page.onLoad(); page.acceptSnapshot({ players: fixture.players, generated_at: fixture.generatedAt, syncedAt: '2026-12-05T18:00:00+08:00' })
  } else if (mode === 'profile') { page.buildFromLeagueData({ profile: fixture.players[0], generated_at: fixture.generatedAt }); page.setData({ progressActive: false }) }
  else page.onLoad({ uid: fixture.players[0].uid })
  render()
}
window.drawPosterPreview = async () => {
  const { posterModel, drawPoster, loadPosterImages, WIDTH, HEIGHT } = requireModule('utils/playerPoster.js')
  const canvas = document.createElement('canvas'); canvas.width = WIDTH * 2; canvas.height = HEIGHT * 2
  canvas.createImage = () => new Image()
  const ctx = canvas.getContext('2d'); ctx.scale(2, 2)
  const player = fixture.players[0]
  const model = posterModel({ ...player, rating: String(player.r), dan: player.level, dpMax: player.dp_max, games: player.games, avgord: '2.13', winrate: '25.0%', top2rate: '62.5%' }, { ranks: player.h.rank }, [], fixture.generatedAt)
  const images = await loadPosterImages(canvas, model)
  drawPoster(ctx, model, images); return canvas.toDataURL('image/png')
}
