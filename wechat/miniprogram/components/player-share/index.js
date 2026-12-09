const { WIDTH, HEIGHT, posterModel, drawPoster, loadPosterImages } = require('../../utils/playerPoster')
Component({
  properties: { player: Object, card: Object, metrics: Array, sourceTime: String, inline: { type: Boolean, value: true } },
  data: { busy: false, saving: false, sharing: false, path: '', error: '', previewUid: '', previewName: '' },
  lifetimes: { detached() { this._detached = true; this.close() } },
  methods: {
    async open() {
      if (this._detached || this.data.busy || this.data.saving || this.data.sharing) return
      let model
      try { model = posterModel(this.data.player || {}, this.data.card || {}, this.data.metrics || [], this.data.sourceTime) }
      catch (e) { wx.showToast({ title: e.message, icon: 'none' }); return }
      const token = this._token = (this._token || 0) + 1
      this.setData({ busy: true, path: '', error: '', previewUid: model.uid, previewName: model.name })
      this._loading = true
      wx.showLoading({ title: '正在生成卡片', mask: true })
      try {
        const canvas = await new Promise((resolve, reject) => {
          wx.createSelectorQuery().in(this).select('#posterCanvas').fields({ node: true, size: true }).exec(res => {
            if (res && res[0] && res[0].node) resolve(res[0].node)
            else reject(new Error('绘图暂未就绪，请重新生成'))
          })
        })
        if (this._detached || this._token !== token) return
        // 与视口和 DPR 无关：固定导出 1320 × 1760，完整包含底部 Logo。
        canvas.width = WIDTH * 2; canvas.height = HEIGHT * 2
        const ctx = canvas.getContext('2d'); ctx.scale(2, 2)
        const images = await loadPosterImages(canvas, model)
        if (this._detached || this._token !== token) return
        drawPoster(ctx, model, images)
        const path = await new Promise((resolve, reject) => {
          wx.canvasToTempFilePath({ canvas, fileType: 'png', width: canvas.width, height: canvas.height,
            destWidth: canvas.width, destHeight: canvas.height,
            success: res => resolve(res.tempFilePath), fail: reject }, this)
        })
        if (this._detached || this._token !== token) return
        this.setData({ path, busy: false })
        this.hideGenerationLoading()
        this.triggerEvent('generated', { uid: model.uid, path })
        await this.shareCard()
      } catch (e) {
        if (this._detached || this._token !== token) return
        this.hideGenerationLoading()
        this.setData({ busy: false, error: '卡片生成失败，请重试。' })
        wx.showToast({ title: '卡片生成失败，请重试', icon: 'none' })
      }
    },
    close() {
      this._token = (this._token || 0) + 1
      this.hideGenerationLoading()
      if (!this._detached) this.setData({ busy: false })
    },
    hideGenerationLoading() {
      if (this._loading) { this._loading = false; wx.hideLoading() }
    },
    async save() {
      if (this._detached || !this.data.path || this.data.busy || this.data.saving || this.data.sharing) return
      const path = this.data.path
      this.setData({ saving: true })
      try {
        await new Promise((resolve, reject) => wx.saveImageToPhotosAlbum({ filePath: path, success: resolve, fail: reject }))
        if (!this._detached) wx.showToast({ title: '卡片已保存到相册', icon: 'success' })
      } catch (e) {
        if (this._detached) return
        const msg = e.errMsg || e.message || ''
        if (/auth deny|auth denied|authorize:fail|scope.writePhotosAlbum|permission/i.test(msg)) {
          wx.showModal({ title: '需要相册权限', content: '请在设置中允许保存到相册。授权后，再次点击分享卡片并选择下载。', confirmText: '去设置',
            success: res => { if (res.confirm) wx.openSetting({}) } })
        } else if (!/cancel/i.test(msg)) wx.showToast({ title: '保存失败，请重试', icon: 'none' })
      } finally { if (!this._detached) this.setData({ saving: false }) }
    },
    async shareCard() {
      if (this._detached || !this.data.path || this.data.busy || this.data.saving || this.data.sharing) return
      const path = this.data.path
      this.setData({ sharing: true })
      try {
        if (typeof wx.showShareImageMenu !== 'function') throw new Error('图片分享菜单不可用')
        // 直接使用微信原生菜单，提供发送给好友、保存等操作，无自定义卡片预览。
        await new Promise((resolve, reject) => wx.showShareImageMenu({ path, success: resolve, fail: reject }))
      } catch (e) {
        if (this._detached || /cancel/i.test(e.errMsg || e.message || '')) return
        try {
          const result = await new Promise((resolve, reject) => wx.showModal({
            title: '图片分享暂不可用', content: '可以先下载到相册，再从微信发送给好友。',
            confirmText: '下载图片', cancelText: '取消', success: resolve, fail: reject,
          }))
          if (this._detached || !result.confirm) return
          this.setData({ sharing: false })
          await this.save()
        } catch (error) {
          if (!this._detached && !/cancel/i.test(error.errMsg || error.message || '')) {
            wx.showToast({ title: '暂时无法分享，请重试', icon: 'none' })
          }
        }
      } finally { if (!this._detached) this.setData({ sharing: false }) }
    },
  },
})
