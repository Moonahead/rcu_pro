const { avatarColor, mockProfile, nextDan, danIcon } = require('../../utils/data')

// 把云函数返回的玩家档案映射为页面展示字段
function formatPlayer(p = {}) {
  const name = p.name || '雀友'
  const danPointMax = Number(p.danPointMax) > 0 ? Number(p.danPointMax) : 120
  const danPoint = Number.isFinite(Number(p.danPoint)) ? Number(p.danPoint) : 0
  const progress = Math.max(0, Math.min(100, Math.round((danPoint / danPointMax) * 1000) / 10))
  const gap = Math.max(0, danPointMax - danPoint).toFixed(1)
  const rating = p.rating != null && Number.isFinite(Number(p.rating)) ? Number(p.rating) : 1500
  const delta = p.ratingDelta != null ? Number(String(p.ratingDelta).replace(/^\+/, '')) : null
  const ratingDeltaDisplay = delta == null || !Number.isFinite(delta)
    ? '暂无变化'
    : (delta > 0 ? '▲ +' : delta < 0 ? '▼ ' : '') + Math.abs(delta).toFixed(1)
  const matchCount = Number(p.matches) || 0
  return {
    name,
    id: '#' + (p.uid || '00000'),
    dan: p.dan || '新人',
    danPoint: danPoint.toFixed(1),
    danPointMax: danPointMax.toFixed(0),
    rating: rating.toFixed(1),
    ratingDeltaDisplay,
    ratingDeltaTone: delta == null || !Number.isFinite(delta) ? 'delta-neutral' : delta < 0 ? 'delta-down' : 'delta-up',
    matchCount,
    qualified: matchCount >= 30,
    bio: p.bio || '这个人很懒，还没有签名',
    initial: name.charAt(0),
    avColor: avatarColor(name),
    avatar: p.avatar || '',
    progress,
    gap,
    nextDan: p.nextDan || nextDan(p.dan || '新人'),
    danIcon: danIcon(p.dan || '新人'),
  }
}

// 遥测四格，基于真实统计字段
function buildTelemetry(p = {}) {
  const has = (key) => p[key] !== undefined && p[key] !== null && p[key] !== '' && Number.isFinite(Number(p[key]))
  const pct = (key) => has(key) ? (Number(p[key]) * 100).toFixed(1) + '%' : '—'
  return [
    { label: '总半庄', value: has('matches') ? String(p.matches) : '—' },
    { label: '连对率', value: pct('top2Rate'), accent: true },
    { label: '平顺', value: has('avgRank') ? Number(p.avgRank).toFixed(2) : '—' },
    { label: '避四防线', value: has('avoidFourStreak') ? p.avoidFourStreak + '局' : '—', accent2: true },
  ]
}

