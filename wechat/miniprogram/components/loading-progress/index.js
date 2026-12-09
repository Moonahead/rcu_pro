// 阶段进度来自页面实际请求；网络等待只播放流光，不模拟下载百分比。
Component({
  properties: {
    title: { type: String, value: '正在加载' },
    steps: { type: Array, value: [] },
    stage: { type: Number, value: 0 },
    compact: { type: Boolean, value: false },
    hint: { type: String, value: '正在读取数据，请稍候' },
  },
})
