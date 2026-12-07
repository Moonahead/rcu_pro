// 本地无依赖测试：node --test tests/ranking.test.js
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { createRequire } = require('node:module')
const vm = require('node:vm')
const { test } = require('node:test')

const pagePath = resolve(__dirname, '../miniprogram/pages/ranking/ranking.js')
const plain = (value) => JSON.parse(JSON.stringify(value))

function createPage(callFunction = async () => { throw new Error('offline') }) {
  let definition
  const notices = []
  vm.runInNewContext(readFileSync(pagePath, 'utf8'), {
    require: createRequire(pagePath),
    Page: (page) => { definition = page },
    getApp: () => ({ globalData: { statusBarHeight: 24 } }),
    wx: {
      cloud: { callFunction },
      showToast: (message) => notices.push(message),
      showModal: (message) => notices.push(message),
    },
    console: { log() {}, warn() {} },
    setTimeout,
  }, { filename: pagePath })
  return Object.assign({}, definition, {
    data: plain(definition.data),
    notices,
    setData(patch) { Object.assign(this.data, plain(patch)) },
  })
}

function players(count = 140) {
  return Array.from({ length: count }, (_, i) => ({
    uid: String(10000 + i),
    name: i === 0 ? 'Clover Heart' : `雀友${i}`,
    level: '六段',
    dp: count - i,
    dp_max: 960,
    r: 1500 + i,
    games: 30 + i,
    h: { rank: [1, 2, 3, 4], dp: [10, 20, 30, 40] },
  }))
}

function snapshot(list = players(), syncedAt = new Date().toISOString()) {
  return { ok: true, players: list, generated_at: '2026-12-07 15:30:00', syncedAt }
}
function search(page, value) { page.onSearchInput({ detail: { value } }) }
function switchMode(page, mode) { page.switchMode({ currentTarget: { dataset: { mode } } }) }

test('保留源站顺序、2/1/3 领奖台与首屏 60 行，不构造本人浮层', () => {
  const page = createPage()
  const source = players()
  const before = plain(source)
  page.acceptSnapshot(snapshot(source))
  assert.deepEqual(plain(page.data.podium.map((p) => p.rank)), [2, 1, 3])
  assert.equal(page.data.podium[1].uid, '10000')
  assert.equal(page.data.list[0].rank, 4)
  assert.equal(page.data.list.length, 60)
  assert.equal(page.data.totalCount, 140)
  assert.equal(page.data.hasMore, true)
  assert.equal(page.data.loading, false)
  assert.equal('dock' in page.data, false)
  assert.equal(page.data.podium.some((p) => p.me), false)
  assert.deepEqual(source, before)
})

test('加载更多无重复、不漏行，切换 Rating 榜时重置分片并重新排序', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot())
  page.onReachBottom()
  assert.equal(page.data.list.length, 120)
  page.showMore()
  assert.equal(page.data.list.length, 137)
  assert.equal(new Set(page.data.list.map((p) => p.uid)).size, 137)
  assert.equal(page.data.hasMore, false)
  switchMode(page, 'rating')
  assert.equal(page.data.podium[1].uid, '10139')
  assert.equal(page.data.podium[1].rating, '1639.0')
  assert.equal(page.data.list.length, 60)
  assert.equal(page.data.hasMore, true)
})

test('昵称搜索忽略大小写和首尾空格，包含前三名且保留原榜名次', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot())
  search(page, '  cLoVeR  ')
  assert.equal(page.data.searching, true)
  assert.equal(page.data.resultCount, 1)
  assert.equal(page.data.list[0].rank, 1)
  assert.equal(page.data.hasMore, false)
  switchMode(page, 'rating')
  assert.equal(page.data.list[0].rank, 140)
  assert.equal(page.data.keyword, '  cLoVeR  ')
})

test('支持 ID、带 # 的 ID、无匹配和清空搜索；清空后恢复完整榜单', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot())
  search(page, '#10004')
  assert.equal(page.data.list[0].uid, '10004')
  assert.equal(page.data.list[0].rank, 5)
  search(page, '不存在的玩家')
  assert.equal(page.data.resultCount, 0)
  assert.equal(page.data.empty, false)
  page.clearSearch()
  assert.equal(page.data.searching, false)
  assert.equal(page.data.list.length, 60)
  assert.equal(page.data.list[0].rank, 4)
  search(page, '  ')
  assert.equal(page.data.searching, false)
})