Page({
  data: {
    statusBarHeight: 0,
    loggedIn: false,
    loading: false,
    nickModal: false,
    nickInput: '',
    nickSaving: false,
    simulate: false,
    player: {},
    telemetry: [],
    services: [
      {
        title: '段位与认证',
        desc: '全平台战绩互通核验',
        icon: 'icon-cert--bronze',
        tag: '天凤/雀魂',
        tone: 'orange',
      },
      {
        title: '雀庄约局',
        desc: '包厢预订与账单管理',
        icon: 'icon-booking',
        tag: 'AA结算',
        tone: 'green',
      },
    ],
    tools: [
      { icon: 'icon-home', title: '常用雀庄', desc: '六合立直竞技馆 (主场认证店)', badge: '', dot: true, status: '常驻中' },
      { icon: 'icon-calculator', title: '规则说明与点数计算器', desc: 'v1.13 WRC/M-League点数马点速查', badge: 'TOOLKIT', dot: false },
      { icon: 'icon-settings--orange', title: '偏好设置', desc: '对局推送、战报长图自动生成', badge: '', dot: false },
      { icon: 'icon-shield', title: '数据防伪与安全', desc: 'RCU 赛事哈希防篡改公钥链', badge: 'SECURED', dot: false, badgeGreen: true },
    ],
    version: 'RCU PRO OFFLINE RATING ENGINE · V1.13.4',
    league: '六合立直竞技联盟 · 赛事授权终端',
  },

  onLoad() {
    this.setData({ statusBarHeight: getApp().globalData.statusBarHeight || 0 })
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 })
    }
    const app = getApp()
    this.setData({ simulate: app.getSimulateMode() })
    if (app.getSimulateMode()) {
      this.applyMock()
    } else if (app.globalData.player) {
      // 已有档案（启动时静默登录已完成）
      this.applyPlayer(app.globalData.player)
    } else if (app._loginPromise) {
      // 等待启动时的静默登录完成（首次进入稍候即可，无需手动点登录）
      this.setData({ loggedIn: false })
      app._loginPromise.then(() => {
        if (app.globalData.player && !app.getSimulateMode()) {
          this.applyPlayer(app.globalData.player)
        }
      })
    } else {
      this.setData({ loggedIn: false })
    }
  },

  // 微信一键登录
  doLogin() {
    if (this.data.loading) return
    this.setData({ loading: true })
    getApp()
      .login(true)
      .then((res) => {
        if (res && res.player) {
          this.applyPlayer(res.player)
          wx.showToast({ title: res.isNew ? '登录成功，已为你建档' : '登录成功', icon: 'none' })
        } else {
          wx.showToast({ title: '登录失败，请重试', icon: 'none' })
        }
      })
      .catch(() => {
        wx.showToast({ title: '登录失败，请检查网络', icon: 'none' })
      })
      .finally(() => {
        this.setData({ loading: false })
      })
  },

  applyPlayer(player) {
    this.setData({
      loggedIn: true,
      player: formatPlayer(player),
      telemetry: buildTelemetry(player),
    })
  },

  // 模拟模式：展示 mock 档案
  applyMock() {
    const mock = mockProfile()
    this.setData({
      loggedIn: true,
      player: mock.player,
      telemetry: mock.telemetry,
    })
  },

  // 切换模拟模式开关
  toggleSimulate(e) {
    const v = e.detail.value
    getApp().setSimulateMode(v)
    this.setData({ simulate: v })
    if (v) {
      this.applyMock()
    } else {
      const player = getApp().globalData.player
      if (player) {
        this.applyPlayer(player)
      } else {
        this.setData({ loggedIn: false })
      }
    }
    wx.showToast({ title: v ? '已开启模拟模式' : '已关闭模拟模式', icon: 'none' })
  },

  copyId() {
    wx.setClipboardData({
      data: this.data.player.id,
      success: () => {
        wx.showToast({ title: '选手ID ' + this.data.player.id + ' 已复制', icon: 'none' })
      },
    })
  },

  // ===== 头像更换（微信头像快捷选择 → 上传云存储）=====
  onChooseAvatar(e) {
    const tempPath = e.detail && e.detail.avatarUrl
    if (!tempPath) return
    if (this.data.simulate) {
      wx.showToast({ title: '模拟模式仅展示，请关闭后修改', icon: 'none' })
      return
    }
    const cloudPath = 'avatar/' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.png'
    wx.showLoading({ title: '上传中…', mask: true })
    wx.cloud.uploadFile({
      cloudPath,
      filePath: tempPath,
    }).then((up) => {
      // 同时带上当前昵称：兼容旧版 saveProfile（旧版要求 nickname 必填）
      const currentName = (getApp().globalData.player || {}).name || this.data.player.name || ''
      return wx.cloud.callFunction({
        name: 'saveProfile',
        data: { avatarUrl: up.fileID, nickname: currentName },
      }).then(({ result }) => {
        wx.hideLoading()
        if (result && result.ok) {
          const gp = getApp().globalData
          if (gp.player) gp.player.avatar = up.fileID
          this.setData({ 'player.avatar': up.fileID })
          wx.showToast({ title: '头像已更新', icon: 'none' })
        } else {
          wx.showToast({ title: (result && result.msg) || '保存失败', icon: 'none' })
        }
      })
    }).catch(() => {
      wx.hideLoading()
      wx.showToast({ title: '上传失败，请重试', icon: 'none' })
    })
  },

  // ===== 昵称编辑弹层 =====
  // 阻止弹层内部点击冒泡到遮罩（否则点输入框就关闭弹层）
  noop() {},

  openNickEdit() {
    if (this.data.simulate) {
      wx.showToast({ title: '模拟模式仅展示，请关闭后修改', icon: 'none' })
      return
    }
    this.setData({ nickModal: true, nickInput: this.data.player.name })
  },
  cancelNickEdit() {
    if (this.data.nickSaving) return
    this.setData({ nickModal: false })
  },
  saveNickEdit() {
    if (this.data.nickSaving) return
    const name = String(this.data.nickInput || '').trim()
    if (name.length < 2 || name.length > 10) {
      wx.showToast({ title: '昵称需 2-10 字', icon: 'none' })
      return
    }
    const gp = getApp().globalData
    if (gp.player && name === gp.player.name) {
      this.setData({ nickModal: false })
      wx.showToast({ title: '昵称未修改', icon: 'none' })
      return
    }
    this.setData({ nickSaving: true })
    wx.cloud.callFunction({ name: 'saveProfile', data: { nickname: name } })
      .then(({ result }) => {
        if (result && result.ok) {
          if (gp.player) gp.player.name = name
          // 重渲身份卡（占位色随昵称哈希变化）
          this.setData({ nickModal: false, player: formatPlayer(Object.assign({}, gp.player, { name })) })
          wx.showToast({ title: '昵称已更新', icon: 'none' })
        } else {
          wx.showToast({ title: (result && result.msg) || '保存失败', icon: 'none' })
        }
      })
      .catch(() => wx.showToast({ title: '保存失败，请重试', icon: 'none' }))
      .finally(() => this.setData({ nickSaving: false }))
  },

  goProfile() {
    wx.navigateTo({ url: '/pages/profile/profile' })
  },

  switchAccount() {
    if (this.data.simulate) {
      wx.showToast({ title: '模拟模式仅展示，请先关闭', icon: 'none' })
      return
    }
    wx.showModal({
      title: '退出登录',
      content: '退出后本机将清除登录态，云端档案与战绩不会删除。',
      confirmText: '退出',
      confirmColor: '#14170f',
      success: (res) => {
        if (!res.confirm) return
        getApp().logout()
        this.setData({ loggedIn: false, player: {}, telemetry: [] })
        wx.showToast({ title: '已退出登录', icon: 'none' })
      },
    })
  },

  tapTool(e) {
    const title = e.currentTarget.dataset.title
    wx.showToast({ title: title + ' · 功能完善中', icon: 'none' })
  },

  tapService(e) {
    const title = e.currentTarget.dataset.title
    wx.showToast({ title: title + ' · 功能完善中', icon: 'none' })
  },
})
