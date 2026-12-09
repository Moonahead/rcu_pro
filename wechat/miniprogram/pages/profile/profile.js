const { avatarColor, mockProfile, danIcon } = require('../../utils/data')
const demoSnapshot = require('../../utils/demoSnapshot')

// PT 走势折线点（模拟模式使用；真实走势二期接 matches 聚合）
const PT_POINTS = [
  [20, 135], [30, 120], [40, 128], [50, 110], [60, 118], [70, 85], [80, 95], [90, 70],
  [100, 80], [110, 58], [120, 72], [130, 50], [140, 68], [150, 48], [160, 55], [170, 38],
  [180, 50], [190, 35], [205, 45], [220, 30], [235, 52], [250, 40], [265, 58], [280, 32],
  [295, 48], [305, 28],
]

// ===== 模拟模式：站点玩家档案（fetchRanking 同步的 profile_<uid> 文档） =====
const DEMO_UID = '22226'

function pctOf(v) {
  return ((Number(v) || 0) * 100).toFixed(1) + '%'
}

function signed(v) {
  const n = Number(v) || 0
  return (n >= 0 ? '+' : '') + n.toFixed(1)
}

function fmtNum(v) {
  return Number(v || 0).toLocaleString('en-US')
}

// 站点 players.json 单条 → 档案页展示字段
function mapLeagueProfile(p) {
  const hist = Array.isArray(p.history) ? p.history : []
  const name = p.name || '雀友'
  const danPointMax = p.dp_max || 120
  const danPoint = Number(p.dp) || 0
  const rating = p.r != null ? Number(p.r) : 1500
  const peakR = hist.length ? Math.max(...hist.map((h) => Number(h.r) || 0)) : rating
  const matchCount = p.games || hist.length || 0
  return {
    name,
    id: '#' + (p.uid || '00000'),
    dan: p.level || '新人',
    danPoint,
    danPointMax,
    rating: rating.toFixed(1),
    matchCount,
    bio: p.slogan || '这个人很懒，还没有签名',
    peakRating: peakR ? peakR.toFixed(1) : '—',
    avgOrder: p.avg_rank ? Number(p.avg_rank).toFixed(2) : '—',
    initial: name.charAt(0),
    avColor: avatarColor(name),
    avatar: p.avatarUrl || '',
    danIcon: danIcon(p.level || '新人'),
    progress: danPointMax > 0 ? Math.round((danPoint / danPointMax) * 1000) / 10 : 0,
    gap: Math.max(0, danPointMax - danPoint).toFixed(1),
  }
}

function buildLeagueStats(p) {
  const games = p.games || 0
  const topCount = Math.round((Number(p.first_rate) || 0) * games)
  const top2Count = Math.round((Number(p.top2_rate) || 0) * games)
  return [
    { label: '对局数', value: String(games), unit: '半庄', note: '全部历史常规对局', tone: '' },
    { label: '平均顺位', value: p.avg_rank ? Number(p.avg_rank).toFixed(2) : '—', unit: '', note: '四麻期望稳定段位', tone: 'green' },
    { label: '一位率 (TOP)', value: pctOf(p.first_rate), unit: '', note: '共 ' + topCount + ' 回一位', tone: 'orange' },
    { label: '连对率 (1/2位)', value: pctOf(p.top2_rate), unit: '', note: '共 ' + top2Count + ' 回连对', tone: 'blue' },
    { label: '有效对局率', value: pctOf(p.valid_rate), unit: '', note: '计入有效对局', tone: 'emerald' },
    { label: '最高段位', value: p.peak_level || p.level || '新人', unit: '', note: '峰值 ' + (p.peak_dp || 0) + ' pt', tone: 'orange' },
  ]
}

// 由 history 的顺位统计顺位分布
function buildLeagueDistribution(hist) {
  const counts = [0, 0, 0, 0]
  hist.forEach((h) => {
    const r = Math.round(Number(h.rank) || 0)
    if (r >= 1 && r <= 4) counts[r - 1]++
  })
  const total = counts.reduce((a, b) => a + b, 0) || 1
  const pct = (i) => Math.round((counts[i] / total) * 1000) / 10
  return [
    { label: '一位', value: pct(0), color: '#d97706' },
    { label: '二位', value: pct(1), color: '#0284c7' },
    { label: '三位', value: pct(2), color: '#64748b' },
    { label: '四位 (拉闸)', value: pct(3), color: '#dc2626' },
  ]
}

