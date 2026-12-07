// 云函数：扫码到店 / 离店（更新玩家在店状态，到店带 12 小时时效）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

// 在店状态有效期（毫秒）：12 小时后自动视为离店
const TTL = 12 * 60 * 60 * 1000

// 安全解码（二维码内容里的 % 可能不合法）
function safeDecode(s) {
  try {
    return decodeURIComponent(s)
  } catch (e) {
    return s
  }
}

// 解析二维码内容 → { action: 'in' | 'out', locationId, locationName }
// 约定格式：RCU:CHECKIN:<店名>（进店） / RCU:CHECKOUT:<店名>（出店）
function parseScan(raw) {
  const s = String(raw || '').trim()
  const m = s.match(/^RCU:(CHECKIN|CHECKOUT):(.+)$/i)
  if (m) {
    return {
      action: m[1].toUpperCase() === 'CHECKOUT' ? 'out' : 'in',
      locationId: m[2],
      locationName: m[2],
    }
  }
  // 兼容普通链接二维码：...?loc=xxx&action=out
  const url = s.match(/[?&]loc=([^&]+)/)
  if (url) {
    const name = safeDecode(url[1])
    return {
      action: /[?&]action=out/i.test(s) ? 'out' : 'in',
      locationId: name,
      locationName: name,
    }
  }
  return null
}

// 数据库写入：失败后短暂重试一次（应对偶发超时）
async function updateDoc(ref, data) {
  try {
    return await ref.update({ data })
  } catch (e) {
    await new Promise((resolve) => setTimeout(resolve, 300))
    return ref.update({ data })
  }
}

async function handle(event, OPENID) {
  const { scan, locationId, locationName, action } = event || {}

  // 入参二选一：前端扫码原文 scan，或直接传位置（演示/调试用）
  let loc = null
  if (scan) loc = parseScan(scan)
  if (!loc && locationId) {
    loc = {
      action: action === 'out' ? 'out' : 'in',
      locationId,
      locationName: locationName || locationId,
    }
  }
  if (!loc) {
    return { ok: false, msg: '二维码内容无法识别（需 RCU:CHECKIN/CHECKOUT:店名）' }
  }
  if (!OPENID) {
    return { ok: false, msg: '无法获取用户身份，请重新进入小程序' }
  }

  const players = db.collection('players')
  const res = await players.where({ openid: OPENID }).limit(1).get()
  if (!res.data.length) {
    return { ok: false, msg: '请先登录（注册档案）' }
  }
  const me = res.data[0]

  const now = Date.now()

  // 出店码：删除在店状态字段
  if (loc.action === 'out') {
    await updateDoc(players.doc(me._id), { checkIn: _.remove(), updatedAt: now })
    return {
      ok: true,
      action: 'out',
      locationName: loc.locationName,
      msg: '已在 ' + loc.locationName + ' 离店',
    }
  }

  // 进店码：整字段替换（历史数据里 checkIn 可能是 null，直接嵌套写会报
  // "Cannot create field 'checkedAt' in element {checkIn: null}"）
  await updateDoc(players.doc(me._id), {
    checkIn: _.set({
      locationId: String(loc.locationId),
      locationName: String(loc.locationName),
      checkedAt: now,
      expiresAt: now + TTL,
    }),
    updatedAt: now,
  })

  return {
    ok: true,
    action: 'in',
    locationName: loc.locationName,
    expiresAt: now + TTL,
    msg: '已在 ' + loc.locationName + ' 签到',
  }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  try {
    return await handle(event, OPENID)
  } catch (e) {
    // 打印完整错误，便于云开发日志排查；同时把可读信息返回给前端
    console.error('[checkIn] failed', e)
    const code = e && e.errCode != null ? e.errCode : ''
    const detail = (e && (e.errMsg || e.message)) || String(e)
    return { ok: false, msg: '签到失败' + (code ? '(' + code + ')' : '') + '：' + detail }
  }
}