test('刷新快照后仍保留当前搜索，不显示旧搜索结果', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot())
  search(page, 'Clover')
  page.acceptSnapshot(snapshot(players().slice(1)))
  assert.equal(page.data.list.length, 0)
  assert.equal(page.data.resultCount, 0)
  assert.equal(page.data.totalCount, 139)
})

test('不足三名时不产生虚构选手，段位进度钳制在 0–100%', () => {
  const page = createPage()
  const one = players(1)
  one[0].dp = 2000
  page.acceptSnapshot(snapshot(one))
  assert.equal(page.data.podium.length, 1)
  assert.equal(page.data.podium[0].rank, 1)
  assert.equal(page.data.podium[0].progress, 100)
  assert.equal(page.data.list.length, 0)
  one[0].dp = -20
  page.acceptSnapshot(snapshot(one))
  assert.equal(page.data.podium[0].progress, 0)
})

test('源站生成时间与同步时间分别展示，同步时间固定北京时间', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot(players(5), '2026-12-07T08:10:00.000Z'))
  assert.equal(page.data.sourceTimeText, '2026-12-07 15:30')
  assert.equal(page.data.syncTimeText, '12-07 16:10')
  assert.equal(page.formatSyncTime(null), '')
  assert.equal(page.formatSyncTime('invalid'), '')
})

test('读取新鲜快照不触发抓取，状态回到已就绪', async () => {
  const calls = []
  const page = createPage(async ({ name }) => {
    calls.push(name)
    return { result: snapshot() }
  })
  await page.buildData()
  assert.deepEqual(calls, ['getLeaderboard'])
  assert.equal(page.data.syncStatus, 'ready')
  assert.equal(page.data.loading, false)
})

test('首次离线不使用模拟榜单，并且允许重试成功', async () => {
  let online = false
  const page = createPage(async ({ name }) => {
    if (!online) throw new Error('offline')
    return { result: name === 'fetchRanking' ? { ok: true } : snapshot() }
  })
  await page.buildData()
  assert.equal(page.data.empty, true)
  assert.equal(page.data.podium.length, 0)
  assert.equal(page.data.list.length, 0)
  assert.equal(page.data.syncStatus, 'error')
  assert.equal(page.data.syncing, false)
  online = true
  await page.manualRefresh()
  assert.equal(page.data.empty, false)
  assert.equal(page.data.syncStatus, 'ready')
  assert.equal(page.notices.at(-1).title, '已同步网页榜单')
})

test('后台抓取失败时保留旧排名和源站时间，不覆盖成模拟数据', async () => {
  const page = createPage()
  page.acceptSnapshot(snapshot())
  const before = plain(page.data.list)
  const success = await page.refreshIfStale(0)
  assert.equal(success, false)
  assert.deepEqual(plain(page.data.list), before)
  assert.equal(page.data.sourceTimeText, '2026-12-07 15:30')
  assert.equal(page.data.empty, false)
  assert.equal(page.data.syncStatus, 'error')
})

test('重复点击同步不会并发抓取，完成后解除同步状态', async () => {
  let finish
  let calls = 0
  const page = createPage(async ({ name }) => {
    if (name === 'fetchRanking') {
      calls++
      await new Promise((resolve) => { finish = resolve })
      return { result: { ok: true } }
    }
    return { result: snapshot() }
  })
  const first = page.refreshIfStale(0)
  assert.equal(page.data.syncing, true)
  assert.equal(await page.refreshIfStale(0), false)
  assert.equal(calls, 1)
  finish()
  assert.equal(await first, true)
  assert.equal(page.data.syncing, false)
  assert.equal(page.data.syncStatus, 'ready')
})

test('空快照不覆盖已展示的有效榜单', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot())
  assert.throws(() => page.acceptSnapshot(snapshot([])), /快照为空/)
  assert.equal(page.data.totalCount, 140)
})

