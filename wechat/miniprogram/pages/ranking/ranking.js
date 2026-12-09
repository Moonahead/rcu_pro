const { getProfileStore } = require('../../utils/siteProfileCache')
const { playerShare } = require('../../utils/playerShare')
const { danColor, danChip, avatarColor, danIcon } = require('../../utils/data')
const { buildPlayerCard, RANK_COLORS } = require('../../utils/playerCard')
const { cardLayout } = require('../../utils/cardLayout')

// 榜单快照的最长有效期：超过则进入榜单页时后台重新抓取源站
const REFRESH_INTERVAL = 60 * 1000
// 列表分片渲染步长（首屏条数 / 每次加载追加条数）
const RENDER_STEP = 60
// 与网页默认参榜筛选一致：段位榜满 30 半庄，Rating 榜满 10 局。
// fetchRanking 按 players.json 原顺序写快照；源站已排好段位榜，不能跨段位只比较 DP。
const DP_MIN_GAMES = 30
const RATING_MIN_GAMES = 10

// 第三方榜单玩家（league_ranking）→ 页面展示字段
function mapLeaguePlayer(p, rank) {
  const name = p.name || '匿名'
  const level = p.level || '新人'
  return {
    name,
    uid: p.uid,
    slogan: p.slogan || '',
    initial: name.charAt(0),
    avColor: avatarColor(name),
    avatar: p.avatarUrl || p.avatar || '',
    dan: level,
    tag: p.cert || '',
    games: p.games || 0,
    top2rate: ((p.top2_rate || 0) * 100).toFixed(1) + '%',
    dp: p.dp || 0,
    dpMax: p.dp_max || 120,
    progress: Math.max(0, Math.min(100, ((Number(p.dp) || 0) / (Number(p.dp_max) || 120)) * 100)),
    rankText: rank < 10 ? '0' + rank : String(rank),
    rating: p.r != null ? Number(p.r).toFixed(1) : '—',
    matches: (p.games || 0) + '半庄',
    winrate: ((p.first_rate || 0) * 100).toFixed(1) + '%',
    dealrate: ((p.last_rate || 0) * 100).toFixed(1) + '%',
    avgord: p.avg_rank ? Number(p.avg_rank).toFixed(2) : '—',
    id: '#' + (p.uid || '00000'),
    verified: !!p.cert,
    me: false,
    rank,
    chip: danChip(level),
    danIcon: danIcon(level),
    solid: danColor(level),
    isKirin: level === '麒麟位',
  }
}

