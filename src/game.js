export const SUITS = ['万', '条', '筒']

export const COMMAND = {
  JOIN: 1, LEAVE: 2, READY: 3, DINGQUE: 4, DISCARD: 5, CLOSE: 6,
  ADD_BOT: 7, REMOVE_BOT: 8, CLAIM: 9, PASS: 10, ROLL_DICE: 11, EXCHANGE: 12, INTERACT: 13,
  RESERVE_BOT: 14, FILL_BOTS: 15,
}

export const PHASE = { DINGQUE: 1, PLAYING: 2, CLAIMING: 3, ENDED: 4, EXCHANGE: 5 }
export const PHASE_LABELS = { 1: '定缺', 2: '对局中', 3: '待鸣牌', 4: '已结算', 5: '换三张' }
export const DICE_STAGE = { DEALER: 1, DIRECTION: 2, DONE: 3 }
export const HINT_TASK = { DINGQUE: 1, TURN: 2, CLAIM: 3, EXCHANGE: 4 }
export const EXCHANGE_DIRECTIONS = ['对家', '右家', '左家']
export const CLAIM_LABELS = { 1: '碰', 2: '杠', 3: '胡', 4: '过', 5: '暗杠', 6: '补杠' }
export const REASONS = { 1: '牌墙摸完', 2: '房主收桌', 3: '三家胡牌' }
export const SCORE_ITEMS = { 1: '直杠', 2: '补杠', 3: '暗杠', 4: '点炮胡', 5: '自摸', 6: '查大叫', 7: '查花猪' }

export function hasActiveHand(view) {
  const { hand, prehand, table_ended: ended } = view || {}
  return !ended && Boolean((prehand && prehand.hand_id !== hand?.hand_id) || (hand?.phase > 0 && hand.phase !== PHASE.ENDED))
}

export const portraitNames = ['狐狸', '熊猫', '兔子', '鲨鱼', '鹦鹉', '刺猬', '猫咪', '金毛', '绵羊']

const legacyBotPortraits = new Map([
  ['bot-1', 'golden-dog'],
  ['bot-2', 'telescope-cat'],
  ['bot-3', 'pointing-penguin'],
])
const botPortraits = new Set([
  ...legacyBotPortraits.values(),
  'orange-plush',
  'pig-with-fish',
  'cow-handshake',
  'scarf-penguin',
  'smiling-gray-cat',
  'thinking-face',
])

export function portraitIndex(avatar, userId) {
  const index = String(avatar ?? '').trim()
  return /^[0-8]$/.test(index) ? Number(index) : (userId || 0) % portraitNames.length
}

export function portraitUrl(avatar, userId) {
  const bot = legacyBotPortraits.get(avatar) ?? avatar
  const file = botPortraits.has(bot) ? `bots/${bot}` : portraitIndex(avatar, userId)
  return `${import.meta.env.BASE_URL}portraits/${file}.png`
}

export function tileName(tile) {
  return tile ? `${tile.rank}${SUITS[tile.suit - 1]}` : ''
}

export function signed(value) {
  return value > 0 ? `+${value}` : String(value ?? 0)
}

export function playerName(seats, index) {
  return seats.find((seat) => seat.seat_index === index)?.nickname || `${index + 1} 号位`
}

const fanAliases = {
  '对对胡': '碰碰胡',
  '清对': '清碰',
  '单龙七对': '龙七对',
  '清单龙七对': '清龙七对',
}

export function fanName(name) {
  return fanAliases[name] ?? name
}

export function winSourceName(win, seats) {
  if (win?.self_draw || !Number.isInteger(win?.from_seat) || win.from_seat < 0) return ''
  return playerName(seats, win.from_seat)
}

export function winLabel(win, seats) {
  if (win?.self_draw) return '自摸'
  const source = winSourceName(win, seats)
  if (win?.rob_kong) return source ? `抢杠胡（${source}补杠）` : '抢杠胡'
  return source ? `${source}点炮` : '胡牌'
}

export function describeEvent(event, nickname) {
  const p = event.payload
  const name = nickname || `${p?.seat_index + 1} 号位`
  switch (event.kind) {
    case 1: return '牌桌已创建'
    case 2: return `${name}入座`
    case 3: return `${name}将在本手后离座`
    case 4: return `${name}已离座`
    case 5: return '牌桌已关闭'
    case 6: return `${name}成为房主`
    case 7: return `${name}已准备`
    case 20: return '新一手开始发牌'
    case 22: return p.suit >= 1 ? `${name}定缺${SUITS[p.suit - 1]}` : `${name}已选缺门`
    case 23: return '四家已亮缺，开始摸打'
    case 25: return `${name}打出${tileName(p.tile)}${p.forced ? ' · 托管' : ''}`
    case 27: return `本手结束 · ${REASONS[p.reason] || '结算'}`
    case 31: return `${name}${['', '碰', '明杠', '暗杠', '补杠'][p.kind] || '鸣牌'}${tileName(p.tiles?.[0])}`
    case 32: {
      const action = p.self_draw ? '自摸' : p.rob_kong ? '抢杠胡' : '胡牌'
      return `${name}${action}${tileName(p.tile)}${p.fan_total > 0 ? ` · ${p.fan_total} 番` : ''}`
    }
    case 33: return `${name}掷骰 ${p.dice?.join(' + ')}${p.forced ? ' · 托管' : ''}`
    case 34: return `${name}已选好换牌`
    case 35: return `换三张完成 · 换给${EXCHANGE_DIRECTIONS[p.exchange_direction]}`
    default: return ''
  }
}
