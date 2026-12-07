Component({
  data: {
    selected: 0,
    list: [
      {
        pagePath: '/pages/ranking/ranking',
        text: '榜单',
        icon: '/images/tab/ranking.png',
        iconActive: '/images/tab/ranking-active.png',
      },
      {
        pagePath: '/pages/record/record',
        text: '录分',
        icon: '',
        iconActive: '',
        center: true,
      },
      {
        pagePath: '/pages/me/me',
        text: '我的',
        icon: '/images/tab/me.png',
        iconActive: '/images/tab/me-active.png',
      },
    ],
  },
  methods: {
    switchTab(e) {
      const { index, path } = e.currentTarget.dataset
      if (index === this.data.selected) return
      wx.switchTab({ url: path })
    },
  },
})