// 最近对局：优先用站点月度 matches，缺失时用 history 兜底
function buildLeagueMatches(recent, hist) {
  const fmtDp = (dp, cap) => {
    const n = Number(dp) || 0
    return (cap > 0 ? Math.min(n, cap) : n).toFixed(1)
  }
  if (recent && recent.length) {
    return recent.map((m) => ({
      time: String(m.time || '').slice(5, 16),
      score: m.score != null ? fmtNum(m.score) : '—',
      rank: Math.round(Number(m.rank) || 0),
      pt: signed(m.pt),
      dp: fmtDp(m.dp, m.dpMax),
    }))
  }
  return hist
    .slice(-20)
    .reverse()
    .map((h) => ({
      time: String(h.t || '').slice(5, 16),
      score: '—',
      rank: Math.round(Number(h.rank) || 0),
      pt: signed(h.pt),
      dp: fmtDp(h.dp, 0),
    }))
}

// 三条曲线：段位点 / 累计PT / Rating
function buildLeagueSeries(hist) {
  return {
    dp: hist.map((h) => Math.max(0, Number(h.dp) || 0)),
    pt: hist.map((h) => Number(h.total_pt) || 0),
    rating: hist.map((h) => Number(h.r) || 0),
  }
}

// 按段位区间取最近 3 段作为图表标记（与站点一致）
function buildLeagueMarkers(hist) {
  if (!hist.length) return { markers: [], mid: 1 }
  const names = []
  let start = 0
  for (let i = 1; i < hist.length; i++) {
    if (hist[i].lv !== hist[i - 1].lv) {
      names.push(hist[start].lv_name || '')
      start = i
    }
  }
  names.push(hist[start].lv_name || '')
  const tail = names.slice(-3).map((n, i, arr) => ({
    name: i === arr.length - 1 ? n + ' (当前)' : n + '区',
    on: i === arr.length - 1,
  }))
  return { markers: tail, mid: Math.max(1, Math.round(hist.length / 2)) }
}

// 图表标题旁的数字与副标题随指标切换
function chartText(tab, p) {
  if (tab === 'pt') {
    return {
      chip: Number(p.total_pt || 0).toFixed(1) + ' pt',
      sub: '历史累计 ' + signed(p.total_pt) + ' PT',
    }
  }
  if (tab === 'rating') {
    return { chip: 'R ' + Number(p.r || 0).toFixed(1), sub: 'RATING HISTORY' }
  }
  return {
    chip: Number(p.dp || 0).toFixed(1) + ' DP',
    sub: (p.level || '') + ' · 段位点 ' + Number(p.dp || 0).toFixed(1) + ' / ' + (p.dp_max || 0),
  }
}

// 把玩家档案映射为档案页展示字段（真实模式）
function formatPlayer(p) {
  const name = p.name || '雀友'
  const danPointMax = p.danPointMax || 120
  const danPoint = p.danPoint || 0
  const progress = danPointMax > 0 ? Math.round((danPoint / danPointMax) * 1000) / 10 : 0
  const gap = Math.max(0, danPointMax - danPoint).toFixed(1)
  const rating = p.rating != null ? Number(p.rating) : 1500
  const matches = p.matches || 0
  return {
    name,
    id: '#' + (p.uid || '00000'),
    dan: p.dan || '新人',
    danPoint,
    danPointMax,
    rating: rating.toFixed(1),
    matchCount: matches,
    bio: p.bio || '这个人很懒，还没有签名',
    peakRating: p.peakRating != null ? p.peakRating : (matches > 0 ? rating.toFixed(1) : '—'),
    avgOrder: p.avgRank ? Number(p.avgRank).toFixed(2) : '—',
    initial: name.charAt(0),
    avColor: avatarColor(name),
    avatar: p.avatar || '',
    danIcon: danIcon(p.dan || '新人'),
    progress,
    gap,
  }
}

