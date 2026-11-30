const messages = {
  10001: '请检查输入内容',
  10002: '当前账号没有权限执行这个操作',
  10003: '请求已超时，请稍后再试',
  10004: '找不到这条记录',
  10005: '登录状态已失效，请重新登录',
  10006: '当前账号已入座或昵称已被注册',
  10007: '操作太频繁，请稍后再试',
  20004: '该座位已经空出',
  20005: '该座位已有人入座',
  20006: '你已离开这张牌桌',
  20007: '当前没有进行中的对局',
  20008: '这一手已结束，牌桌状态已刷新',
  20009: '还没有轮到你出牌',
  20010: '当前阶段无法执行这个操作',
  20011: '牌桌状态已刷新，请重试',
  20012: '这张牌桌暂时无法入座',
  20013: '牌桌状态已更新，请重新操作',
  20014: '机器人列表已更新，请重试',
  20015: '这张牌桌已经关闭',
  20016: '鸣牌窗口已经结束',
  99999: '服务暂时不可用，请稍后再试',
}

const detailedMessages = new Map([
  ['avatar gift is on cooldown', '互动冷却中，请稍后再试'],
  ['settlement is being persisted', '本手正在结算，请稍后再开局'],
  ['invalid invite code', '邀请码有误'],
  ['only seated players can manage bots', '请先入座再操作机器人'],
  ['bot already seated', '这只机器人已经在牌桌上了'],
  ['bot is not seated', '这只机器人已经离开牌桌'],
  ['seat is not a bot', '该座位上没有机器人'],
  ['bots are disabled', '这张牌桌未启用机器人'],
  ['table is full', '牌桌已坐满'],
  ['seat is reserved', '该座位已被预定~'],
  ['already reserved a seat', '该座位已被预定~'],
])

export class ApiError extends Error {
  constructor(code, message, response) {
    super(message)
    this.code = code
    this.response = response
  }
}

export async function api(path, { token, body, signal, method = body === undefined ? 'GET' : 'POST' } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const request = new AbortController()
  const abort = () => request.abort()
  const timeout = setTimeout(abort, 8000)
  if (signal?.aborted) abort()
  else signal?.addEventListener('abort', abort, { once: true })

  try {
    const response = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: request.signal,
      cache: 'no-store',
    })
    const data = await response.json().catch((error) => {
      if (request.signal.aborted) throw error
      return null
    })
    if (!data?.base_resp) {
      throw new ApiError(response.status, '暂时无法连接麻将服务')
    }
    const { code, message } = data.base_resp
    if (code !== 0) {
      const explanation = detailedMessages.get(message) || messages[code] || '操作失败，请稍后再试'
      throw new ApiError(code, explanation, data)
    }
    return data
  } catch (error) {
    if (signal?.aborted || error instanceof ApiError) throw error
    throw new ApiError(0, request.signal.aborted ? '请求已超时，请稍后再试' : '暂时无法连接麻将服务')
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}
