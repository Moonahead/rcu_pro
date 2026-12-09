const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../../miniprogram')
function read(file) { return fs.readFileSync(path.join(root, file), 'utf8') }
function css(file) {
  return read(file).replace(/@import "([^"]+)";/g, (_, ref) => css(path.posix.join(path.posix.dirname(file), ref)))
    .replace(/(-?\d+(?:\.\d+)?)rpx/g, 'calc($1 * 100vw / 750)').replace(/(?<![-\w.])page\s*\{/g, 'body {')
}
const shared = Object.fromEntries([...read('templates/player-archive.wxml').matchAll(/<template name="([^"]+)">([\s\S]*?)<\/template>/g)].map(m => [m[1], m[2]]))
function wxml(file) {
  return read(file).replace(/<import[^>]+\/>/g, '')
    .replace(/<template is="([^"]+)" data="{{(.*?)}}"\s*\/>/g, (_, name, scope) => `<archive-fragment data-scope="${scope}">${shared[name]}</archive-fragment>`)
}
function payload() {
  const modules = {}
  for (const file of fs.readdirSync(path.join(root, 'utils')).filter(f => f.endsWith('.js'))) modules['utils/' + file] = read('utils/' + file)
  const pages = {}, components = {}
  for (const [name, file] of Object.entries({ ranking: 'ranking', detail: 'player-detail', profile: 'profile' })) {
    const base = `pages/${file}/${file}`
    modules[base + '.js'] = read(base + '.js')
    pages[name] = { module: base + '.js', template: wxml(base + '.wxml'), style: css('app.wxss') + css(base + '.wxss') }
  }
  for (const name of ['rcu-state', 'player-share', 'loading-progress']) {
    const base = `components/${name}/index`
    modules[base + '.js'] = read(base + '.js')
    components[name] = { module: base + '.js', template: read(base + '.wxml'), style: css(base + '.wxss') }
  }
  return { modules, pages, components, fixture: require('./fixture.cjs') }
}
module.exports = { payload, root }
