const { danColor, danChip, avatarColor, danIcon, ranking, me } = require('../../utils/data')
const { BACKGROUNDS, AVATAR_FRAME } = require('../../utils/cardAssets')

// 模拟档案（中田花落）在站点的真实头像，用于模拟模式 Dock 预览
const MOCK_ME_AVATAR = 'https://rcu-league.com/rcu-pro/images/players/22226.jpg'

// 榜单快照的最长有效期：超过则进入榜单页时后台重新抓取源站
const REFRESH_INTERVAL = 60 * 1000
// 列表分片渲染步长（首屏条数 / 每次加载追加条数）
const RENDER_STEP = 60

// 四圣兽：按最近一场半庄顺位选卡片主色（1 朱雀 / 2 青龙 / 3 白虎 / 4 玄武）
const BEASTS = {
  1: { key: 'zhuque', name: '朱雀', color: '#d96a4a' },
  2: { key: 'qinglong', name: '青龙', color: '#4f9a80' },
  3: { key: 'baihu', name: '白虎', color: '#c9d2d8' },
  4: { key: 'xuanwu', name: '玄武', color: '#6b7f95' },
}
const BEAST_FALLBACK = BEASTS[1]

// 顺位配色（对齐网页原图）：一位金 / 二位橙 / 三位蓝灰 / 四位红
const RANK_COLORS = ['#e2b452', '#e08a3c', '#8fa6be', '#c9646a']
const RANK_LABELS = ['一位', '二位', '三位', '四位']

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
    empty: false,
    podium: [],
    list: [],
    dock: {},
    modal: null,
    modalVisible: false,
    card: {},
    // 快照的源站生成时间，用于展示「数据更新于」
    dataUpdatedAt: '',
    // 列表增量渲染：首屏 60 位，上滑继续加载
    hasMore: false,
    totalCount: 0,
    // 切换榜单时的入场动画名（A/B 交替以重新触发动画）
    animName: 'rankInA',
  },

  onLoad() {
    this.setData({ statusBarHeight: getApp().globalData.statusBarHeight || 0 })
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 })
    }
    // 排行榜作为展示/分享工具：始终读站点榜单快照，不再区分模拟/真实模式
    this.buildData()
  },

  // ===== 站点榜单：通过云函数读快照（服务端读，避免前端权限/1MB 限制） =====
  buildData() {
    this.fetchSnapshot()
      .then((data) => {
        const players = data.players || []
        console.log('[ranking] 快照读取', players.length, 'generated_at', data.generated_at)
        this._leaguePlayers = players
        this.setData(
          Object.assign({ dataUpdatedAt: data.generated_at || '' }, this.applyLeague(players))
        )
        // 快照过期则在后台重新抓取源站，完成后自动刷新页面
        this.refreshIfStale(data.syncedAt)
      })
      .catch((e) => {
        this._lastRefreshError = '读取快照失败：' + (((e && (e.errMsg || e.message)) || e) + '')
        console.warn('[ranking] 快照读取失败，使用本地兜底', e)
        this.setData(this.buildMock())
        // 首次还没有快照：直接触发一次抓取
        this.refreshIfStale(0)
      })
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
    if (this._refreshing) return false
    const at = syncedAt ? new Date(syncedAt).getTime() : 0
    if (at && Date.now() - at < REFRESH_INTERVAL) return true
    this._refreshing = true
    this._lastRefreshError = ''
    try {
      const { result } = await wx.cloud.callFunction({ name: 'fetchRanking' })
      if (!(result && result.ok)) {
        throw new Error((result && result.msg) || 'fetchRanking 返回失败')
      }
      const data = await this.fetchSnapshot()
      const players = data.players || []
      if (!players.length) throw new Error('快照为空')
      this._leaguePlayers = players
      this.setData(
        Object.assign({ dataUpdatedAt: data.generated_at || '' }, this.applyLeague(players))
      )
      console.log('[ranking] 快照已刷新', data.generated_at, players.length)
      return true
    } catch (e) {
      const raw = (e && (e.errMsg || e.message)) || String(e)
      this._lastRefreshError = raw
      console.warn('[ranking] 榜单抓取失败', raw, e)
      // 云函数未部署时给出明确提示，避免误以为「不更新」
      if (/FUNCTION_NOT_FOUND|找不到云函数|-501000/.test(raw)) {
        wx.showToast({ title: '请先部署 fetchRanking / getLeaderboard', icon: 'none' })
      }
      return false
    } finally {
      this._refreshing = false
    }
  },

  // 手动同步：点击「数据更新于 …」触发，失败直接弹完整原因
  async manualRefresh() {
    if (this._refreshing) return
    wx.showLoading({ title: '同步中…', mask: true })
    const ok = await this.refreshIfStale(0)
    wx.hideLoading()
    if (ok) {
      wx.showToast({ title: '已同步 ' + (this.data.dataUpdatedAt || ''), icon: 'none' })
    } else {
      wx.showModal({
        title: '同步失败',
        content: this._lastRefreshError || '请稍后重试',
        showCancel: false,
      })
    }
  },

  // 抓取榜单 → 页面结构（段位榜按 dp，Rating 榜按 r）
  // 返回数据对象，由调用方合并进一次 setData，避免切换时先渲染旧数据
  applyLeague(players, mode = this.data.mode) {
    // 每位选手的压缩 history 单独存一份，避免塞进列表 dataset
    this._histMap = {}
    players.forEach((p) => {
      if (p && p.h) this._histMap[String(p.uid)] = p.h
    })
    const isRating = mode === 'rating'
    const key = isRating ? 'r' : 'dp'
    const sorted = players.slice().sort((a, b) => (Number(b[key]) || 0) - (Number(a[key]) || 0))

    // 巅峰三座展示顺序：2 位、1 位、3 位
    const podium = [sorted[1], sorted[0], sorted[2]]
      .map((p, i) => (p ? mapLeaguePlayer(p, i === 0 ? 2 : i === 1 ? 1 : 3) : null))
      .filter(Boolean)
    // 第 4 名之后全部入列，分片渲染（首屏 60 位，上滑继续加载）
    this._fullList = sorted.slice(3).map((p, i) => mapLeaguePlayer(p, i + 4))
    const count = this._renderCount || RENDER_STEP
    const list = this._fullList.slice(0, count)

    // 名次按当前榜单口径在抓取数据中定位
    const myIndex = sorted.findIndex((p) => p.name === me.name)
    const dock = {
      name: me.name,
      initial: me.name.charAt(0),
      avColor: avatarColor(me.name),
      avatar: MOCK_ME_AVATAR,
      dan: me.dan,
      danIcon: danIcon(me.dan),
      rating: me.rating,
      matches: me.matchCount + '半庄',
      rank: myIndex >= 0 ? myIndex + 1 : '--',
      gap: '53.4',
      dp: me.danPoint,
      dpMax: me.danPointMax,
      progress: Math.round((me.danPoint / me.danPointMax) * 1000) / 10,
    }

    return {
      podium,
      list,
      dock,
      empty: false,
      totalCount: sorted.length,
      hasMore: this._fullList.length > list.length,
    }
  },

  // 上滑 / 点击加载更多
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

  // 兜底：抓取数据不可用时使用本地模拟榜单
  buildMock(mode = this.data.mode) {
    const isRating = mode === 'rating'
    const sortKey = isRating ? 'rating' : 'dp'
    const all = [...ranking.podium, ...ranking.list].sort(
      (a, b) => Number(b[sortKey]) - Number(a[sortKey])
    )
    const top = all.slice(0, 3)
    const rest = all.slice(3)

    // 巅峰三座展示顺序：2 位、1 位、3 位
    const podium = [top[1], top[0], top[2]].filter(Boolean).map((p, i) => ({
      ...p,
      rank: i === 0 ? 2 : i === 1 ? 1 : 3,
      initial: p.name.charAt(0),
      avColor: avatarColor(p.name),
      solid: danColor(p.dan),
      isKirin: p.dan === '麒麟位',
      chip: danChip(p.dan),
      danIcon: danIcon(p.dan),
    }))

    const list = rest.map((p, i) => ({
      ...p,
      rank: i + 4,
      initial: p.name.charAt(0),
      avColor: avatarColor(p.name),
      chip: danChip(p.dan),
      danIcon: danIcon(p.dan),
    }))

    const dock = {
      name: me.name,
      initial: me.name.charAt(0),
      avColor: avatarColor(me.name),
      avatar: MOCK_ME_AVATAR,
      dan: me.dan,
      danIcon: danIcon(me.dan),
      rating: me.rating,
      matches: me.matchCount + '半庄',
      rank: all.findIndex((p) => p.name === me.name) + 1 || '--',
      gap: '53.4',
      dp: me.danPoint,
      dpMax: me.danPointMax,
      progress: Math.round((me.danPoint / me.danPointMax) * 1000) / 10,
    }

    return { podium, list, dock, empty: false, hasMore: false, totalCount: podium.length + list.length }
  },

  switchMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (mode === this.data.mode) return
    // 已抓取到榜单则本地重排；未就绪先用本地兜底顶上
    const next = this._leaguePlayers
      ? this.applyLeague(this._leaguePlayers, mode)
      : this.buildMock(mode)
    this.setData({
      mode,
      // 交替动画名，让相同元素的入场动画重新播放
      animName: this.data.animName === 'rankInA' ? 'rankInB' : 'rankInA',
      ...next,
    })
    if (!this._leaguePlayers) this.buildData()
  },

  openPlayer(e) {
    const item = e.currentTarget.dataset.item
    const hist = this._histMap ? this._histMap[String(item.uid)] : null
    const card = this.buildCard(item, hist)
    this.setData({ modal: item, card, modalVisible: true })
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

  // 卡片数据：顺位分布 / 平均顺位 / 四圣兽主题（按最近一场顺位）
  buildCard(item, hist) {
    const ranks = hist && Array.isArray(hist.rank) ? hist.rank.filter((r) => r >= 1 && r <= 4) : []
    const n = ranks.length
    let dist = []
    if (n) {
      const counts = [0, 0, 0, 0]
      ranks.forEach((r) => counts[Math.round(r) - 1]++)
      dist = counts.map((c, i) => ({
        label: RANK_LABELS[i],
        value: Math.round((c / n) * 1000) / 10,
        color: RANK_COLORS[i],
      }))
    }
    const lastRank = n ? Math.round(ranks[n - 1]) : 0
    const beast = BEASTS[lastRank] || BEAST_FALLBACK
    const avg = n ? ranks.reduce((a, b) => a + b, 0) / n : 0

    // 连对 / 避四的最长连续纪录：优先用抓取时按完整 history 算好的值
    let maxTop2 = 0
    let runTop2 = 0
    let maxAvoid4 = 0
    let runNoFour = 0
    ranks.forEach((r) => {
      if (r < 2.5) {
        runTop2++
        maxTop2 = Math.max(maxTop2, runTop2)
      } else {
        runTop2 = 0
      }
      if (r !== 4) {
        runNoFour++
        maxAvoid4 = Math.max(maxAvoid4, runNoFour)
      } else {
        runNoFour = 0
      }
    })
    if (hist && hist.maxTop2 != null) maxTop2 = hist.maxTop2
    if (hist && hist.maxAvoid4 != null) maxAvoid4 = hist.maxAvoid4

    return {
      hasChart: n >= 2,
      histLen: n,
      ranks,
      dist,
      avgRankText:
        avg > 0 ? avg.toFixed(2) : item.avgord && item.avgord !== '—' ? item.avgord : '—',
      slogan: item.slogan || '这个人很懒，还没有签名',
      games: item.games || 0,
      top2rate: item.top2rate || '—',
      maxTop2,
      maxAvoid4,
      beastClass: 'pcard--' + beast.key,
      beastName: beast.name,
      bg: BACKGROUNDS[lastRank] || BACKGROUNDS[1],
      frame: AVATAR_FRAME,
    }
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