// 六宫格统计：基于档案字段计算，缺失项占位（真实模式）
function buildStats(p) {
  const pct = (n) => ((n || 0) * 100).toFixed(1) + '%'
  const dan = p.dan || '新人'
  return [
    { label: '对局数', value: String(p.matches || 0), unit: '半庄', note: '全部历史常规对局', tone: '' },
    { label: '平均顺位', value: p.avgRank ? Number(p.avgRank).toFixed(2) : '—', unit: '', note: '四麻期望稳定段位', tone: 'green' },
    { label: '一位率 (TOP)', value: pct(p.topRate), unit: '', note: '一位次数占比', tone: 'orange' },
    { label: '连对率 (1/2位)', value: pct(p.top2Rate), unit: '', note: '一位+二位占比', tone: 'blue' },
    { label: '有效对局率', value: pct(p.validRate), unit: '', note: '计入有效对局', tone: 'emerald' },
    { label: '最高段位', value: p.peakDan || dan, unit: '', note: '历史峰值段位', tone: 'orange' },
  ]
}

Page({
  data: {
    statusBarHeight: 0,
    // ready=false 时既不显示登录卡也不显示内容，等登录态/模拟数据就绪后再渲染
    ready: false,
    progressActive: true, progressStage: 0,
    progressSteps: ['读取登录状态', '读取个人战绩', '整理档案'],
    profileLoadError: '',
    loggedIn: false,
    hasMatches: false,
    player: {},
    avatarFailed: false,
    danFailed: false,
    stats: [],
    matches: [],
    distribution: [],
    extremes: [],
    chartTab: 'dp',
    chartChip: '',
    chartSub: '',
    chartMarkers: [],
    chartMid: 1,
    avoidFourRate: '—',
    dataUpdatedAt: '—',
    // 真实模式下没有对局/战绩聚合不可用时，图表区显示占位而不是假曲线
    chartEmpty: true,
  },

  // 共用档案模板的图片降级只影响显示，不修改远端选手资料。
  onAvatarError() { this.setData({ avatarFailed: true }) },
  onDanError() { this.setData({ danFailed: true }) },

  onLoad() {
    const app = getApp()
    const cached = app.globalData.player
    // 用当前登录态初始化，避免已登录时先闪一帧「去登录」
    this.setData({
      statusBarHeight: app.globalData.statusBarHeight || 0,
      loggedIn: !!cached,
    })
    if (cached && !app.getSimulateMode()) this.applyPlayer(cached)
  },

  async onShow() {
    this._destroyed = false
    const requestId = (this._profileRequestId || 0) + 1
    this._profileRequestId = requestId
    const app = getApp()
    this.setData({ progressActive: true, progressStage: 0, profileLoadError: '',
      progressSteps: app.getSimulateMode() ? ['读取档案快照', '整理档案'] : ['读取登录状态', '读取个人战绩', '整理档案'] })
    try {
      if (app.getSimulateMode()) {
        await this.applyMock(requestId)
      } else {
        if (!app.globalData.player && app._loginPromise) await app._loginPromise
        if (!this.isCurrentProfileRequest(requestId)) return
        if (app.getSimulateMode()) {
          this.setData({ progressSteps: ['读取档案快照', '整理档案'] })
          await this.applyMock(requestId)
        } else if (app.globalData.player) {
          if (this._usingDemoProfile || !this.data.ready || this.data.player.id !== '#' + app.globalData.player.uid) this.applyPlayer(app.globalData.player)
          this.setData({ progressStage: 1 })
          await this.loadRealHistory(requestId)
        } else {
          this.setData({ loggedIn: false, ready: true })
        }
      }
    } catch (error) {
      if (!this.isCurrentProfileRequest(requestId)) return
      const raw = (error && (error.errMsg || error.message)) || ''
      this.setData({ ready: true, profileLoadError: /FUNCTION_NOT_FOUND|找不到云函数|-501000/.test(raw)
        ? '请先部署 profileStats 云函数，再读取个人战绩。' : '档案读取失败，已保留现有资料，请重试。' })
    } finally {
      if (this.isCurrentProfileRequest(requestId)) this.setData({ progressActive: false })
    }
  },

  isCurrentProfileRequest(requestId) {
    return !this._destroyed && requestId === this._profileRequestId
  },

  onUnload() {
    this._destroyed = true
    this._profileRequestId = (this._profileRequestId || 0) + 1
    clearTimeout(this._archiveDrawTimer)
  },

  // 真实模式只读取当前登录用户的已有战绩；失败时保留资料并结束进度。
  async loadRealHistory(requestId) {
    const { result } = await wx.cloud.callFunction({ name: 'profileStats' })
    if (!this.isCurrentProfileRequest(requestId)) return
    if (!result || !result.ok) throw new Error((result && result.msg) || '个人战绩暂时无法读取')
    this.setData({ progressStage: 2 })
    const hist = result.profile && result.profile.history
    if (Array.isArray(hist) && hist.length) this.buildFromLeagueData(result)
  },

  applyPlayer(player) {
    this._usingDemoProfile = false
    this._raw = null
    this._series = null
    this._staticMock = false
    this.setData({
      ready: true,
      loggedIn: true,
      hasMatches: (player.matches || 0) > 0,
      player: formatPlayer(player), avatarFailed: false, danFailed: false,
      stats: buildStats(player),
      matches: [],
      distribution: [],
      extremes: [],
      chartChip: '',
      chartSub: '',
      chartMarkers: [],
      chartMid: 1,
      avoidFourRate: '—',
      dataUpdatedAt: '—',
      chartEmpty: true,
    })
  },

  // 用「站点档案文档」结构渲染整页（云端 profile_<uid> 与本地快照共用）
  buildFromLeagueData(data) {
    const p = data && data.profile
    if (!p) return false
    const hist = Array.isArray(p.history) ? p.history : []
    const dist = buildLeagueDistribution(hist)
    const markers = buildLeagueMarkers(hist)
    this._raw = p
    this._series = buildLeagueSeries(hist)
    this._staticMock = false
    this.setData({
      ready: true,
      loggedIn: true,
      hasMatches: (p.games || 0) > 0,
      chartEmpty: !hist.length,
      chartTab: 'dp',
      chartChip: chartText('dp', p).chip,
      chartSub: chartText('dp', p).sub,
      chartMarkers: markers.markers,
      chartMid: markers.mid,
      avoidFourRate: dist[3] ? (100 - dist[3].value).toFixed(1) : '—',
      dataUpdatedAt: data.generated_at || '',
      player: mapLeagueProfile(p), avatarFailed: false, danFailed: false,
      stats: buildLeagueStats(p),
      matches: buildLeagueMatches(data.recent, hist),
      distribution: dist,
      extremes: [
        { label: '最高得点', value: fmtNum(p.best_score) },
        { label: '平均得点', value: fmtNum(p.avg_score) },
        { label: '当前连对', value: (p.streak_top2 || 0) + ' 局' },
      ],
    })
    clearTimeout(this._archiveDrawTimer)
    this._archiveDrawTimer = setTimeout(() => {
      if (this._destroyed) return
      this.drawPtChart()
      this.drawDonut()
    }, 100)
    return true
  },

  // 模拟模式：优先云端同步文档，缺失时用本地站点快照
  async applyMock(requestId) {
    let data
    try {
      const response = await wx.cloud.database().collection('league_ranking').doc('profile_' + DEMO_UID).get()
      data = response.data
    } catch (_) {
      // 模拟模式已有的本地快照兜底；不用于公开选手档案。
    }
    if (!this.isCurrentProfileRequest(requestId)) return
    this._usingDemoProfile = true
    this.setData({ progressStage: 1 })
    if (!this.buildFromLeagueData(data)) this.buildFromSnapshot()
  },

  buildFromSnapshot() {
    if (!this.buildFromLeagueData(demoSnapshot)) this.applyLocalMock()
  },

  // 站点档案不可用时：回退本地静态模拟
  applyLocalMock() {
    const mock = mockProfile()
    this._raw = null
    this._series = null
    // 本地模拟才允许画静态演示曲线
    this._staticMock = true
    this.setData({
      ready: true,
      loggedIn: true,
      hasMatches: true,
      chartEmpty: false,
      chartTab: 'dp',
      chartChip: '386.6 pt',
      chartSub: '从初段至三段累积变化',
      chartMarkers: [
        { name: '初段区', on: false },
        { name: '二段区', on: false },
        { name: '三段 (当前)', on: true },
      ],
      chartMid: 60,
      avoidFourRate: '78.7',
      dataUpdatedAt: '—',
      player: mock.player,
      stats: mock.stats,
      matches: mock.matches,
      distribution: mock.distribution,
      extremes: mock.extremes,
    })
    clearTimeout(this._archiveDrawTimer)
    this._archiveDrawTimer = setTimeout(() => {
      if (this._destroyed) return
      this.drawPtChart()
      this.drawDonut()
    }, 100)
  },

  drawPtChart() {
    const query = wx.createSelectorQuery()
    query.select('#ptChart').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0]) return
      const canvas = res[0].node
      const ctx = canvas.getContext('2d')
      const dpr = wx.getSystemInfoSync().pixelRatio || 2
      const w = res[0].width
      const h = res[0].height
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.scale(dpr, dpr)

      const tab = this.data.chartTab
      const raw = this._series ? this._series[tab] : null
      if (!raw || !raw.length) {
        // 本地模拟才画演示曲线；真实模式无数据时保持空白（由 chartEmpty 占位提示）
        if (this._staticMock) this.drawStaticChart(ctx, w, h)
        else ctx.clearRect(0, 0, w, h)
        return
      }
      // 只有一场对局时复制成两点，画水平线，避免落回模拟曲线
      const series = raw.length === 1 ? [raw[0], raw[0]] : raw

      const padTop = 14
      const padBottom = 14
      const innerH = h - padTop - padBottom
      const min = Math.min(...series)
      const max = Math.max(...series)
      const span = max - min || 1
      const pts = series.map((v, i) => [
        (i / (series.length - 1)) * w,
        padTop + (1 - (v - min) / span) * innerH,
      ])

      const color = tab === 'pt' ? '#b45309' : tab === 'rating' ? '#3e7e8e' : '#16a34a'
      const wash =
        tab === 'pt'
          ? 'rgba(180,83,9,0.20)'
          : tab === 'rating'
          ? 'rgba(62,126,142,0.18)'
          : 'rgba(22,163,74,0.20)'
      const grad = ctx.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0, wash)
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      const yLabels = [0, 1, 2, 3].map((i) => String(Math.round(max - (i / 3) * span)))

      // 逐帧绘制：progress 0 → 1，曲线从左往右生长
      const paint = (progress) => {
        ctx.clearRect(0, 0, w, h)

        // 横向网格
        ctx.strokeStyle = '#e5e7eb'
        ctx.lineWidth = 1
        ctx.setLineDash([3, 3])
        for (let i = 0; i <= 3; i++) {
          const y = padTop + (i / 3) * innerH
          ctx.beginPath()
          ctx.moveTo(0, y)
          ctx.lineTo(w, y)
          ctx.stroke()
        }
        ctx.setLineDash([])

        // y 轴刻度
        ctx.fillStyle = '#9ca3af'
        ctx.font = '8px monospace'
        yLabels.forEach((label, i) => {
          ctx.fillText(label, 4, padTop + (i / 3) * innerH - 2)
        })

        const shown = progress * (pts.length - 1)
        const idx = Math.min(pts.length - 1, Math.floor(shown))
        const frac = shown - idx
        let headX = pts[idx][0]
        let headY = pts[idx][1]
        if (idx < pts.length - 1) {
          const next = pts[idx + 1]
          headX += (next[0] - pts[idx][0]) * frac
          headY += (next[1] - pts[idx][1]) * frac
        }

        // 面积填充
        ctx.beginPath()
        ctx.moveTo(pts[0][0], pts[0][1])
        for (let i = 1; i <= idx; i++) ctx.lineTo(pts[i][0], pts[i][1])
        ctx.lineTo(headX, headY)
        ctx.lineTo(headX, h - padBottom)
        ctx.lineTo(pts[0][0], h - padBottom)
        ctx.closePath()
        ctx.fillStyle = grad
        ctx.fill()

        // 折线
        ctx.beginPath()
        ctx.moveTo(pts[0][0], pts[0][1])
        for (let i = 1; i <= idx; i++) ctx.lineTo(pts[i][0], pts[i][1])
        ctx.lineTo(headX, headY)
        ctx.strokeStyle = color
        ctx.lineWidth = 2.2
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        ctx.stroke()

        // 当前点（跟随动画头部）
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(headX, headY, 3, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = color
        ctx.lineWidth = 2.2
        ctx.stroke()
      }

      // 新的绘制会作废旧动画
      const token = (this._chartToken || 0) + 1
      this._chartToken = token
      const raf =
        typeof canvas.requestAnimationFrame === 'function'
          ? (fn) => canvas.requestAnimationFrame(fn)
          : (fn) => setTimeout(fn, 16)

      const duration = 460
      const start = Date.now()
      const frame = () => {
        if (this._chartToken !== token) return
        const t = Math.min(1, (Date.now() - start) / duration)
        // easeOutCubic
        const eased = 1 - Math.pow(1 - t, 3)
        paint(eased)
        if (t < 1) raf(frame)
      }

      paint(0)
      raf(frame)
    })
  },

  // 静态兜底曲线（站点档案不可用时的本地模拟）
  drawStaticChart(ctx, w, h) {
    const sx = w / 320
    const sy = h / 150

    ctx.strokeStyle = '#e5e7eb'
    ctx.lineWidth = 1
    ctx.setLineDash([3, 3])
    ;[15, 55, 95, 145].forEach((y) => {
      ctx.beginPath()
      ctx.moveTo(0, y * sy)
      ctx.lineTo(w, y * sy)
      ctx.stroke()
    })
    ctx.setLineDash([])

    ctx.fillStyle = '#9ca3af'
    ctx.font = '8px monospace'
    ;[['600', 15], ['400', 55], ['200', 95], ['0', 145]].forEach(([label, y]) => {
      ctx.fillText(label, 5, y * sy - 2)
    })

    const grad = ctx.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, 'rgba(30,107,87,0.25)')
    grad.addColorStop(1, 'rgba(30,107,87,0.01)')

    const pts = PT_POINTS.map(([x, y]) => [x * sx, y * sy])

    ctx.beginPath()
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
    ctx.lineTo(pts[pts.length - 1][0], 145 * sy)
    ctx.lineTo(pts[0][0], 145 * sy)
    ctx.closePath()
    ctx.fillStyle = grad
    ctx.fill()

    ctx.beginPath()
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
    ctx.strokeStyle = '#14170f'
    ctx.lineWidth = 2.2
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.stroke()

    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(pts[pts.length - 1][0], pts[pts.length - 1][1], 3, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#14170f'
    ctx.lineWidth = 2.2
    ctx.stroke()
  },

  drawDonut() {
    const query = wx.createSelectorQuery()
    query.select('#donut').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0]) return
      const canvas = res[0].node
      const ctx = canvas.getContext('2d')
      const dpr = wx.getSystemInfoSync().pixelRatio || 2
      const size = res[0].width
      canvas.width = size * dpr
      canvas.height = size * dpr
      ctx.scale(dpr, dpr)

      const cx = size / 2
      const cy = size / 2
      const lw = size * 0.135
      // 半径要扣掉线宽的一半 + 安全边距，否则圆环外缘会被画布裁切
      const r = size / 2 - lw / 2 - Math.max(2, size * 0.02)

      // 背景环
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.strokeStyle = '#f1f5f9'
      ctx.lineWidth = lw
      ctx.stroke()

      // 各段
      const total = this.data.distribution.reduce((a, s) => a + s.value, 0)
      if (!total) return
      let start = -Math.PI / 2
      this.data.distribution.forEach((seg) => {
        const angle = (seg.value / total) * Math.PI * 2
        ctx.beginPath()
        ctx.arc(cx, cy, r, start, start + angle)
        ctx.strokeStyle = seg.color
        ctx.lineWidth = lw
        ctx.stroke()
        start += angle
      })
    })
  },

  switchChart(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab === this.data.chartTab) return
    const p = this._raw
    const text = p ? chartText(tab, p) : null
    this.setData({
      chartTab: tab,
      chartChip: text ? text.chip : this.data.chartChip,
      chartSub: text ? text.sub : this.data.chartSub,
    })
    this.drawPtChart()
  },

  tapAction(e) {
    wx.showToast({ title: e.currentTarget.dataset.name + ' · 功能完善中', icon: 'none' })
  },

  goLogin() {
    wx.switchTab({ url: '/pages/me/me' })
  },

  goBack() {
    wx.navigateBack()
  },
})
