// 原生展示组件：不获取数据、不选择选手，也不接触结算逻辑。
Component({
  properties: {
    kind: { type: String, value: 'empty' },
    title: String,
    description: String,
    actionText: String,
    busy: Boolean,
  },
  methods: {
    onAction() { if (!this.data.busy) this.triggerEvent('action') },
  },
})