// WXML 条件必须绑定表达式；裸字符串会被当作恒真值，JS 单测无法发现。
test('WXML 条件与循环使用动态绑定，避免加载态等分支恒真', () => {
  const template = readFileSync(resolve(__dirname, '../miniprogram/pages/ranking/ranking.wxml'), 'utf8')
  const directives = [...template.matchAll(/wx:(?:if|elif|for)="([^"\n]*)"/g)]
  assert.ok(directives.length > 0)
  for (const [, expression] of directives) {
    assert.match(expression, /^\{\{[\s\S]+\}\}$/, `指令缺少动态绑定：${expression}`)
  }
})


test('段位图资源存在，段位榜、Rating 榜和搜索结果保留图片路径', () => {
  const page = createPage()
  const levels = ['新人', '初段', '二段', '三段', '四段', '五段', '六段', '七段', '八段', '九段', '十段', '麒麟位']
  const list = players(levels.length).map((p, i) => ({ ...p, level: levels[i] }))
  page.acceptSnapshot(snapshot(list))
  for (const player of [...page.data.podium, ...page.data.list]) {
    assert.match(player.danIcon, /^\/images\/ranks\/.+\.png$/)
    const bytes = readFileSync(resolve(__dirname, '../miniprogram', '.' + player.danIcon))
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
  }
  switchMode(page, 'rating')
  search(page, '#10004')
  assert.equal(page.data.list[0].dan, '四段')
  assert.equal(page.data.list[0].danIcon, '/images/ranks/siduan.png')
})

test('图片失败按段位回退，切榜/搜索/刷新后保留且不影响排名', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot())
  const before = plain(page.data.list)
  page.onDanIconError({ currentTarget: { dataset: { dan: '六段' } } })
  assert.deepEqual(plain(page.data.failedDanIcons), { 六段: true })
  assert.deepEqual(plain(page.data.list), before)
  const failed = page.data.failedDanIcons
  page.onDanIconError({ currentTarget: { dataset: { dan: '六段' } } })
  assert.equal(page.data.failedDanIcons, failed)
  switchMode(page, 'rating')
  search(page, '#10004')
  page.acceptSnapshot(snapshot())
  assert.equal(page.data.failedDanIcons['六段'], true)
  assert.equal(page.data.list[0].rank, 136)
  assert.equal(page.data.list[0].dan, '六段')
})

