const { danIcon, ranking } = require('../../utils/data')

const TOTAL = 100000
// 输入框按「百点」录入（3 位数），真实点数 = 输入值 × 100
const SCORE_UNIT = 100
// 玩家列表本地缓存：进入录分页时先渲染缓存，云端返回后再刷新，避免白屏/空列表
const PLAYERS_CACHE_KEY = 'recordPlayersCache'

Page({
  data: {
    statusBarHeight: 0,
    location: '未到店 · 扫码签到',
    inStore: false,
    // 候选玩家面板：在店 / 全部注册 两个 Tab
    panelTab: 'inStore',
    panelList: [],
    loadingPlayers: false,
    inStoreCount: 0,
    allCount: 0,
    emptyText: '暂无注册玩家',
    seats: [],
    remark: '',
    remarkLen: 0,
    remaining: TOTAL,
    remainDisplay: TOTAL.toLocaleString(),
    remainState: 'short',
    remainText: '还差 ' + TOTAL.toLocaleString() + ' 点',
    allReady: false,
    filled: false,
    // 共享牌桌：开局后同桌四人都能看到本桌
    started: false,
    starting: false,
    tableId: '',
    targetOrigin: '25,000',
    submitting: false,
    result: null,
    searchKey: '',
  },

  onLoad() {
    this.setData({ statusBarHeight: getApp().globalData.statusBarHeight || 0 })
    this.initSeats()
    this.restorePlayersCache()
  },

  // 用本地缓存先铺满列表，避免进入页面时白屏等待云端
  restorePlayersCache() {
    // 模拟模式使用站点假数据，不读真实玩家缓存
    if (getApp().getSimulateMode()) return
    try {
      const cached = wx.getStorageSync(PLAYERS_CACHE_KEY)
      if (!Array.isArray(cached) || !cached.length) return
      this._allPlayers = cached
      this.setData({
        inStoreCount: cached.filter((p) => p.inStore).length,
        allCount: cached.length,
        loadingPlayers: false,
      })
      this.applyFilter()
    } catch (e) {
      // 缓存损坏则忽略
    }
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 })
    }
    this.loadPlayers()
    // 停在录分页时定时拉取，别人扫码到店/离店后这里能自动更新
    this.startPlayersPolling()
    // 若东席仍空（启动时静默登录未完成），等登录结束后补占东席
    const app = getApp()
    if (app.globalData.player) {
      this.fillEastSeat()
      this.loadMyTable()
    } else if (app._loginPromise) {
      app._loginPromise.then(() => {
        if (app.globalData.player) {
          this.fillEastSeat()
          this.loadMyTable()
        }
      })
    }
  },

  onHide() {
    this.stopPlayersPolling()
  },

  onUnload() {
    this.stopPlayersPolling()
  },

  // 轮询玩家列表：模拟模式无需（假数据不会变）
  startPlayersPolling() {
    this.stopPlayersPolling()
    if (getApp().getSimulateMode()) return
    this._pollTimer = setInterval(() => {
      // 上一次请求未结束则跳过，避免请求堆积
      if (this.data.loadingPlayers) return
      this.loadPlayers()
    }, 15000)
  },

  stopPlayersPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer)
      this._pollTimer = null
    }
  },

  // 东席为空时用自己的档案补位
  fillEastSeat() {
    const me = getApp().globalData.player
    if (!me || this.data.seats[0].playerId) return
    this.setData(
      {
        'seats[0].playerId': me._id,
        'seats[0].name': me.name,
        'seats[0].dan': me.dan,
      },
      () => this.calcRemaining()
    )
  },

  // 恢复我当前参与、已开局的牌桌（由同桌任意一人发起）
  loadMyTable() {
    if (this.data.started || getApp().getSimulateMode() || !getApp().globalData.player) return
    wx.cloud.callFunction({ name: 'table', data: { action: 'current' } })
      .then(({ result }) => {
        if (!(result && result.ok && result.table)) return
        const t = result.table
        const seats = (t.seats || []).map((s) => ({
          wind: s.wind || '',
          playerId: s.playerId,
          name: s.name || '',
          dan: s.dan || '',
          score: s.score || '',
        }))
        if (seats.length !== 4) return
        this.setData({ seats, started: true, tableId: t.tableId }, () => this.calcRemaining())
      })
      .catch(() => {})
  },

  // 初始化四席（发起人自动占东席）
  initSeats() {
    const seats = ['东', '南', '西', '北'].map((wind) => ({
      wind,
      playerId: '',
      name: '',
      dan: '',
      score: '',
    }))
    const me = getApp().globalData.player
    if (me) {
      seats[0] = { wind: '东', playerId: me._id, name: me.name, dan: me.dan, score: '' }
    }
    this.setData({ seats }, () => this.calcRemaining())
  },

  // 拉取注册玩家候选（含自己；在店靠前），同步自己的到店状态
  loadPlayers() {
    // 模拟模式：用本地站点榜单数据造 12 位在店玩家，便于预览列表效果
    if (getApp().getSimulateMode()) {
      this.loadMockPlayers()
      return
    }
    // 全量拉取（搜索在本地过滤），保证两个 Tab 的人数统计准确
    this.setData({ loadingPlayers: true })
    wx.cloud.callFunction({ name: 'listPlayers', data: { keyword: '' } })
      .then(({ result }) => {
        if (!(result && result.ok)) {
          this.setData({ loadingPlayers: false })
          return
        }
        const me = getApp().globalData.player
        const myId = me && me._id
        const all = (result.list || []).map((p) => ({
          ...p,
          isMe: !!myId && p.id === myId,
          danIcon: danIcon(p.dan),
        }))
        this._allPlayers = all // 保存全量供 Tab / 搜索过滤
        try {
          wx.setStorageSync(PLAYERS_CACHE_KEY, all)
        } catch (e) {
          // 缓存失败不影响主流程
        }
        // 在店玩家已由云函数排前
        this.setData({
          loadingPlayers: false,
          inStoreCount: all.filter((p) => p.inStore).length,
          allCount: all.length,
        })
        this.applyFilter()

        // 我的到店状态 → 定位胶囊文案
        const myCheckIn = me && me.checkIn
        const now = Date.now()
        if (myCheckIn && myCheckIn.expiresAt > now) {
          this.setData({ location: myCheckIn.locationName + ' · 已到店', inStore: true })
        } else if (this.data.location.indexOf('已到店') >= 0 || this.data.location.indexOf('未到店') >= 0) {
          this.setData({ location: '未到店 · 扫码签到', inStore: false })
        }
      })
      .catch(() => {
        this.setData({ loadingPlayers: false })
      })
  },

  // 模拟模式：用站点榜单玩家造数据，前 12 位标记为在店
  loadMockPlayers() {
    const seen = {}
    const all = []
    ;[...ranking.podium, ...ranking.list].forEach((p) => {
      if (!p || !p.id || seen[p.id]) return
      seen[p.id] = true
      const inStore = all.length < 12
      all.push({
        id: p.id,
        name: p.name,
        dan: p.dan,
        inStore,
        isMe: false,
        danIcon: danIcon(p.dan),
        lastPlayedAt: 0,
      })
    })
    this._allPlayers = all
    this.setData({
      loadingPlayers: false,
      inStoreCount: all.filter((p) => p.inStore).length,
      allCount: all.length,
      location: '雀庄 · 已到店',
      inStore: true,
    })
    this.applyFilter()
  },

  // 按当前 Tab + 搜索词过滤候选列表（列表区域最多展示 6 行，超出内部滑动）
  applyFilter() {
    const kw = this.data.searchKey.trim()
    const tab = this.data.panelTab
    const list = (this._allPlayers || []).filter((p) => {
      if (tab === 'inStore' && !p.inStore) return false
      if (kw && (p.name || '').indexOf(kw) < 0) return false
      return true
    })
    this.setData({
      panelList: list,
      emptyText: kw ? '未找到该玩家' : tab === 'inStore' ? '暂无在店玩家' : '暂无注册玩家',
    })
  },

  // 切换「在店玩家 / 全部注册」
  switchPanelTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab === this.data.panelTab) return
    this.setData({ panelTab: tab }, () => this.applyFilter())
  },

  // 扫码到店 / 离店（进店码 RCU:CHECKIN:店名 / 出店码 RCU:CHECKOUT:店名）
  scanCheckIn() {
    wx.scanCode({
      onlyFromCamera: false,
      success: (res) => {
        wx.showLoading({ title: '处理中…', mask: true })
        wx.cloud.callFunction({ name: 'checkIn', data: { scan: res.result } })
          .then(({ result }) => {
            wx.hideLoading()
            if (result && result.ok) {
              // 到店 / 离店分别用弹窗反馈
              if (result.action === 'out') {
                wx.showModal({
                  title: '欢迎下次再来',
                  content: '已离店，期待下次光临',
                  showCancel: false,
                  confirmText: '再见',
                })
              } else {
                const me = getApp().globalData.player
                const name = (me && me.name) || '雀友'
                wx.showModal({
                  title: '欢迎你！' + name,
                  content: '已在 ' + (result.locationName || '本店') + ' 签到，祝你旗开得胜',
                  showCancel: false,
                  confirmText: '开始录分',
                })
              }
              // 先刷新自己的档案（含 checkIn），再刷新列表与定位胶囊，避免读到旧的在店状态
              this.refreshMe().then(() => this.loadPlayers())
            } else {
              // 服务端返回的失败原因完整展示，便于定位
              const msg = (result && result.msg) || '二维码无法识别'
              if (msg.length > 14) {
                wx.showModal({ title: '操作失败', content: msg, showCancel: false })
              } else {
                wx.showToast({ title: msg, icon: 'none' })
              }
            }
          })
          .catch((err) => {
            wx.hideLoading()
            const raw = (err && (err.errMsg || err.message)) || ''
            console.error('[checkIn] 调用失败', err)
            let tip = '操作失败，请重试'
            if (/FUNCTION_NOT_FOUND|找不到云函数|-501000/.test(raw)) {
              tip = '未找到 checkIn 云函数，请先部署'
            } else if (/timeout|超时/i.test(raw)) {
              tip = '请求超时，请重试'
            }
            wx.showToast({ title: tip, icon: 'none' })
          })
      },
      fail: () => {}, // 用户取消扫码，不打扰
    })
  },

  // 重新拉取自己的档案（签到/签退后 checkIn 更新），返回 Promise 便于串行刷新
  refreshMe() {
    return wx.cloud.callFunction({ name: 'login' })
      .then(({ result }) => {
        if (result && result.player) {
          getApp().globalData.player = result.player
        }
      })
      .catch(() => {})
  },

  // 搜索框输入：在当前 Tab 内本地即时过滤
  onSearchInput(e) {
    this.setData({ searchKey: e.detail.value }, () => this.applyFilter())
  },

  calcRemaining() {
    // 输入框只填 3 位数（省掉后面的 00），内部按 ×100 还原为真实点数
    const sum = this.data.seats.reduce((acc, s) => acc + (Number(s.score) || 0) * SCORE_UNIT, 0)
    const remain = TOTAL - sum
    // 剩余分数 HUD 状态：ok=校验通过 / short=还差 / over=超出
    let remainState = 'short'
    let remainText = ''
    if (remain === 0) {
      remainState = 'ok'
      remainText = '✓ 校验通过'
    } else if (remain > 0) {
      remainText = '还差 ' + remain.toLocaleString() + ' 点'
    } else {
      remainState = 'over'
      remainText = '超出 ' + Math.abs(remain).toLocaleString() + ' 点'
    }
    const filled = this.data.seats.filter((s) => s.playerId).length >= 4
    this.setData({
      remaining: remain,
      remainDisplay: remain.toLocaleString(),
      remainState,
      remainText,
      filled,
      allReady: remain === 0 && filled,
    })
  },

  // 分数输入：text 键盘允许负号；最多 4 位数，单位是「百点」（250 = 25,000，1000 = 100,000）
  onScoreInput(e) {
    const index = e.currentTarget.dataset.index
    const raw = String(e.detail.value || '')
    const neg = raw.charAt(0) === '-'
    const digits = raw.replace(/[^\d]/g, '').slice(0, 4)
    const value = (neg ? '-' : '') + digits
    this.setData({ [`seats[${index}].score`]: value }, () => this.calcRemaining())
    // 返回字符串会替换输入框显示内容（过滤非法字符）
    return value
  },

  onRemarkInput(e) {
    const remark = e.detail.value
    this.setData({ remark, remarkLen: remark.length })
  },

  removeSeat(e) {
    if (this.data.started) {
      wx.showToast({ title: '已开局，不能更换选手', icon: 'none' })
      return
    }
    const index = e.currentTarget.dataset.index
    const me = getApp().globalData.player
    if (me && this.data.seats[index].playerId === me._id) {
      wx.showToast({ title: '发起人不可移除', icon: 'none' })
      return
    }
    this.setData(
      {
        [`seats[${index}].playerId`]: '',
        [`seats[${index}].name`]: '',
        [`seats[${index}].dan`]: '',
        [`seats[${index}].score`]: '',
      },
      () => this.calcRemaining()
    )
  },

  pickPlayer(e) {
    if (this.data.started) {
      wx.showToast({ title: '已开局，不能更换选手', icon: 'none' })
      return
    }
    const { id, name, dan } = e.currentTarget.dataset
    // 自己已在东席，列表中可见但不可选
    const myId = (getApp().globalData.player || {})._id
    if (myId && id === myId) {
      wx.showToast({ title: '不能选择自己', icon: 'none' })
      return
    }
    // 同一玩家只能入座一次
    if (this.data.seats.some((s) => s.playerId === id)) {
      wx.showToast({ title: '该玩家已在座', icon: 'none' })
      return
    }
    const idx = this.data.seats.findIndex((s) => !s.playerId)
    if (idx < 0) {
      wx.showToast({ title: '四席已满', icon: 'none' })
      return
    }
    this.setData(
      {
        [`seats[${idx}].playerId`]: id,
        [`seats[${idx}].name`]: name,
        [`seats[${idx}].dan`]: dan,
      },
      // 选满四位后立即刷新按钮状态（亮起「开始对局」）
      () => this.calcRemaining()
    )
  },

  // 主按钮：未开局 → 创建牌桌；已开局 → 提交分数结算
  startGame() {
    if (this.data.submitting || this.data.starting) return
    if (!this.data.started) return this.startTable()
    this.submitScores()
  },

  // 开局：把当前四席写入云端牌桌，同桌四人即可在各自录分页看到本桌
  startTable() {
    if (getApp().getSimulateMode()) {
      wx.showToast({ title: '模拟模式仅预览，不能开局', icon: 'none' })
      return
    }
    const seats = this.data.seats
    if (seats.filter((s) => s.playerId).length < 4) {
      wx.showToast({ title: '请先选齐四位选手', icon: 'none' })
      return
    }
    this.setData({ starting: true })
    wx.showLoading({ title: '开局中…', mask: true })

    wx.cloud
      .callFunction({
        name: 'table',
        data: {
          action: 'start',
          players: seats.map((s) => ({
            playerId: s.playerId,
            name: s.name,
            dan: s.dan,
            wind: s.wind,
          })),
        },
      })
      .then(({ result }) => {
        wx.hideLoading()
        if (result && result.ok) {
          this.setData({ started: true, tableId: result.tableId })
          wx.showToast({ title: '已开局，请录入分数', icon: 'none' })
        } else {
          wx.showToast({ title: (result && result.msg) || '开局失败', icon: 'none' })
        }
      })
      .catch(() => {
        wx.hideLoading()
        wx.showToast({ title: '开局失败，请重试', icon: 'none' })
      })
      .finally(() => {
        this.setData({ starting: false })
      })
  },

  // 提交分数结算（写入 4 人档案，并关闭牌桌）
  submitScores() {
    const seats = this.data.seats
    if (seats.filter((s) => s.playerId).length < 4) {
      wx.showToast({ title: '请先选齐四位选手', icon: 'none' })
      return
    }
    if (this.data.remaining !== 0) {
      wx.showToast({ title: '四家点数合计需等于 100000', icon: 'none' })
      return
    }

    const payload = seats.map((s) => ({
      playerId: s.playerId,
      score: (Number(s.score) || 0) * SCORE_UNIT,
    }))
    this.setData({ submitting: true })
    wx.showLoading({ title: '结算中…', mask: true })

    wx.cloud.callFunction({
      name: 'submitMatch',
      data: { seats: payload, remark: this.data.remark, tableId: this.data.tableId },
    })
      .then(({ result }) => {
        wx.hideLoading()
        if (result && result.ok) {
          const settlement = result.settlement.map((s) => ({
            ...s,
            displayRank: Math.round(s.rank),
          }))
          this.setData({ result: settlement })
          this.refreshMe()
        } else {
          const msg = (result && result.msg) || '提交失败'
          // 失败原因可能较长（含错误码），用弹窗完整展示
          if (msg.length > 14) {
            wx.showModal({ title: '结算失败', content: msg, showCancel: false })
          } else {
            wx.showToast({ title: msg, icon: 'none' })
          }
          // 牌桌已被同桌结算：清掉本地桌态，回到选人状态
          if (msg.indexOf('已结算') >= 0) this.resetTable()
        }
      })
      .catch((err) => {
        wx.hideLoading()
        const raw = (err && (err.errMsg || err.message)) || ''
        console.error('[submitMatch] 调用失败', err)
        const tip = /FUNCTION_NOT_FOUND|找不到云函数|-501000/.test(raw)
          ? '未找到 submitMatch 云函数，请先部署'
          : '提交失败，请检查网络'
        wx.showToast({ title: tip, icon: 'none' })
      })
      .finally(() => {
        this.setData({ submitting: false })
      })
  },

  // 清空牌桌状态，回到初始选人
  resetTable() {
    this.setData({ result: null, started: false, tableId: '', starting: false })
    this.initSeats()
  },

  closeResult() {
    this.resetTable()
  },

  noop() {},
})
