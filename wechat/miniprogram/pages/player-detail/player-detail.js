const { getProfileStore } = require('../../utils/siteProfileCache')
const { playerShare } = require('../../utils/playerShare')
const { buildDetail, fixed } = require('../../utils/sitePlayer')
const { buildPlayerCard } = require('../../utils/playerCard')

const CHARTS = {
  dp: { title: '段位点', field: 'dp', color: '#16a34a', wash: 'rgba(22,163,74,0.20)', note: '段位点会随升降段切换，不是累计 PT。' },
  pt: { title: '累计 PT', field: 'totalPt', color: '#b45309', wash: 'rgba(180,83,9,0.20)', note: '展示官网记录的累计 PT，不在小程序内重新结算。' },
  rating: { title: 'Rating', field: 'rating', color: '#3e7e8e', wash: 'rgba(62,126,142,0.18)', note: '展示官网每局结束后的 Rating。' },
}

Page({
  data: {
    statusBarHeight: 0, navHeight: 48, capsuleSpace: 100,
    progressStage: 0, progressSteps: ['读取官网档案', '整理历史记录', '更新图表数据'],
    loading: true, refreshing: false, ready: false, error: '', notFound: false,
    posterCard: {}, player: {}, archive: {}, averageRank: '—', metrics: [], records: [], distribution: [], distributionTotal: 0,
    historyCount: 0, historyNote: '', matches: [], generatedAt: '', fetchedAt: '',
    chartTab: 'dp', chartTitle: '段位点', chartValue: '—',
    chartNote: CHARTS.dp.note, chartEmpty: true, chartCount: 0, startTime: '', endTime: '',
    avatarFailed: false, danFailed: false,
  },

  onLoad(options = {}) {
    this._uid = String(options.uid == null ? '' : options.uid)
    const app = getApp()
    const status = app.globalData.statusBarHeight || 0
    let navHeight = 48
    let capsuleSpace = 100
    if (wx.getMenuButtonBoundingClientRect && wx.getWindowInfo) {
      const capsule = wx.getMenuButtonBoundingClientRect()
      const win = wx.getWindowInfo()
      if (capsule && capsule.height > 0 && capsule.top >= status) {
        navHeight = capsule.height + 2 * (capsule.top - status)
        capsuleSpace = Math.max(88, win.windowWidth - capsule.left + 8)
      }
    }
    this.setData({ statusBarHeight: status, navHeight, capsuleSpace })
    if (!/^\d{1,12}$/.test(this._uid)) {
      this.setData({ loading: false, error: '无效的选手 UID，请从排行榜重新进入。', notFound: true })
      return
    }
    this.loadProfile()
  },

  async loadProfile(refresh = false) {
    if (this._destroyed || !/^\d{1,12}$/.test(this._uid || '')) return
    if (this._loading) return
    this._loading = true
    const requestId = (this._requestId || 0) + 1
    this._requestId = requestId
    this.setData({ loading: !this.data.ready, refreshing: this.data.ready, error: '', notFound: false, progressStage: 0 })
    try {
      const store = getProfileStore(wx)
      if (!refresh && !this.data.ready) {
        const cached = store.read(this._uid)
        if (cached) {
          this.applyProfile(cached.result)
          this.setData({ loading: false, refreshing: !cached.fresh })
          if (cached.fresh) return
        }
      }
      const result = await store.fetch(this._uid, refresh)
      if (this._destroyed || this._requestId !== requestId) return
      this.applyProfile(result)
    } catch (error) {
      if (this._destroyed || this._requestId !== requestId) return
      const message = error.errMsg || error.message || ''
      this.setData({
        error: /FUNCTION_NOT_FOUND|找不到云函数|-501000/.test(message)
          ? '详情服务尚未部署，请先部署 siteProfile 云函数。'
          : (error.message || '网络暂时不可用，请稍后重试。'),
        notFound: error.code === 'NOT_FOUND',
        ...(error.code === 'NOT_FOUND' ? { ready: false } : {}),
      })
    } finally {
      if (!this._destroyed && this._requestId === requestId) {
        this._loading = false
        this.setData({ loading: false, refreshing: false })
        if (wx.stopPullDownRefresh) wx.stopPullDownRefresh()
      }
    }
  },

  applyProfile(result) {
    this.setData({ progressStage: 1 })
    const detail = buildDetail(result.profile)
    this._history = detail.history
    const posterCard = buildPlayerCard({
      ...detail.player, slogan: result.profile.slogan,
      avgord: detail.averageRank, top2rate: detail.metrics.find(m => m.label === '连对率').value,
    }, {
      rank: detail.history.slice(-20).map(h => h.rank).filter(r => r != null),
      maxTop2: result.profile.max_streak_top2, maxAvoid4: result.profile.max_streak_avoid_four,
    })
    delete detail.history
    this.setData({
      ...detail, posterCard, progressStage: 2, ready: true, generatedAt: result.generated_at || '官网未提供',
      fetchedAt: this.formatFetchTime(result.fetchedAt), avatarFailed: false, danFailed: false,
    })
    this.updateChart()
  },

  formatFetchTime(value) {
    const date = new Date(Number(value))
    if (!value || !Number.isFinite(date.getTime())) return '—'
    // 官网时间为东八区；读取时间也明确以东八区显示，不依赖手机时区。
    const d = new Date(date.getTime() + 8 * 3600 * 1000)
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  },

  onStateAction() { return this.data.notFound ? this.goBack() : this.retry() },
  onPosterGenerated(e) { this._poster = e.detail },
  onShareAppMessage() { return playerShare(this.data.ready ? this.data.player : null, this._poster) },

  retry() { return this.loadProfile(true) },
  onPullDownRefresh() {
    if (this._loading || !/^\d{1,12}$/.test(this._uid || '')) {
      wx.stopPullDownRefresh()
      return
    }
    return this.loadProfile(true)
  },
  onResize() { if (this.data.ready) this.queueDraw() },
  onShow() {
    this._hidden = false
    if (this.data.ready) this.queueDraw()
  },
  onHide() {
    this._hidden = true
    clearTimeout(this._drawTimer)
    this.cancelChartAnimation()
  },
  onUnload() {
    this._destroyed = true
    this._requestId = (this._requestId || 0) + 1
    clearTimeout(this._drawTimer)
    this.cancelChartAnimation()
  },
  onAvatarError() { this.setData({ avatarFailed: true }) },
  onDanError() { this.setData({ danFailed: true }) },
  goBack() {
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/ranking/ranking' }) })
  },

  switchChart(e) {
    const tab = e.currentTarget.dataset.tab
    if (!CHARTS[tab] || tab === this.data.chartTab) return
    this.setData({ chartTab: tab })
    this.updateChart()
  },
  updateChart() {
    this.cancelChartAnimation()
    const chart = CHARTS[this.data.chartTab]
    const history = this._history || []
    // 趋势固定展示这位选手的全部官网历史，不截取最近 20 局。
    const values = history.map((h) => h[chart.field])
    const valid = values.filter((v) => v != null)
    this._chartValues = values
    this.setData({
      chartTitle: chart.title, chartValue: valid.length ? fixed(valid[valid.length - 1]) : '—',
      chartNote: chart.note, chartEmpty: !valid.length, chartCount: history.length,
      startTime: history.length ? history[0].time.slice(0, 10) : '',
      endTime: history.length ? history[history.length - 1].time.slice(0, 10) : '',
    }, () => this.queueDraw())
  },
  queueDraw() {
    clearTimeout(this._drawTimer)
    this.cancelChartAnimation()
    if (this._destroyed || this._hidden) return
    this._drawTimer = setTimeout(() => {
      this.drawChart()
      this.drawDistribution()
    }, 50)
  },
  // 沿用个人档案的环形分布布局，并列顺位保留独立扇区。
  drawDistribution() {
    if (this._destroyed || !this.data.distributionTotal) return
    wx.createSelectorQuery().in(this).select('#detailDistribution')
      .fields({ node: true, size: true }).exec((res) => {
        if (this._destroyed || !this.data.distributionTotal || !res || !res[0] || !res[0].node || !res[0].width) return
        const { node: canvas, width, height } = res[0]
        const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        const dpr = Math.min(3, info.pixelRatio || 2)
        canvas.width = width * dpr
        canvas.height = height * dpr
        const ctx = canvas.getContext('2d')
        ctx.scale(dpr, dpr)
        const size = Math.min(width, height)
        const lineWidth = size * 0.16
        const radius = (size - lineWidth) / 2 - 1
        let start = -Math.PI / 2
        this.data.distribution.forEach((row) => {
          if (!row.count) return
          const angle = row.count / this.data.distributionTotal * Math.PI * 2
          // 极小扇区不能因固定间隙变成反向圆弧。
          const gap = Math.min(0.018, angle * 0.15)
          ctx.beginPath()
          ctx.arc(width / 2, height / 2, radius, start + gap, start + angle - gap)
          ctx.strokeStyle = row.color
          ctx.lineWidth = lineWidth
          ctx.stroke()
          start += angle
        })
      })
  },
  cancelChartAnimation() {
    // 同时作废尚未返回的 selectorQuery，防止旧图覆盖新图。
    this._chartToken = (this._chartToken || 0) + 1
    const frame = this._chartFrame
    this._chartFrame = null
    if (!frame) return
    if (frame.timeout) clearTimeout(frame.id)
    else if (typeof frame.canvas.cancelAnimationFrame === 'function') frame.canvas.cancelAnimationFrame(frame.id)
  },
  drawChart(animate = true) {
    this.cancelChartAnimation()
    if (this._destroyed || this._hidden || this.data.chartEmpty) return
    const token = this._chartToken
    const values = (this._chartValues || []).slice()
    const chart = CHARTS[this.data.chartTab] || CHARTS.dp
    const active = () => !this._destroyed && !this._hidden && this._chartToken === token
    wx.createSelectorQuery().in(this).select('#detailTrend')
      .fields({ node: true, size: true }).exec((res) => {
        if (!active() || this.data.chartEmpty || !res || !res[0] || !res[0].node || !res[0].width || !res[0].height) return
        const { node: canvas, width: w, height: h } = res[0]
        const valid = values.filter((v) => v != null)
        if (!valid.length) return
        const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        const dpr = Math.min(3, info.pixelRatio || 2)
        canvas.width = w * dpr
        canvas.height = h * dpr
        const ctx = canvas.getContext('2d')
        ctx.scale(dpr, dpr)
        const pad = { left: 46, right: 12, top: 18, bottom: 18 }
        const plotW = w - pad.left - pad.right
        const plotH = h - pad.top - pad.bottom
        if (plotW <= 0 || plotH <= 0) return
        const rawMin = Math.min(...valid)
        const rawMax = Math.max(...valid)
        const margin = (rawMax - rawMin) * 0.12 || Math.max(1, Math.abs(rawMax) * 0.05)
        const min = rawMin - margin
        const max = rawMax + margin
        // 不改变官网数值；负数、缺口和单点都保留。
        const segments = []
        let segment = null
        values.forEach((value, i) => {
          if (value == null) { segment = null; return }
          if (!segment) { segment = []; segments.push(segment) }
          segment.push({
            index: i,
            x: pad.left + (values.length === 1 ? plotW / 2 : i / (values.length - 1) * plotW),
            y: pad.top + (max - value) / (max - min) * plotH,
          })
        })
        let gradient = null
        if (chart.wash) {
          gradient = ctx.createLinearGradient(0, pad.top, 0, h - pad.bottom)
          gradient.addColorStop(0, chart.wash)
          gradient.addColorStop(1, 'rgba(0,0,0,0)')
        }
        const paint = (progress) => {
          ctx.clearRect(0, 0, w, h)
          ctx.font = '10px sans-serif'
          ctx.textAlign = 'right'
          ctx.textBaseline = 'middle'
          for (let i = 0; i <= 3; i++) {
            const y = pad.top + plotH * i / 3
            ctx.beginPath()
            ctx.strokeStyle = '#e5e7eb'
            ctx.lineWidth = 1
            ctx.moveTo(pad.left, y)
            ctx.lineTo(w - pad.right, y)
            ctx.stroke()
            ctx.fillStyle = '#9ca3af'
            ctx.fillText((max - (max - min) * i / 3).toFixed(0), pad.left - 7, y)
          }
          const shown = progress * Math.max(0, values.length - 1)
          segments.forEach((points) => {
            const visible = points.filter((p) => p.index <= shown)
            if (!visible.length) return
            const next = points[visible.length]
            const last = visible[visible.length - 1]
            if (next && shown > last.index) {
              const fraction = (shown - last.index) / (next.index - last.index)
              visible.push({ x: last.x + (next.x - last.x) * fraction, y: last.y + (next.y - last.y) * fraction })
            }
            const head = visible[visible.length - 1]
            if (gradient && visible.length > 1) {
              ctx.beginPath()
              ctx.moveTo(visible[0].x, visible[0].y)
              visible.slice(1).forEach((p) => ctx.lineTo(p.x, p.y))
              ctx.lineTo(head.x, h - pad.bottom)
              ctx.lineTo(visible[0].x, h - pad.bottom)
              ctx.closePath()
              ctx.fillStyle = gradient
              ctx.fill()
            }
            ctx.strokeStyle = chart.color
            ctx.lineWidth = 2
            ctx.lineJoin = 'round'
            ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(visible[0].x, visible[0].y)
            visible.slice(1).forEach((p) => ctx.lineTo(p.x, p.y))
            ctx.stroke()
            // 起点和动画头部，缺口之间不连线。
            const dots = visible.length === 1 ? [head] : [visible[0], head]
            dots.forEach((p) => {
              ctx.beginPath()
              ctx.fillStyle = chart.color
              ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2)
              ctx.fill()
            })
          })
        }
        if (!animate) { paint(1); return }
        const start = Date.now()
        const duration = 500
        const schedule = () => {
          if (typeof canvas.requestAnimationFrame === 'function') {
            this._chartFrame = { canvas, id: canvas.requestAnimationFrame(frame), timeout: false }
          } else {
            this._chartFrame = { id: setTimeout(frame, 16), timeout: true }
          }
        }
        const frame = () => {
          if (!active()) return
          this._chartFrame = null
          const t = Math.min(1, Math.max(0, (Date.now() - start) / duration))
          paint(1 - Math.pow(1 - t, 3))
          if (t < 1) schedule()
        }
        paint(0)
        schedule()
      })
  },
})