test('未映射段位保留文字；排行及档案图都有失败回退绑定', () => {
  const page = createPage()
  const one = players(1)
  one[0].level = '待认定'
  page.acceptSnapshot(snapshot(one))
  assert.equal(page.data.podium[0].danIcon, '')
  assert.equal(page.data.podium[0].dan, '待认定')
  page.onDanIconError({ currentTarget: { dataset: { dan: '待认定' } } })
  assert.deepEqual(plain(page.data.failedDanIcons), {})
  const template = readFileSync(resolve(__dirname, '../miniprogram/pages/ranking/ranking.wxml'), 'utf8')
  for (const className of ['p-dan-icon', 'rank-dan-icon', 'pcard-rank-img']) {
    const image = template.match(new RegExp('<image[^>]*class="' + className + '"[^>]*>'))
    assert.ok(image, className)
    assert.match(image[0], /binderror="onDanIconError"/)
    assert.match(image[0], /!failedDanIcons\[/)
    assert.match(image[0], /data-dan="\{\{/)
    assert.match(template.slice(image.index + image[0].length).trimStart(), /^<text wx:else/)
  }
})


test('段位榜沿用网页顺序，低段位高 DP 不得排到高段位前面', () => {
  const page = createPage()
  const source = [
    { uid: '13179', name: '虫子', level: '七段', dp: 650.7, games: 325, r: 1762.4 },
    { uid: '39443', name: '赤木辉', level: '七段', dp: 593.9, games: 706, r: 1698.6 },
    { uid: '30590', name: '冰美式不要钱', level: '六段', dp: 803.2, games: 233, r: 1665.9 },
    { uid: 'fourth', name: '同段位高分', level: '六段', dp: 759.6, games: 304, r: 1800 },
  ]
  const before = plain(source)
  page.acceptSnapshot(snapshot(source))
  assert.deepEqual(plain(page._rankedPlayers.map((p) => p.uid)), ['13179', '39443', '30590', 'fourth'])
  assert.equal(page.data.podium[1].name, '虫子')
  assert.equal(page.data.podium[0].name, '赤木辉')
  assert.equal(page.data.list[0].rank, 4)
  switchMode(page, 'rating')
  assert.equal(page.data.podium[1].uid, 'fourth')
  switchMode(page, 'dp')
  assert.equal(page.data.podium[1].uid, '13179')
  assert.deepEqual(source, before)
})

test('段位榜满 30 半庄参榜，筛选后名次连续，Rating 榜允许满 10 局', () => {
  const page = createPage()
  const source = [9, 10, 19, 20, 29, 30, 31, 100].map((games, i) => ({
    uid: String(games), name: `场次${games}`, level: '六段', dp: 900 - i, games, r: 2000 - i,
  }))
  page.acceptSnapshot(snapshot(source))
  assert.equal(page.data.totalCount, 3)
  assert.deepEqual(plain(page._rankedPlayers.map((p) => [p.uid, p.rank])), [['30', 1], ['31', 2], ['100', 3]])
  search(page, '#29')
  assert.equal(page.data.resultCount, 0)
  assert.equal(page.data.empty, false)
  switchMode(page, 'rating')
  assert.equal(page.data.totalCount, 7)
  assert.equal(page.data.list[0].uid, '29')
  assert.equal(page.data.list[0].rank, 4)
  page.clearSearch()
  assert.equal(page.data.podium[1].uid, '10')
})

test('同分选手保留源站先后，忽略源站过滤前的 rank 编号', () => {
  const page = createPage()
  const source = [
    { uid: 'skip', name: '未满半庄', level: '七段', dp: 0, games: 29, rank: 1, r: 1800 },
    { uid: 'a', name: '源站优先', level: '七段', dp: -10, games: 30, rank: 2, r: 1700 },
    { uid: 'b', name: '同分其次', level: '七段', dp: -10, games: 30, rank: 3, r: 1700 },
    { uid: 'c', name: '低段高分', level: '六段', dp: 950, games: 30, rank: 4, r: 1700 },
  ]
  page.acceptSnapshot(snapshot(source))
  assert.deepEqual(plain(page._rankedPlayers.map((p) => [p.uid, p.rank])), [['a', 1], ['b', 2], ['c', 3]])
  switchMode(page, 'rating')
  assert.deepEqual(plain(page._rankedPlayers.map((p) => p.uid)), ['skip', 'a', 'b', 'c'])
})

test('有快照但无人符合门槛时诚实显示参榜空态，切榜后可恢复', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot([{ uid: 'only', name: '新选手', level: '初段', dp: 150, games: 10, r: 1800 }]))
  assert.equal(page.data.hasSnapshot, true)
  assert.equal(page.data.syncStatus, 'ready')
  assert.equal(page.data.empty, true)
  assert.equal(page.data.totalCount, 0)
  assert.equal(page.data.podium.length, 0)
  switchMode(page, 'rating')
  assert.equal(page.data.empty, false)
  assert.equal(page.data.totalCount, 1)
  assert.equal(page.data.podium[0].uid, 'only')
  switchMode(page, 'dp')
  assert.equal(page.data.empty, true)
})

test('参榜门槛支持数字字符串，不把缺失场次或认证新人加入榜单', () => {
  const page = createPage()
  page.acceptSnapshot(snapshot([
    { uid: 'cert', name: '认证新人', level: '六段', dp: 800, games: 19, cert: { system: 'test' }, r: 1800 },
    { uid: 'missing', name: '缺失场次', level: '六段', dp: 700, r: 1900 },
    { uid: 'valid', name: '已满半庄', level: '六段', dp: 600, games: '30', r: 1700 },
  ]))
  assert.equal(page.data.totalCount, 1)
  assert.equal(page.data.podium[0].uid, 'valid')
  switchMode(page, 'rating')
  assert.deepEqual(plain(page._rankedPlayers.map((p) => p.uid)), ['cert', 'valid'])
})
