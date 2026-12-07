const config = require('./config')

App({
  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力')
      return
    }
    wx.cloud.init({
      env: config.cloudEnv,
      traceUser: true,
    })
    // 状态栏高度（px）：iOS/Android 均可靠，用于给顶部顶栏预留空间
    const winInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    this.globalData = {
      env: config.cloudEnv,
      ruleVersion: config.ruleVersion,
      statusBarHeight: (winInfo && winInfo.statusBarHeight) || 0,
      // 当前登录用户档案（启动时先用本地缓存，静默登录后刷新）
      player: wx.getStorageSync('loggedOut') ? null : (wx.getStorageSync('player') || null),
      openid: null,
      // 模拟模式：true 时展示模拟档案/榜单，false 展示真实数据
      simulateMode: !!wx.getStorageSync('simulateMode'),
      // 主动退出登录标记：为 true 时启动不再静默登录，需用户手动点击登录
      loggedOut: !!wx.getStorageSync('loggedOut'),
    }
    // 启动时静默自动登录（openid 身份，无感，无需用户点击）
    // 保存 promise 供页面 onShow 时等待，避免"每次进入都要重新登录"
    this._loginPromise = this.globalData.loggedOut
      ? Promise.resolve(null)
      : this.login().catch(() => null)
  },

  // 设置/读取模拟模式（持久化到本地存储）
  setSimulateMode(v) {
    this.globalData.simulateMode = !!v
    wx.setStorageSync('simulateMode', !!v)
  },
  getSimulateMode() {
    return !!this.globalData.simulateMode
  },

  // 微信一键登录：调用 login 云函数（openid 身份，自动建档，头像非必须）
  // force = true：用户主动登录，清除「已退出」标记
  login(force) {
    if (force) {
      this.globalData.loggedOut = false
      wx.removeStorageSync('loggedOut')
    }
    return wx.cloud.callFunction({ name: 'login' }).then(({ result }) => {
      if (result && result.player) {
        this.globalData.player = result.player
        this.globalData.openid = result.openid
        // 缓存档案：冷启动时先用缓存渲染，避免已登录却闪一帧「去登录」
        wx.setStorageSync('player', result.player)
      }
      return result
    })
  },

  // 退出登录：仅清除本地登录态（openid 身份由微信提供，云端档案保留）
  logout() {
    this.globalData.player = null
    this.globalData.openid = null
    this.globalData.loggedOut = true
    wx.setStorageSync('loggedOut', true)
    wx.removeStorageSync('player')
    this._loginPromise = Promise.resolve(null)
  },
})
