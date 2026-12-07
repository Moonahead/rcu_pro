// 一键批量部署所有云函数（基于 miniprogram-ci）
// 用法：
//   node scripts/deploy-cloud.js              # 部署 cloudfunctions/ 下全部云函数
//   node scripts/deploy-cloud.js login submitMatch  # 只部署指定函数
//
// 前置条件（只需做一次）：
//   1. 小程序后台 mp.weixin.qq.com → 开发 → 开发设置 → 代码上传 → 下载密钥
//   2. 把密钥文件保存为 wechat/private.key（勿提交到代码仓库）
//   3. cd wechat && npm install
const path = require('path')
const fs = require('fs')

const ROOT = path.resolve(__dirname, '..') // wechat/ 目录
const CLOUD_ROOT = path.join(ROOT, 'cloudfunctions')
const KEY_PATH = path.join(ROOT, 'private.key')

const APPID = 'wxaaf8a473e0870d93'
const ENV = 'cloud1-d0g7wtkut48e4ba5f'

// 密钥检查
if (!fs.existsSync(KEY_PATH)) {
  console.error('缺少 private.key：')
  console.error('请到 mp.weixin.qq.com → 开发 → 开发设置 → 代码上传密钥 → 下载')
  console.error('并将密钥文件放到 wechat/private.key')
  process.exit(1)
}

const ci = require('miniprogram-ci')

async function main() {
  const project = new ci.Project({
    appid: APPID,
    type: 'miniProgram',
    projectPath: ROOT,
    privateKeyPath: KEY_PATH,
    ignores: ['node_modules/**/*'],
  })

  // 云函数目录 = cloudfunctions/ 下含 index.js 的子目录
  const all = fs
    .readdirSync(CLOUD_ROOT)
    .filter((d) => fs.existsSync(path.join(CLOUD_ROOT, d, 'index.js')))

  const targets = process.argv.slice(2)
  const list = targets.length ? targets.filter((t) => all.includes(t)) : all

  if (!list.length) {
    console.error('没有可部署的函数。可用：' + all.join(', '))
    process.exit(1)
  }

  console.log(`待部署（${list.length}/${all.length}）：${list.join(', ')}`)
  let ok = 0
  for (const name of list) {
    process.stdout.write(`上传 ${name} ... `)
    try {
      await ci.cloud.uploadFunction({
        project,
        env: ENV,
        name,
        path: path.join(CLOUD_ROOT, name),
        remoteNpmInstall: true, // 云端安装依赖（wx-server-sdk 等）
      })
      console.log('✔')
      ok++
    } catch (e) {
      console.log('✘ ' + (e.message || e))
    }
  }
  console.log(`完成：${ok}/${list.length} 成功`)
  if (ok < list.length) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