Page({
  data: {
    statusBarHeight: 0,
    mode: 'dp',
    empty: true,
    hasSnapshot: false,
    dpMinGames: DP_MIN_GAMES,
    ratingMinGames: RATING_MIN_GAMES,
    loading: true,
    progressActive: true, progressStage: 0,
    progressSteps: ['读取快照', '整理排行'],
    syncing: false,
    syncStatus: 'idle',
    syncTimeText: '',
    sourceTimeText: '',
    keyword: '',
    // 按段位记住加载失败，榜单切换、搜索及玩家档案共用文字回退。
    failedDanIcons: {},
    searching: false,
    resultCount: 0,
    podium: [],
    list: [],
    modal: null,
    modalVisible: false,
    ...cardLayout(),
    card: {},
    // 源站生成时间，与云端同步时间分别展示。
    dataUpdatedAt: '',
    // 列表增量渲染：首屏 60 位，上滑继续加载
    hasMore: false,
    totalCount: 0,
    // 切换榜单时的入场动画名（A/B 交替以重新触发动画）
    animName: 'rankInA',
    // 纸面与领奖台分别控制；数据更新不重播展开动画。
    paperAnimName: 'paperUnfoldA',
  },

  onLoad() {
    this.setData({ statusBarHeight: getApp().globalData.statusBarHeight || 0 })
    this.updateCardLayout()
  },

  updateCardLayout(callback) {
    const info = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo()
      : typeof wx.getSystemInfoSync === 'function' ? wx.getSystemInfoSync() : {}
    const capsule = typeof wx.getMenuButtonBoundingClientRect === 'function'
      ? wx.getMenuButtonBoundingClientRect() : {}
    this.setData(cardLayout(info, capsule, this.data.statusBarHeight), callback)
  },

  onResize() {
    // setData 回调在视图更新后执行，画布使用新尺寸，避免旋转后的旧尺寸残留。
    this.updateCardLayout(() => {
      if (this.data.modalVisible && this.data.card.hasChart) {
        this.drawCardDonut(this.data.card.dist)
        this.drawCardTrend(this.data.card.ranks)
      }
    })
  },

  onShow() {
    // Tab 保留页面节点，再次进入时交替动画名；首次由数据出现触发。
    if (this._leaguePlayers && !this.data.modalVisible) {
      this.setData({ paperAnimName: this.data.paperAnimName === 'paperUnfoldA' ? 'paperUnfoldB' : 'paperUnfoldA' })
    }
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 })
    }
    // 排行榜作为展示/分享工具：始终读站点榜单快照，不再区分模拟/真实模式
    this.buildData()
  },

  // ===== 站点榜单：通过云函数读快照（服务端读，避免前端权限/1MB 限制） =====
  onUnload() { this._destroyed = true },

  async buildData() {
    if (this._destroyed || this._loadingSnapshot || this._refreshing) return
    this._loadingSnapshot = true
    this.setData({ loading: !this._leaguePlayers, progressActive: true, progressStage: 0, progressSteps: ['读取快照', '整理排行'] })
    try {
      const data = await this.fetchSnapshot()
      if (this._destroyed) return
      this.setData({ progressStage: 1 })
      this.acceptSnapshot(data)
      // 页面首次打开读取已有快照，过期时在后台同步，不阻挡浏览。
      await this.refreshIfStale(data.syncedAt)
    } catch (e) {
      if (this._destroyed) return
      this._lastRefreshError = '读取快照失败：' + ((e && (e.errMsg || e.message)) || String(e))
      // 不用演示数据冒充实时榜单；已有数据时保留，首次失败时尝试同步。
      this.setData({ syncStatus: 'error' })
      await this.refreshIfStale(0)
    } finally {
      this._loadingSnapshot = false
      if (!this._destroyed) this.setData({ loading: false, progressActive: false })
    }
  },

  acceptSnapshot(data) {
    if (!data || !Array.isArray(data.players) || !data.players.length) {
      throw new Error('榜单快照为空')
    }
    this._leaguePlayers = data.players
    const source = data.generated_at || ''
    getProfileStore(wx).setVersion(source)
    this.setData({
      ...this.applyLeague(data.players),
      hasSnapshot: true,
      dataUpdatedAt: source,
      sourceTimeText: String(source).replace('T', ' ').slice(0, 16),
      syncTimeText: this.formatSyncTime(data.syncedAt),
      syncStatus: 'ready',
      progressActive: false,
      loading: false,
    })
  },

  formatSyncTime(value) {
    if (!value) return ''
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) return ''
    // 源站与雀庄以北京时间为准，避免设备所在时区改变日期文案。
    const local = new Date(date.getTime() + 8 * 3600 * 1000)
    const pad = (n) => String(n).padStart(2, '0')
    return `${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())} ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`
  },

  // 读取榜单快照（走云函数）
  async fetchSnapshot() {
    const { result } = await wx.cloud.callFunction({ name: 'getLeaderboard' })
    if (!result || !result.ok) {
      throw new Error((result && result.msg) || 'getLeaderboard 返回失败')
    }
    return result
  },

  // 快照超过 REFRESH_INTERVAL 时调用 fetchRanking 重新爬取源站数据；返回是否成功
  async refreshIfStale(syncedAt) {
    if (this._destroyed || this._refreshing) return false
    const at = syncedAt ? new Date(syncedAt).getTime() : 0
    if (at && Date.now() - at < REFRESH_INTERVAL) return true
    this._refreshing = true
    this._lastRefreshError = ''
    this.setData({ syncing: true, syncStatus: 'syncing', loading: !this._leaguePlayers, progressActive: true, progressStage: 0, progressSteps: ['同步官网', '读取新快照', '整理排行'] })
    try {
      const { result } = await wx.cloud.callFunction({ name: 'fetchRanking' })
      if (this._destroyed) return false
      if (!(result && result.ok)) {
        throw new Error((result && result.msg) || 'fetchRanking 返回失败')
      }
      this.setData({ progressStage: 1 })
      const data = await this.fetchSnapshot()
      if (this._destroyed) return false
      this.setData({ progressStage: 2 })
      this.acceptSnapshot(data)
      return true
    } catch (e) {
      if (this._destroyed) return false
      const raw = (e && (e.errMsg || e.message)) || String(e)
      this._lastRefreshError = raw
      this.setData({ syncStatus: 'error' })
      console.warn('[ranking] 榜单抓取失败', raw, e)
      // 云函数未部署时给出明确提示，避免误以为「不更新」
      if (/FUNCTION_NOT_FOUND|找不到云函数|-501000/.test(raw)) {
        wx.showToast({ title: '请先部署 fetchRanking / getLeaderboard', icon: 'none' })
      }
      return false
    } finally {
      this._refreshing = false
      if (!this._destroyed) this.setData({ syncing: false, loading: false, progressActive: false })
    }
  },

  // 手动同步仅刷新网页快照，不涉及录分或结算。
  async manualRefresh() {
    if (this._refreshing || this._loadingSnapshot) return
    const ok = await this.refreshIfStale(0)
    if (this._destroyed) return
    if (ok) {
      wx.showToast({ title: '已同步网页榜单', icon: 'none' })
    } else {
      wx.showModal({
        title: '同步失败',
        content: this._lastRefreshError || '请稍后重试',
        showCancel: false,
      })
    }
  },

  async onPullDownRefresh() {
    try { await this.manualRefresh() }
    finally { if (wx.stopPullDownRefresh) wx.stopPullDownRefresh() }
  },

  showPlayerPoster() {
    const component = this.selectComponent('#playerShare')
    if (component) component.open()
  },
  onPosterGenerated(e) { this._poster = e.detail },
  onShareAppMessage(options = {}) {
    const target = options.target && options.target.dataset
    const selected = target && target.uid ? { uid: target.uid, name: target.name } : this.data.modalVisible ? this.data.modal : null
    return playerShare(selected, this._poster)
  },

  // 网页默认口径：段位榜按源站顺序筛选，Rating 榜满 10 局后按 r 降序。
  // 返回数据对象，由调用方合并进一次 setData，避免切换时先渲染旧数据
  applyLeague(players, mode = this.data.mode) {
    // 每位选手的压缩 history 单独存一份，避免塞进列表 dataset
    this._histMap = {}
    players.forEach((p) => {
      if (p && p.h) this._histMap[String(p.uid)] = p.h
    })
    const isRating = mode === 'rating'
    const minGames = isRating ? RATING_MIN_GAMES : DP_MIN_GAMES
    // filter 保留源站顺序且生成新数组，既有快照也能直接使用，不改写原始数据。
    const sorted = players.filter((p) => (Number(p.games) || 0) >= minGames)
    if (isRating) sorted.sort((a, b) => (Number(b.r) || 0) - (Number(a.r) || 0))

    this._rankedPlayers = sorted.map((p, i) => mapLeaguePlayer(p, i + 1))
    // 巅峰三座按 2 / 1 / 3 排列；搜索时使用完整榜单，保留原始名次。
    const podium = [this._rankedPlayers[1], this._rankedPlayers[0], this._rankedPlayers[2]]
      .filter(Boolean)
    return {
      podium,
      empty: sorted.length === 0,
      totalCount: sorted.length,
      ...this.buildVisibleList(),
    }
  },

  buildVisibleList() {
    const keyword = this.data.keyword.trim().toLowerCase()
    const all = this._rankedPlayers || []
    const idQuery = keyword.replace(/^#/, '')
    this._fullList = keyword
      ? all.filter((p) =>
          p.name.toLowerCase().includes(keyword) ||
          (idQuery && String(p.uid || '').toLowerCase().includes(idQuery))
        )
      : all.slice(3)
    const count = this._renderCount || RENDER_STEP
    return {
      list: this._fullList.slice(0, count),
      hasMore: this._fullList.length > count,
      searching: !!keyword,
      resultCount: this._fullList.length,
    }
  },

  onSearchInput(e) {
    this._renderCount = RENDER_STEP
    this.setData({ keyword: e.detail.value })
    this.setData(this.buildVisibleList())
  },

  clearSearch() {
    this._renderCount = RENDER_STEP
    this.setData({ keyword: '' })
    this.setData(this.buildVisibleList())
  },

  // 上滑 / 点击加载更多；关键字过滤后仍按原榜名次排列。
  showMore() {
    if (!this._fullList || !this.data.hasMore) return
    this._renderCount = Math.min(this._fullList.length, (this._renderCount || RENDER_STEP) + RENDER_STEP)
    this.setData({
      list: this._fullList.slice(0, this._renderCount),
      hasMore: this._fullList.length > this._renderCount,
    })
  },

  onReachBottom() {
    this.showMore()
  },

  switchMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (!['dp', 'rating'].includes(mode) || mode === this.data.mode) return
    this._renderCount = RENDER_STEP
    const next = this._leaguePlayers ? this.applyLeague(this._leaguePlayers, mode) : {}
    this.setData({
      mode,
      animName: this.data.animName === 'rankInA' ? 'rankInB' : 'rankInA',
      paperAnimName: this.data.paperAnimName === 'paperUnfoldA' ? 'paperUnfoldB' : 'paperUnfoldA',
      ...next,
    })
  },

  onDanIconError(e) {
    const dan = e.currentTarget.dataset.dan
    if (!danIcon(dan) || this.data.failedDanIcons[dan]) return
    this.setData({ failedDanIcons: { ...this.data.failedDanIcons, [dan]: true } })
  },

  openPlayer(e) {
    this.updateCardLayout()
    const item = e.currentTarget.dataset.item
    const hist = this._histMap ? this._histMap[String(item.uid)] : null
    const card = this.buildCard(item, hist)
    this.setData({ modal: item, card, modalVisible: true })
    // 浏览卡片时预读完整档案；进入详情共用请求，预读失败不打扰卡片。
    if (/^\d{1,12}$/.test(String(item.uid || ''))) {
      getProfileStore(wx).fetch(String(item.uid)).catch(() => {})
    }
    if (card.hasChart) {
      // 等弹层渲染完成后再画布绘图
      setTimeout(() => {
        this.drawCardDonut(card.dist)
        this.drawCardTrend(card.ranks)
      }, 120)
    } else if (item.playerId) {
      // 站内玩家：按需聚合该玩家的最近对局（matches 集合）
      this.loadCardHistory(item)
    } else if (item.uid) {
      // 站点玩家但快照里没带 history：用 site_matches 补
      this.loadCardSiteHistory(item)
    }
  },

  viewPlayerDetail() {
    const item = this.data.modal
    if (!item || !this.data.modalVisible || this._openingDetail) return
    const uid = String(item.uid == null ? '' : item.uid)
    if (!/^\d{1,12}$/.test(uid)) {
      wx.showToast({ title: '该选手暂无官网档案', icon: 'none' })
      return
    }
    this._openingDetail = true
    wx.navigateTo({
      url: '/pages/player-detail/player-detail?uid=' + encodeURIComponent(uid),
      success: () => this.closeModal(),
      fail: () => wx.showToast({ title: '详情页打开失败，请重试', icon: 'none' }),
      complete: () => { this._openingDetail = false },
    })
  },

  // 站点玩家：按 uid 从 site_matches 查最近对局，补环图与走势
  async loadCardSiteHistory(item) {
    try {
      const { result } = await wx.cloud.callFunction({
        name: 'siteHistory',
        data: { uid: item.uid, limit: 100 },
      })
      const list = result && result.list
      if (!result || !result.ok || !Array.isArray(list) || list.length < 2) return
      // siteHistory 返回新→旧，卡片需要旧→新
      const all = list
        .map((x) => Math.round(Number(x.rank) || 0))
        .filter((r) => r >= 1 && r <= 4)
        .reverse()
      if (all.length < 2) return
      // 请求期间用户可能已切到别人，避免旧结果覆盖
      if (!this.data.modal || String(this.data.modal.uid) !== String(item.uid)) return
      let maxTop2 = 0
      let runTop2 = 0
      let maxAvoid4 = 0
      let runNo4 = 0
      all.forEach((r) => {
        if (r < 2.5) {
          runTop2++
          maxTop2 = Math.max(maxTop2, runTop2)
        } else runTop2 = 0
        if (r !== 4) {
          runNo4++
          maxAvoid4 = Math.max(maxAvoid4, runNo4)
        } else runNo4 = 0
      })
      const card = this.buildCard(item, { rank: all.slice(-20), maxTop2, maxAvoid4 })
      this.setData({ card })
      setTimeout(() => {
        this.drawCardDonut(card.dist)
        this.drawCardTrend(card.ranks)
      }, 120)
    } catch (e) {
      console.warn('[ranking] siteHistory failed', e)
    }
  },

  // 站内玩家：调 profileStats 取该玩家最近对局，补上环图与走势
  loadCardHistory(item) {
    wx.cloud
      .callFunction({ name: 'profileStats', data: { playerId: item.playerId } })
      .then(({ result }) => {
        const hist = result && result.profile && result.profile.history
        if (!result || !result.ok || !Array.isArray(hist) || hist.length < 2) return
        const all = hist
          .map((h) => Math.round(Number(h.rank) || 0))
          .filter((r) => r >= 1 && r <= 4)
        if (all.length < 2) return
        if (!this.data.modal || String(this.data.modal.playerId) !== String(item.playerId)) return
        // 卡片走势固定展示最近 20 局；连续纪录按全部历史计算
        let maxTop2 = 0
        let runTop2 = 0
        let maxAvoid4 = 0
        let runNo4 = 0
        all.forEach((r) => {
          if (r < 2.5) {
            runTop2++
            maxTop2 = Math.max(maxTop2, runTop2)
          } else runTop2 = 0
          if (r !== 4) {
            runNo4++
            maxAvoid4 = Math.max(maxAvoid4, runNo4)
          } else runNo4 = 0
        })
        const card = this.buildCard(item, {
          rank: all.slice(-20),
          maxTop2,
          maxAvoid4,
        })
        this.setData({ card })
        setTimeout(() => {
          this.drawCardDonut(card.dist)
          this.drawCardTrend(card.ranks)
        }, 120)
      })
      .catch((e) => {
        console.warn('[ranking] profileStats failed', e)
      })
  },

  // 卡片数据：顺位分布 / 平均顺位 / 四圣兽主题（按最近有效整数顺位）
  buildCard(item, hist) {
    return buildPlayerCard(item, hist)
  },

  // 环状图：顺位分布
  drawCardDonut(dist) {
    wx.createSelectorQuery()
      .in(this)
      .select('#cardDonut')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) return
        const canvas = res[0].node
        const ctx = canvas.getContext('2d')
        const dpr = wx.getSystemInfoSync().pixelRatio || 2
        const size = res[0].width
        canvas.width = size * dpr
        canvas.height = size * dpr
        ctx.scale(dpr, dpr)

        const cx = size / 2
        const cy = size / 2
        const lw = size * 0.17
        const r = size / 2 - lw / 2 - Math.max(1, size * 0.02)

        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.strokeStyle = 'rgba(255,255,255,0.08)'
        ctx.lineWidth = lw
        ctx.stroke()

        const total = dist.reduce((a, s) => a + s.value, 0)
        if (!total) return
        let start = -Math.PI / 2
        dist.forEach((seg) => {
          const angle = (seg.value / total) * Math.PI * 2
          if (angle <= 0) return
          ctx.beginPath()
          ctx.arc(cx, cy, r, start + 0.02, start + angle - 0.02)
          ctx.strokeStyle = seg.color
          ctx.lineWidth = lw
          ctx.lineCap = 'round'
          ctx.stroke()
          start += angle
        })
      })
  },

  // 趋势：最近半庄顺位（1 位在上，4 位在下）
  drawCardTrend(ranks) {
    if (!ranks || ranks.length < 2) return
    wx.createSelectorQuery()
      .in(this)
      .select('#cardTrend')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res || !res[0] || !res[0].node) return
        const canvas = res[0].node
        const ctx = canvas.getContext('2d')
        const dpr = wx.getSystemInfoSync().pixelRatio || 2
        const w = res[0].width
        const h = res[0].height
        canvas.width = w * dpr
        canvas.height = h * dpr
        ctx.scale(dpr, dpr)

        const padX = 8
        const padY = 10
        const innerW = w - padX * 2
        const innerH = h - padY * 2
        const pts = ranks.map((r, i) => [
          padX + (i / (ranks.length - 1)) * innerW,
          padY + ((Math.min(4, Math.max(1, r)) - 1) / 3) * innerH,
        ])

        // 1~4 位参考线
        ctx.strokeStyle = 'rgba(255,255,255,0.08)'
        ctx.lineWidth = 1
        for (let i = 0; i < 4; i++) {
          const y = padY + (i / 3) * innerH
          ctx.beginPath()
          ctx.moveTo(padX, y)
          ctx.lineTo(w - padX, y)
          ctx.stroke()
        }

        // 连线（金色细线，对齐网页原图）
        ctx.beginPath()
        pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
        ctx.strokeStyle = '#d9b26a'
        ctx.lineWidth = 1.4
        ctx.lineJoin = 'round'
        ctx.stroke()

        // 顺位圆点
        pts.forEach((p, i) => {
          const color = RANK_COLORS[Math.round(ranks[i]) - 1] || RANK_COLORS[2]
          ctx.beginPath()
          ctx.arc(p[0], p[1], 3.2, 0, Math.PI * 2)
          ctx.fillStyle = color
          ctx.fill()
        })
      })
  },

  closeModal() {
    this.setData({ modalVisible: false })
  },

  noop() {},
})
