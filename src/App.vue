<script setup>
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import ActionDock from './components/ActionDock.vue'
import DiscardRiver from './components/DiscardRiver.vue'
import HandMatrix from './components/HandMatrix.vue'
import LandscapeMode from './components/LandscapeMode.vue'
import MahjongTile from './components/MahjongTile.vue'
import RollButton from './components/RollButton.vue'
import RoomLobby from './components/RoomLobby.vue'
import SeatPanel from './components/SeatPanel.vue'
import SeatAvatar from './components/SeatAvatar.vue'
import SeatInteractions from './components/SeatInteractions.vue'
import SettlementDetails from './components/SettlementDetails.vue'
import TableDice from './components/TableDice.vue'
import ThinkingIndicator from './components/ThinkingIndicator.vue'
import { tileFace } from './domain/hand-layout.js'
import { TILE_MATCH_CONTEXT } from './domain/tile-match.js'
import {
  CLAIM_LABELS, COMMAND, DICE_STAGE, EXCHANGE_DIRECTIONS, HINT_TASK, PHASE, PHASE_LABELS, REASONS, SUITS,
  hasActiveHand, playerName, portraitIndex, portraitNames, portraitUrl, signed, tileName, winSourceName,
} from './game.js'
import { useMahjong } from './useMahjong.js'

const {
  session, view, tables, leaderboard, seatedTableId, lobbyAvatarLocked, activity, connection, busy, notice, clockOffset, coins, lastSettlement, seatActions, sound, audioSettings,
  authenticate, logout, loadAvatar, saveAvatar, createTable, observe, returnToLobby, command, accountData, botProfiles, unlockSound, toggleAudio, previewAudio, playInteraction, setSpectatorSeat,
} = useMahjong()

const TILE_MATCH_ENABLED = false
const authMode = ref('login')
const nickname = ref('')
const password = ref('')
const inviteCode = ref('')
const selectedTile = ref(null)
const matchingFace = ref('')
const portraitQuery = window.matchMedia('(max-width: 570px) and (orientation: portrait)')
const touchLandscapeQuery = window.matchMedia('(orientation: landscape) and (pointer: coarse)')
const isPortrait = ref(portraitQuery.matches)
const isTouchLandscape = ref(touchLandscapeQuery.matches)
const exchangeTiles = ref([])
const hintEnabled = ref(true)
const holdingDice = ref(false)
const submittingDice = ref(false)
const modal = ref('')
const dialog = ref()
const seatInteractions = ref()
const audioChannels = { music: '背景音乐', effects: '操作音效', voice: '配音' }
const modalError = ref('')
const modalLoading = ref(false)
const avatarStatus = ref('')
const audioStatus = ref('')
const audioPreviewing = ref(false)
const bots = ref([])
const removeBotUserId = ref(null)
const account = ref(null)
const now = ref(Math.floor(Date.now() / 1000))
const timeFormat = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' })
const activityActionLabels = { pong: '碰', kong: '杠', win: '胡' }
let clockTimer
let botsController
let modalRequest = 0

const emptySeats = Array.from({ length: 4 }, (_, seat_index) => ({ seat_index, status: 0 }))
const emptyTiles = []
const botTiers = ['S', 'A', 'B']
const hand = computed(() => view.value?.hand)
const prehand = computed(() => view.value?.prehand)
const mySeat = computed(() => view.value?.my_seat ?? -1)
const seated = computed(() => mySeat.value >= 0)
const spectatorSeat = computed(() => !seated.value ? view.value?.spectator_seat_index ?? -1 : -1)
const spectatorPlayer = computed(() => seats.value.find((seat) => seat.seat_index === spectatorSeat.value))
const tableId = computed(() => view.value?.table_id || '')
const seats = computed(() => view.value?.seats?.length ? view.value.seats : emptySeats)
const isHost = computed(() => Boolean(session.value && view.value?.host_user_id === session.value.userId))
const occupied = computed(() => seats.value.filter((seat) => seat.status === 1).length)
const lastActiveHuman = computed(() => seated.value && !seats.value.some((seat) =>
  seat.status === 1 && !seat.is_bot && !seat.pending_leave && seat.seat_index !== mySeat.value,
))
const occupiedBots = computed(() => new Map(
  seats.value.filter((seat) => seat.is_bot && seat.status === 1).map((seat) => [seat.user_id, seat]),
))
const botToRemove = computed(() => occupiedBots.value.get(removeBotUserId.value))
const botGroups = computed(() => {
  const groups = new Map([...botTiers, ''].map((tier) => [tier, []]))
  for (const bot of bots.value) {
    const choices = groups.get(bot.tier) ?? groups.get('')
    choices.push({ ...bot, seat: occupiedBots.value.get(bot.user_id) })
  }
  return [...groups].filter(([, choices]) => choices.length)
})
const ended = computed(() => Boolean(view.value?.table_ended))
const closing = computed(() => Boolean(view.value?.table_closing))
const phase = computed(() => hand.value?.phase || 0)
const diceActive = computed(() => Boolean(!ended.value && prehand.value && prehand.value.hand_id !== hand.value?.hand_id))
const exchanging = computed(() => !ended.value && phase.value === PHASE.EXCHANGE)
const activeHand = computed(() => hasActiveHand(view.value))
const botRemovalDeferred = computed(() => {
  const bot = botToRemove.value
  return bot && (diceActive.value || (activeHand.value && hand.value?.players?.some((player) => player.user_id === bot.user_id)))
})
const myPlayer = computed(() => hand.value?.players?.find((player) => player.seat_index === mySeat.value))
const mySeatView = computed(() => seats.value.find((seat) => seat.seat_index === mySeat.value))
const currentAvatar = computed(() => portraitIndex(session.value?.avatar ?? mySeatView.value?.avatar, session.value?.userId))
const pendingLeave = computed(() => Boolean(mySeatView.value?.pending_leave))
const readyCount = computed(() => seats.value.filter((seat) => seat.status === 1 && seat.ready).length)
const showReadyCount = computed(() => phase.value === PHASE.ENDED || occupied.value === 4)
const showResult = computed(() => phase.value === PHASE.ENDED && !diceActive.value && (ended.value || !mySeatView.value?.ready))
const showHand = computed(() => Boolean(hand.value && !diceActive.value && (phase.value !== PHASE.ENDED || showResult.value)))
const portraitTable = computed(() => Boolean(isPortrait.value && tableId.value
  && (activeHand.value || showResult.value || (!seated.value && !ended.value))))
const showPortraitHand = computed(() => portraitTable.value && showHand.value && !showResult.value
  && (seated.value || Boolean(spectatorPlayer.value)))
provide(TILE_MATCH_CONTEXT, {
  enabled: computed(() => TILE_MATCH_ENABLED && portraitTable.value),
  face: matchingFace,
  inspect: (tile) => { matchingFace.value = tileFace(tile) },
})
const showReadiness = computed(() => Boolean(tableId.value && !activeHand.value && !ended.value))
const canReady = computed(() => showReadiness.value && seated.value && !pendingLeave.value && !mySeatView.value?.ready)
const canManageBots = computed(() => Boolean(
  seated.value && !mySeatView.value?.is_bot && !pendingLeave.value && !ended.value && view.value?.config?.enable_bots,
))
const enabled = computed(() => !busy.value && !closing.value && connection.value === 'online')
const canKickBots = computed(() => Boolean(
  enabled.value && !ended.value && (seated.value ? canManageBots.value : tableId.value && view.value?.config?.enable_bots),
))
const canChangeAvatar = computed(() => enabled.value && !activeHand.value && (seated.value
  ? !mySeatView.value?.ready && !pendingLeave.value
  : !lobbyAvatarLocked.value))
const diceRolling = computed(() => holdingDice.value || submittingDice.value || Boolean(prehand.value?.rolling))
const diceShowingResult = computed(() => Boolean(!prehand.value?.rolling && prehand.value?.animation_remaining_ms))
const canRoll = computed(() => Boolean(
  diceActive.value && prehand.value.stage < DICE_STAGE.DONE && seated.value && !pendingLeave.value
  && prehand.value.rolling_seat === mySeat.value && !diceShowingResult.value,
))
const canExchange = computed(() => Boolean(exchanging.value && seated.value && !pendingLeave.value && !myPlayer.value?.has_exchanged))
const canDingque = computed(() => !ended.value && seated.value && !pendingLeave.value && phase.value === PHASE.DINGQUE && !myPlayer.value?.has_dingque)
const myTurn = computed(() => !ended.value && !closing.value && seated.value && !pendingLeave.value
  && phase.value === PHASE.PLAYING && hand.value.acting_seat === mySeat.value)
const selectedTurnTile = computed(() => myTurn.value ? selectedTile.value : null)
const claim = computed(() => hand.value?.claim_window)
const canRespond = computed(() => Boolean(!ended.value && !closing.value && seated.value && !pendingLeave.value
  && claim.value?.options?.length && !claim.value.responded))
const showHandAction = computed(() => (portraitTable.value || isTouchLandscape.value)
  && (myTurn.value || canRespond.value || canDingque.value || canExchange.value))
const showThinking = computed(() => phase.value === PHASE.CLAIMING && !ended.value && !closing.value && !canRespond.value)
const turnOptionsDeadline = computed(() => myTurn.value ? hand.value.turn_options_deadline || 0 : 0)
const turnOptionsRemaining = computed(() => secondsUntil(turnOptionsDeadline.value))
const turnOptions = computed(() => {
  if (!myTurn.value || (turnOptionsDeadline.value && !turnOptionsRemaining.value)) return []
  return hand.value.turn_options || []
})
const directionDice = computed(() => exchanging.value || (diceActive.value && prehand.value.stage !== DICE_STAGE.DEALER))
const diceRoll = computed(() => {
  const stage = directionDice.value ? DICE_STAGE.DIRECTION : DICE_STAGE.DEALER
  return prehand.value?.rolls?.findLast((roll) => roll.stage === stage)
})
const resultDirection = computed(() => {
  if (!directionDice.value || !diceShowingResult.value || !diceRoll.value) return undefined
  const total = diceRoll.value.dice[0] + diceRoll.value.dice[1]
  if ([1, 3, 7, 11].includes(total)) return 0
  if ([2, 6, 10].includes(total)) return 1
  if ([4, 8, 12].includes(total)) return 2
})
const exchangeDirection = computed(() => EXCHANGE_DIRECTIONS[prehand.value?.exchange_direction ?? resultDirection.value] || '')
const needsDirectionReroll = computed(() => diceActive.value && prehand.value.stage === DICE_STAGE.DIRECTION
  && Boolean(diceRoll.value) && !exchangeDirection.value)
const exchangeCount = computed(() => hand.value?.players?.filter((player) => player.has_exchanged).length || 0)
const exchangeTargetSeat = computed(() => {
  const offset = [2, 1, 3][prehand.value?.exchange_direction]
  return canExchange.value && offset ? (mySeat.value + offset) % 4 : -1
})
const receivedTiles = computed(() => phase.value === PHASE.DINGQUE ? hand.value.my_received_tiles || [] : [])
const deadline = computed(() => {
  if (canRoll.value) return prehand.value.deadline
  if (canExchange.value) return hand.value.exchange_deadline
  if (canDingque.value) return hand.value.dingque_deadline
  if (canRespond.value) return claim.value.deadline
  return myTurn.value ? hand.value.deadline : 0
})
const remaining = computed(() => secondsUntil(deadline.value))
const heldDingqueSuit = computed(() => {
  if (!myPlayer.value?.has_dingque) return 0
  const suit = myPlayer.value.dingque_suit
  return (hand.value?.my_tiles || []).some((tile) => tile.suit === suit) ? suit : 0
})
const actionHintRaw = computed(() => hand.value?.action_hint || null)
const hintTilesInHand = computed(() => {
  const hint = actionHintRaw.value
  if (hint?.task !== HINT_TASK.EXCHANGE || hint.tiles?.length !== 3) return false
  const pool = (hand.value?.my_tiles || []).slice()
  return hint.tiles.every((tile) => {
    const index = pool.findIndex((own) => sameTile(own, tile))
    if (index < 0) return false
    pool.splice(index, 1)
    return true
  })
})
const hintValid = computed(() => {
  const hint = actionHintRaw.value
  if (!hint || !hintEnabled.value || !enabled.value || !seated.value || pendingLeave.value || ended.value) return false
  if (remaining.value <= 0) return false
  if (hint.task === HINT_TASK.EXCHANGE) return canExchange.value && hintTilesInHand.value
  if (hint.task === HINT_TASK.DINGQUE) return canDingque.value && hint.suit >= 1 && hint.suit <= 3
  if (hint.task === HINT_TASK.TURN) {
    if (!myTurn.value || !hint.tile) return false
    return hint.claim_kind ? Boolean(matchingOption(turnOptions.value, hint)) : discardable(hint.tile)
  }
  if (hint.task === HINT_TASK.CLAIM) {
    if (!canRespond.value || hint.window_id !== claim.value.window_id) return false
    return hint.claim_kind === 4 || Boolean(matchingOption(claim.value.options, hint))
  }
  return false
})
const actionHint = computed(() => (hintValid.value ? actionHintRaw.value : null))
const hintText = computed(() => {
  const hint = actionHint.value
  if (!hint) return ''
  if (hint.task === HINT_TASK.EXCHANGE) return `建议换出 ${hint.tiles.map(tileName).join('、')}`
  if (hint.task === HINT_TASK.DINGQUE) return `建议缺${SUITS[hint.suit - 1]}`
  if (hint.task !== HINT_TASK.TURN) return hint.claim_kind === 4 ? '建议过' : `建议${CLAIM_LABELS[hint.claim_kind]}`
  if (!hint.claim_kind) return `建议打 ${tileName(hint.tile)}`
  if (hint.claim_kind === 3) return '建议自摸胡'
  return `建议${CLAIM_LABELS[hint.claim_kind]} ${tileName(hint.tile)}`
})
const hintTiles = computed(() => {
  const hint = actionHint.value
  if (!hint) return emptyTiles
  if (hint.task === HINT_TASK.EXCHANGE) return hint.tiles
  if (hint.task === HINT_TASK.TURN && !hint.claim_kind) return [hint.tile]
  return emptyTiles
})
const stageLabel = computed(() => {
  if (ended.value) return '牌桌已关闭'
  if (closing.value) return '正在收桌'
  if (diceActive.value && prehand.value.stage === DICE_STAGE.DONE) return '准备发牌'
  if (diceActive.value) return prehand.value.stage === DICE_STAGE.DEALER ? '掷骰定庄' : '掷骰定方向'
  if (showThinking.value) return '对局中'
  if (phase.value === PHASE.ENDED && !showResult.value) return '准备阶段'
  return PHASE_LABELS[phase.value] || (tableId.value ? '准备阶段' : '大厅')
})
const ownPosition = computed(() => seated.value ? mySeat.value : Math.max(spectatorSeat.value, 0))

// Server seats advance from the viewer's south seat to east, north and west.
const positions = computed(() => {
  const get = (offset, position) => {
    const index = (ownPosition.value + offset) % 4
    const liveSeat = seats.value[index]
    const player = showHand.value ? hand.value.players?.find((p) => p.seat_index === index) : null
    const seat = showResult.value && player
      ? { ...liveSeat, ...player, status: 1 }
      : { ...liveSeat, has_dingque: showHand.value && liveSeat.has_dingque }
    const winIndex = showHand.value ? hand.value.wins?.findIndex((item) => item.seat === index) ?? -1 : -1
    const win = winIndex < 0 ? null : hand.value.wins[winIndex]
    return {
      position, seat, player, win,
      winSource: win ? winSourceName(win, hand.value.players?.length ? hand.value.players : seats.value) : '',
      winRank: winIndex + 1,
      settlement: showResult.value ? hand.value.settlement?.entries?.find((entry) => entry.seat_index === index) : null,
    }
  }
  return [get(2, 'north'), get(3, 'west'), get(1, 'east'), get(0, 'south')]
})
const opponentPositions = computed(() => positions.value.slice(0, 3))
const south = computed(() => positions.value[3])
const discardGroups = computed(() => {
  const [north, west, east, south] = positions.value
  return [east, north, west, south].map(({ position, seat }) => ({
    position,
    index: seat.seat_index,
    name: seat.seat_index === mySeat.value ? '我' : seat.nickname,
    tiles: hand.value?.discards?.[seat.seat_index] || [],
  }))
})
const names = computed(() => seats.value.map((seat) => playerName(seats.value, seat.seat_index)))
const diceScoreboard = computed(() => {
  const scores = new Map()
  for (const roll of prehand.value?.rolls || []) {
    if (roll.stage !== DICE_STAGE.DEALER) continue
    scores.set(roll.seat_index, { ...roll, total: roll.dice.reduce((total, value) => total + value, 0) })
  }
  return [...scores.values()]
})
const diceLabel = computed(() => {
  if (diceRolling.value) return ''
  if (!diceRoll.value) return ''
  const { seat_index: seat, dice } = diceRoll.value
  const score = `${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}`
  if (needsDirectionReroll.value) return `${score} · 庄家重掷`
  if (directionDice.value && exchangeDirection.value) return `${score} · 换给${exchangeDirection.value}`
  return `${names.value[seat]} · ${score}`
})
const dialogTitles = { close: '收桌', leave: '离座', bots: '机器人', removeBot: '请走机器人', avatar: '更换头像', sound: '声音设置', balance: '资源记录', settlement: '本手结算' }

const dock = computed(() => {
  if (ended.value) return { title: '牌桌已关闭', text: '可以查看结算或返回大厅。' }
  if (closing.value) return { title: '正在收桌', text: '系统正在保存结算，完成后会关闭牌桌。' }
  if (showResult.value) return {
    title: '本手结算',
    text: seated.value ? '点「开始下一手」后进入准备。' : '可以查看四家的亮牌和番数。',
  }
  if (!seated.value && !diceActive.value) return { title: '正在观战', text: '点击其他玩家头像切换视角。' }
  if (pendingLeave.value) return { title: '已申请离座', text: '接下来的操作由系统代打，本手结束后离座。' }
  if (diceActive.value && prehand.value.stage === DICE_STAGE.DONE) return { title: '准备发牌', text: `本手换给${exchangeDirection.value}` }
  if (diceActive.value) {
    const electing = prehand.value.stage === DICE_STAGE.DEALER
    let title = needsDirectionReroll.value ? '庄家重掷' : '掷骰定换牌方向'
    if (electing) title = prehand.value.round > 1 ? `并列重掷 · 第 ${prehand.value.round} 轮` : '掷骰定庄'
    return {
      title,
      text: canRoll.value
        ? '按住掷骰按钮，松手停在本次点数。'
        : diceShowingResult.value
          ? diceLabel.value
          : `${names.value[prehand.value.rolling_seat]} ${diceRolling.value ? '正在掷骰' : needsDirectionReroll.value ? '将重新掷骰' : '待掷骰'}`,
    }
  }
  if (exchanging.value) {
    return canExchange.value
      ? { title: `换三张 · 换给${exchangeDirection.value}`, text: `点选三张同花色的牌 · 已选 ${exchangeTiles.value.length}/3` }
      : { title: '已选好换出的牌', text: `${exchangeCount.value}/4 位玩家已确认` }
  }
  if (canDingque.value) return { title: '暗选缺门', text: '四家选定后，同时亮出缺门。' }
  if (phase.value === PHASE.DINGQUE) return { title: '缺门已选', text: '等待其他玩家选定后一起亮出。' }
  if (canRespond.value) return { title: claim.value.rob_kong ? '可以抢杠胡' : '请选择鸣牌', text: '' }
  if (showThinking.value) return { title: '对局中' }
  if (myTurn.value) return { title: '轮到你出牌', text: '双击手牌，或点选后点出牌。' }
  if (phase.value === PHASE.PLAYING) return { title: `等待 ${names.value[hand.value.acting_seat]} 出牌` }
  const readiness = `${readyCount.value}/4 位玩家已准备`
  return {
    title: mySeatView.value?.ready ? '已准备' : '准备开局',
    text: readiness,
  }
})

const dockNotice = computed(() => {
  if (!session.value) return ''
  if (notice.value || !portraitTable.value || connection.value === 'online') return notice.value
  return connection.value === 'retrying' ? '连接中断，正在重试' : '正在连接'
})
const compactDockText = computed(() => (
  (diceActive.value && !canRoll.value) || exchanging.value || pendingLeave.value ? dock.value.text : ''
))

function seatActive(seat) {
  return phase.value === PHASE.PLAYING && hand.value.acting_seat === seat.seat_index
}

function playerScore(seat) {
  if (!showHand.value || !hand.value.players?.some((player) => player.user_id === seat.user_id && player.seat_index === seat.seat_index)) return null
  return hand.value.scoreboard?.find((score) => score.seat_index === seat.seat_index)?.delta ?? null
}

function interactiveAvatar(seat) {
  const live = seats.value[seat.seat_index]
  if (!session.value || ended.value || !live?.user_id || live.user_id !== seat.user_id) return false
  if (seated.value) return !pendingLeave.value && !live.pending_leave
  return spectatorSeat.value >= 0 || canRemoveBot(seat)
}

async function openSeatAvatar(seat, event) {
  if (seated.value) {
    seatInteractions.value?.open(seat, event)
    return
  }
  seatInteractions.value?.dismiss(event.currentTarget)
  if (enabled.value && await setSpectatorSeat(seat.seat_index) && event.detail === 0) {
    const selected = document.querySelector('.arena .seat-portrait[aria-pressed="true"]')
    selected?.focus({ preventScroll: true })
  }
}

function openBotRemovalBubble(seat, trigger) {
  if (canRemoveBot(seat)) seatInteractions.value?.openRemove(seat, trigger)
}

function sendInteraction(kind, target) {
  return command(COMMAND.INTERACT, { interaction_kind: kind, ...(target ? { target_user_id: target } : {}) })
}

function isOwnSeat(seat) {
  return seated.value && seat.user_id === session.value?.userId
}

function secondsUntil(timestamp) {
  return Math.max(0, timestamp - now.value - clockOffset.value)
}

function discardable(tile) {
  return Boolean(tile && hand.value?.my_tiles?.some((own) => sameTile(own, tile)))
}

function dimmedByDingque(tile) {
  return Boolean(tile && heldDingqueSuit.value && tile.suit !== heldDingqueSuit.value)
}

function sameTile(left, right) {
  return Boolean(left && right && left.suit === right.suit && left.rank === right.rank)
}

function matchingOption(options, hint) {
  return (options || []).find((option) => option.kind === hint.claim_kind && sameTile(option.tile, hint.tile))
}

function isSuggestedOption(option, task) {
  const hint = actionHint.value
  return Boolean(hint && hint.task === task && hint.claim_kind === option.kind && sameTile(option.tile, hint.tile))
}

function handCommand(kind, fields = {}) {
  if (!enabled.value || !hand.value) return
  return command(kind, { hand_id: hand.value.hand_id, view_seq: view.value.seq, ...fields })
}

function discard(tile) {
  if (myTurn.value && discardable(tile)) return handCommand(COMMAND.DISCARD, { tile })
}

function handleClaim(option, window = null) {
  return handCommand(COMMAND.CLAIM, {
    claim_kind: option.kind,
    tile: option.tile,
    from_seat: option.from_seat,
    ...(window ? { window_id: window.window_id } : {}),
  })
}

function handlePass() {
  return handCommand(COMMAND.PASS, canRespond.value ? { window_id: claim.value.window_id } : {})
}

function acceptHint() {
  const hint = actionHint.value
  if (!hint || !enabled.value) return
  if (hint.task === HINT_TASK.EXCHANGE) return handCommand(COMMAND.EXCHANGE, { tiles: hint.tiles })
  if (hint.task === HINT_TASK.DINGQUE) return handCommand(COMMAND.DINGQUE, { dingque_suit: hint.suit })
  if (hint.task === HINT_TASK.TURN) {
    if (hint.claim_kind) {
      const option = matchingOption(turnOptions.value, hint)
      return option && handleClaim(option)
    }
    return discard(hint.tile)
  }
  if (hint.claim_kind === 4) return handlePass()
  const option = matchingOption(claim.value.options, hint)
  return option && handleClaim(option, claim.value)
}

async function rollDice() {
  if (!canRoll.value || !enabled.value || submittingDice.value) return
  submittingDice.value = true
  try {
    await command(COMMAND.ROLL_DICE, { hand_id: prehand.value.hand_id, view_seq: view.value.seq })
  } finally {
    submittingDice.value = false
  }
}

function exchangeHand() {
  if (!canExchange.value) return
  const hinted = actionHint.value?.task === HINT_TASK.EXCHANGE ? actionHint.value.tiles : null
  const tiles = exchangeTiles.value.length === 3 ? exchangeTiles.value : hinted
  if (tiles?.length === 3) return handCommand(COMMAND.EXCHANGE, { tiles })
}

function joinTable(id) {
  return command(COMMAND.JOIN, { table_id: id })
}

async function submitAuth() {
  const fields = { nickname: nickname.value.trim(), password: password.value }
  if (authMode.value === 'register') {
    const bytes = new TextEncoder().encode(fields.password).length
    if (bytes < 6 || bytes > 64) {
      notice.value = '密码长度须为 6–64 字节'
      return
    }
    fields.invite_code = inviteCode.value.trim()
  }
  if (await authenticate(authMode.value, fields)) {
    password.value = ''
    inviteCode.value = ''
  }
}

function switchAuth() {
  authMode.value = authMode.value === 'login' ? 'register' : 'login'
  password.value = ''
  notice.value = ''
}

async function openModal(name) {
  if (name === 'avatar' && !canChangeAvatar.value) return
  modal.value = name
  modalError.value = ''
  avatarStatus.value = ''
  audioStatus.value = ''
  modalLoading.value = name === 'bots' || name === 'balance' || name === 'avatar'
  const request = ++modalRequest
  await nextTick()
  if (request !== modalRequest) return
  if (dialog.value?.open) dialog.value.querySelector('[autofocus]')?.focus()
  else dialog.value?.showModal()
  try {
    if (name === 'bots') {
      bots.value = []
      botsController?.abort()
      botsController = new AbortController()
      const data = await botProfiles(botsController.signal)
      if (request === modalRequest) bots.value = data
    }
    if (name === 'balance') {
      const data = await accountData()
      if (request === modalRequest) account.value = data
    }
    if (name === 'avatar') await loadAvatar()
  } catch (error) {
    if (request === modalRequest) modalError.value = error.message
  } finally {
    if (request === modalRequest) modalLoading.value = false
  }
}

async function tryAudio() {
  if (!sound.value) {
    audioStatus.value = '请先打开一项声音。'
    return
  }
  const request = modalRequest
  audioPreviewing.value = true
  audioStatus.value = '正在启动声音…'
  try {
    const played = await previewAudio()
    if (request === modalRequest) audioStatus.value = played ? '已开始试听。' : '暂时无法播放，可以再点一次试听。'
  } catch {
    if (request === modalRequest) audioStatus.value = '暂时无法播放，可以再点一次试听。'
  } finally {
    audioPreviewing.value = false
  }
}

async function chooseAvatar(index) {
  if (!canChangeAvatar.value) return
  const request = modalRequest
  modalError.value = ''
  avatarStatus.value = '正在保存头像…'
  const saved = await saveAvatar(index)
  if (request !== modalRequest) return
  avatarStatus.value = saved ? `已换成${portraitNames[index]}头像` : ''
  if (!saved) {
    modalError.value = notice.value
    notice.value = ''
  }
}

function closeModal() {
  modalRequest += 1
  botsController?.abort()
  removeBotUserId.value = null
  modal.value = ''
  if (dialog.value?.open) dialog.value.close()
}

async function modalCommand(kind, fields, { dismiss = true } = {}) {
  const request = modalRequest
  modalError.value = ''
  const succeeded = await command(kind, fields)
  if (request !== modalRequest) return
  if (succeeded) {
    if (dismiss) closeModal()
  } else if (modal.value) {
    modalError.value = notice.value
    notice.value = ''
  }
}

function canRemoveBot(seat) {
  const liveBot = occupiedBots.value.get(seat.user_id)
  if (!liveBot || liveBot.seat_index !== seat.seat_index) return false
  return seated.value ? Boolean(canManageBots.value && !liveBot.pending_leave) : canKickBots.value
}

function openBotRemoval(seat) {
  if (!enabled.value || !canRemoveBot(seat)) return
  removeBotUserId.value = seat.user_id
  void openModal('removeBot')
}

async function kickBot() {
  const bot = botToRemove.value
  if (!bot) return
  if (seated.value) return modalCommand(COMMAND.REMOVE_BOT, { bot_user_id: bot.user_id })
  const request = modalRequest
  modalError.value = ''
  const succeeded = await command(COMMAND.RESERVE_BOT, { bot_user_id: bot.user_id })
  if (request !== modalRequest) return
  if (succeeded) return closeModal()
  if (!modal.value) return
  modalError.value = notice.value === '这只机器人已经离开牌桌' ? '该座位已被预定~' : notice.value
  notice.value = ''
}

watch(session, (current, previous) => {
  if (current?.userId !== previous?.userId) {
    closeModal()
    bots.value = []
    account.value = null
  }
})
watch(() => hand.value?.hand_id, () => { selectedTile.value = null })
watch([tableId, () => hand.value?.hand_id, ownPosition, portraitTable], () => { matchingFace.value = '' })
watch(tableId, (current) => {
  hintEnabled.value = true
  if (['bots', 'removeBot', 'close', 'leave', 'settlement'].includes(modal.value)) closeModal()
  if (current && isPortrait.value) window.scrollTo(0, 0)
}, { flush: 'post' })
watch(canRoll, (allowed) => { if (!allowed) holdingDice.value = false })

function syncTableLayout() {
  isPortrait.value = portraitQuery.matches
  isTouchLandscape.value = touchLandscapeQuery.matches
}

onMounted(() => {
  portraitQuery.addEventListener('change', syncTableLayout)
  touchLandscapeQuery.addEventListener('change', syncTableLayout)
  clockTimer = setInterval(() => { now.value = Math.floor(Date.now() / 1000) }, 200)
})
onUnmounted(() => {
  portraitQuery.removeEventListener('change', syncTableLayout)
  touchLandscapeQuery.removeEventListener('change', syncTableLayout)
  clearInterval(clockTimer)
  botsController?.abort()
})
</script>

<template>
  <div class="app-shell" :class="{ 'is-table-view': tableId, 'is-live-table-view': portraitTable }" @pointerdown.once="unlockSound" @keydown.once="unlockSound">
    <header class="app-header">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">
          <MahjongTile :tile="{ suit: 3, rank: 1 }" size="mini" decorative />
        </div>
        <div class="brand-copy">
          <h1>四川麻将</h1>
          <small>血战到底</small>
        </div>
      </div>
      <div v-if="tableId" class="table-topline">
        <h2 v-if="!portraitTable">{{ tableId }} 号房</h2>
        <div class="table-tools">
          <ThinkingIndicator v-if="showThinking" class="header-stage" />
          <span v-else-if="!portraitTable || stageLabel !== PHASE_LABELS[PHASE.PLAYING]" class="stage-pill header-stage" :class="{ 'stage-active': activeHand }">{{ stageLabel }}</span>
          <button
            v-if="seated && !ended" type="button" class="button quiet" aria-label="打法提示"
            :aria-pressed="hintEnabled" @click="hintEnabled = !hintEnabled"
          >
            <svg class="button-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 18h6M10 21h4" />
              <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.2 1.4 1.3 2.2h4.6c.1-.8.6-1.6 1.3-2.2A6 6 0 0 0 12 3Z" />
            </svg>
            提示{{ hintEnabled ? '开' : '关' }}
          </button>
          <button v-if="canManageBots" type="button" class="button quiet header-bots" :disabled="!enabled" @click="openModal('bots')">机器人</button>
          <button v-if="(!seated && !ended) || (portraitTable && ended)" type="button" class="button quiet" :disabled="busy" @click="returnToLobby">返回大厅</button>
        </div>
      </div>
      <div class="header-actions">
        <LandscapeMode v-if="tableId" :hide-control="portraitTable" />
        <button type="button" class="button quiet" aria-haspopup="dialog" @click="openModal('sound')">
          <svg class="button-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 9v6h4l5 4V5L8 9H4Z" />
            <path v-if="sound" d="M16 9a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12" />
            <path v-else d="m17 10 4 4m0-4-4 4" />
          </svg>
          声音
        </button>
        <button v-if="session" type="button" class="button quiet" @click="openModal('balance')">{{ coins === null ? '资源记录' : `${coins} 金币` }}</button>
      </div>
    </header>

    <main class="app-layout" :class="{ 'app-layout-auth': !session }">
      <section v-if="tableId" class="game-column game-column-table" aria-label="麻将牌桌">
        <div class="table-viewport">
          <div class="arena" :class="{ 'result-arena': showResult }">
            <div class="table-rail" aria-hidden="true"><div class="table-felt"></div></div>
            <SeatInteractions
              ref="seatInteractions" :view="view" :seats="seats" :user-id="session?.userId"
              :can-send="seated && !pendingLeave && !ended && enabled" :can-kick="canKickBots"
              :sound="sound" :play-interaction="playInteraction"
              @send="sendInteraction" @remove-bot="openBotRemoval"
            />
            <div class="arena-content">
              <div class="arena-table">
                <SeatPanel
                  v-for="{ position, seat, player, win, winRank, winSource, settlement } in opponentPositions"
                  :key="position"
                  :class="`seat-${position}`"
                  :seat="seat" :player="player" :position="position"
                  :ended="showResult" :win="win" :win-rank="winRank" :win-source="winSource" :settlement="settlement"
                  :latest-action="seatActions[seat.seat_index]"
                  :exchange-target="exchangeTargetSeat === seat.seat_index"
                  :active="seatActive(seat)"
                  :dealer="diceActive && seat.seat_index === prehand.dealer_seat"
                  :ready="showReadiness && !showResult ? seat.ready : null"
                  :score="playerScore(seat)"
                  :can-remove-bot="canRemoveBot(seat)" :bot-action-disabled="!enabled"
                  :bot-leaving="occupiedBots.get(seat.user_id)?.pending_leave"
                >
                  <template #portrait="{ src, nickname }">
                    <SeatAvatar
                      :src="src" :user-id="seat.user_id" :seat-index="seat.seat_index" :label="nickname"
                      :interactive="interactiveAvatar(seat)" :view-switch="!seated" :removable="canRemoveBot(seat)"
                      @open="openSeatAvatar(seat, $event)" @longpress="openBotRemovalBubble(seat, $event)"
                    />
                  </template>
                </SeatPanel>

                <div class="table-center">
                  <section v-if="showResult" class="result-heading" aria-label="本手亮牌">
                    <h3>全桌亮牌</h3>
                    <p>{{ REASONS[hand.settlement?.reason] || '本手结束' }}</p>
                  </section>
                  <div v-else-if="diceActive || exchanging" class="dice-tray">
                    <TableDice
                      :dice="diceRoll?.dice" :rolling="diceRolling"
                      :label="diceLabel"
                    />
                    <ul v-if="diceActive && diceScoreboard.length" class="dice-scores" aria-label="定庄点数">
                      <li
                        v-for="score in diceScoreboard" :key="score.seat_index"
                        :class="{ 'dice-score-dealer': score.seat_index === prehand.dealer_seat }"
                      >
                        <span>{{ names[score.seat_index] }}</span>
                        <strong>{{ score.total }}</strong>
                      </li>
                    </ul>
                  </div>
                  <DiscardRiver
                    v-else-if="showHand"
                    :key="hand.hand_id"
                    :groups="discardGroups" :last-discard="hand.last_discard" :claim="canRespond || !seated ? claim : null"
                    :wall-remaining="hand.wall_remaining"
                    :show-lanes="phase !== PHASE.DINGQUE"
                  />
                  <div v-else class="table-readout">
                    <strong>{{ showReadyCount ? readyCount : occupied }} / 4</strong>
                    <span>{{ showReadyCount ? '已准备' : '已入座' }}</span>
                  </div>
                </div>
              </div>

              <div class="south-zone">
                <SeatPanel
                  class="seat-south" :seat="south.seat" :player="south.player" position="south"
                  :self="isOwnSeat(south.seat)" :viewing="spectatorSeat === south.seat.seat_index" :active="seatActive(south.seat)"
                  :ended="showResult" :win="south.win" :win-rank="south.winRank" :win-source="south.winSource" :settlement="south.settlement"
                  :latest-action="seatActions[south.seat.seat_index]"
                  :dealer="diceActive && south.seat.seat_index === prehand.dealer_seat"
                  :ready="showReadiness && !showResult ? south.seat.ready : null"
                  :score="playerScore(south.seat)"
                  :can-remove-bot="canRemoveBot(south.seat)" :bot-action-disabled="!enabled"
                  :bot-leaving="occupiedBots.get(south.seat.user_id)?.pending_leave"
                >
                  <template #portrait="{ src, nickname }">
                    <SeatAvatar
                      :src="src" :user-id="south.seat.user_id" :seat-index="south.seat.seat_index" :label="nickname"
                      :interactive="interactiveAvatar(south.seat)" :view-switch="!seated" :removable="canRemoveBot(south.seat)"
                      :current-view="spectatorSeat === south.seat.seat_index"
                      @open="openSeatAvatar(south.seat, $event)" @longpress="openBotRemovalBubble(south.seat, $event)"
                    />
                  </template>
                </SeatPanel>
                <Teleport to="#portrait-hand" :disabled="!portraitTable" defer>
                  <div v-if="seated && showHand && !showResult" class="hand-area private-hand">
                    <div v-if="receivedTiles.length" class="exchange-received" aria-label="本手换入的牌">
                      <strong>换入</strong>
                      <MahjongTile v-for="(tile, index) in receivedTiles" :key="index" :tile="tile" size="mini" />
                    </div>
                    <HandMatrix
                      :tiles="hand.my_tiles || emptyTiles"
                      :drawn-tile="hand.my_drawn_tile"
                      :hand-key="hand.hand_id"
                      :compact="portraitTable"
                      :can-discard="myTurn && enabled"
                      :disabled="busy"
                      :dimmed="dimmedByDingque"
                      :exchange-active="exchanging"
                      :exchange-enabled="canExchange"
                      :suggested-tiles="hintTiles"
                      @select="selectedTile = $event"
                      @exchange-select="exchangeTiles = $event"
                      @discard="discard"
                    >
                      <template #actions>
                        <button
                          v-if="showHandAction"
                          type="button"
                          class="button primary hand-turn-action"
                          :disabled="!enabled || (selectedTurnTile ? !discardable(selectedTurnTile) : !actionHint)"
                          @click="selectedTurnTile ? discard(selectedTurnTile) : acceptHint()"
                        >{{ selectedTurnTile ? '打出' : '采纳' }}</button>
                      </template>
                    </HandMatrix>
                  </div>
                  <div v-else-if="spectatorPlayer && showHand && !showResult" class="hand-area spectator-area">
                    <section class="spectator-hand" :aria-label="`${spectatorPlayer.nickname}的手牌`">
                      <strong>{{ spectatorPlayer.nickname }}的手牌</strong>
                      <div class="spectator-tiles">
                        <MahjongTile v-for="(tile, index) in hand.my_tiles" :key="index" :tile="tile" size="hand" />
                      </div>
                    </section>
                  </div>
                </Teleport>
              </div>
            </div>
          </div>

          <div class="table-controls">
            <ActionDock
              :active="!closing && (canRoll || canExchange || canDingque || myTurn || canRespond)"
              :compact="portraitTable"
              :title="portraitTable && myTurn ? '轮到你' : dock.title"
              :description="portraitTable ? compactDockText : dock.text"
              :remaining="deadline && !ended ? remaining : null"
              :clock-label="portraitTable ? (myTurn ? '出牌' : canRespond ? '鸣牌' : '') : ''"
              :claim-remaining="turnOptions.length && turnOptionsDeadline ? turnOptionsRemaining : null"
              :claim-tile="canRespond ? claim.tile : null"
              :claim-source="canRespond ? names[claim.from_seat] : ''"
              :hint-text="hintText"
              :hint-visible="Boolean(actionHint)"
              :hide-hint-action="showHandAction"
              :notice="dockNotice"
              @accept-hint="acceptHint"
            >
              <template v-if="closing && !ended"></template>
              <template v-else-if="ended || !seated">
                <button v-if="!portraitTable && lastSettlement" type="button" class="button quiet" @click="openModal('settlement')">查看结算</button>
                <button v-if="!portraitTable && ended" type="button" class="button quiet" :disabled="busy" @click="returnToLobby">返回大厅</button>
              </template>
              <RollButton v-else-if="canRoll" :disabled="!enabled || remaining <= 0" @hold="holdingDice = $event" @roll="rollDice" />
              <button
                v-else-if="canExchange" type="button" class="button primary"
                :class="{ suggested: actionHint && actionHint.task === HINT_TASK.EXCHANGE }"
                :disabled="!enabled || (exchangeTiles.length !== 3 && !(actionHint && actionHint.task === HINT_TASK.EXCHANGE))"
                @click="exchangeHand"
              >
                确认换牌
              </button>
              <template v-else-if="canDingque">
                <button
                  v-for="(suit, index) in SUITS" :key="suit" type="button" class="button suit-button" :data-suit="index + 1"
                  :class="{ suggested: actionHint && actionHint.task === HINT_TASK.DINGQUE && actionHint.suit === index + 1 }"
                  :disabled="!enabled" @click="handCommand(COMMAND.DINGQUE, { dingque_suit: index + 1 })"
                >
                  缺{{ suit }} <small>{{ hand.my_tiles.filter((tile) => tile.suit === index + 1).length }} 张</small>
                </button>
              </template>
              <template v-else-if="canRespond">
                <button
                  type="button" class="button quiet"
                  :class="{ suggested: actionHint && actionHint.task === HINT_TASK.CLAIM && actionHint.claim_kind === 4 }"
                  :disabled="!enabled" @click="handlePass"
                >过</button>
                <button
                  v-for="option in claim.options" :key="option.kind" type="button" class="button primary"
                  :class="{ suggested: isSuggestedOption(option, HINT_TASK.CLAIM) }"
                  :disabled="!enabled" @click="handleClaim(option, claim)"
                >
                  {{ CLAIM_LABELS[option.kind] }} {{ tileName(option.tile) }}<small v-if="option.fan_total"> {{ option.fan_total }} 番</small>
                </button>
              </template>
              <template v-else-if="myTurn">
                <button v-if="turnOptions.length" type="button" class="button quiet" :disabled="!enabled" @click="handlePass">{{ portraitTable ? '过' : '继续出牌' }}</button>
                <button
                  v-for="option in turnOptions" :key="`${option.kind}-${option.tile.suit}-${option.tile.rank}`"
                  type="button" class="button quiet" :class="{ suggested: isSuggestedOption(option, HINT_TASK.TURN) }"
                  :disabled="!enabled" @click="handleClaim(option)"
                >{{ option.kind === 3 ? '胡 · 自摸' : `${CLAIM_LABELS[option.kind]} ${tileName(option.tile)}` }}</button>
                <button v-if="!showHandAction" type="button" class="button primary" :disabled="!enabled || !discardable(selectedTile)" @click="discard(selectedTile)">
                  {{ selectedTile && discardable(selectedTile) ? `打出 ${tileName(selectedTile)}` : '出牌' }}
                </button>
              </template>
              <template v-else-if="seated && showReadiness">
                <button v-if="!portraitTable && lastSettlement" type="button" class="button quiet" @click="openModal('settlement')">查看结算</button>
                <button type="button" class="button primary" :disabled="!enabled || !canReady" @click="command(COMMAND.READY)">
                  {{ mySeatView?.ready ? '已准备' : showResult ? '开始下一手' : '准备' }}
                </button>
              </template>
            </ActionDock>
            <div v-show="showPortraitHand" id="portrait-hand" class="portrait-hand"></div>
          </div>
        </div>
      </section>
      <RoomLobby
        v-else-if="session"
        :tables="tables" :leaderboard="leaderboard" :seated-table-id="seatedTableId" :enabled="enabled" :notice="notice"
        @create="createTable" @join="joinTable" @observe="observe"
      />

      <aside class="sidebar">
        <section v-if="!session" class="panel auth-panel" aria-labelledby="auth-title">
          <div class="panel-header">
            <h2 id="auth-title">{{ authMode === 'login' ? '登录' : '注册' }}</h2>
            <button type="button" class="button quiet" :disabled="busy" @click="switchAuth">{{ authMode === 'login' ? '创建账号' : '已有账号' }}</button>
          </div>
          <form class="auth-form" @submit.prevent="submitAuth">
            <label>昵称<input v-model="nickname" autocomplete="username" maxlength="24" placeholder="输入昵称" required></label>
            <label>密码<input v-model="password" type="password" maxlength="64" :autocomplete="authMode === 'login' ? 'current-password' : 'new-password'" :placeholder="authMode === 'register' ? '6–64 字节' : '输入密码'" required></label>
            <label v-if="authMode === 'register'">注册邀请码<input v-model="inviteCode" autocomplete="off" placeholder="服务设置的注册邀请码（如有）"></label>
            <button type="submit" class="button primary" :disabled="busy">{{ authMode === 'login' ? '登录' : '注册并登录' }}</button>
            <p v-if="notice" class="notice" role="status">{{ notice }}</p>
          </form>
        </section>

        <template v-else>
          <section v-if="!activeHand" class="panel profile-panel" aria-label="当前账号">
            <div class="profile-row">
              <button type="button" class="profile-avatar-button" aria-label="更换头像" :title="canChangeAvatar ? '更换头像' : '开桌前或两手之间可以更换头像'" :disabled="!canChangeAvatar" @click="openModal('avatar')">
                <img class="profile-avatar" :src="portraitUrl(currentAvatar)" alt="" width="38" height="38">
              </button>
              <div class="profile-copy">
                <strong>{{ session.nickname }}</strong>
                <small v-if="connection !== 'online'" class="muted" role="status">{{ connection === 'retrying' ? '连接中断，正在重试' : '正在连接' }}</small>
                <small v-else class="muted">{{ seated && !ended ? `${mySeat + 1} 号位` : tableId && !ended ? '观战中' : '大厅' }}</small>
              </div>
              <button v-if="!tableId" type="button" class="button quiet" :disabled="busy" @click="logout">退出</button>
              <div v-else-if="seated && !ended && (!pendingLeave || isHost)" class="profile-actions">
                <button v-if="!pendingLeave" type="button" class="button quiet" :disabled="!enabled" @click="openModal('leave')">离座</button>
                <button v-if="isHost" type="button" class="button danger" :disabled="!enabled" @click="openModal('close')">收桌</button>
              </div>
            </div>
          </section>

          <section v-if="tableId" class="panel round-panel" aria-labelledby="round-title">
            <div class="panel-header">
              <h2 id="round-title">牌桌积分</h2>
              <button v-if="lastSettlement" type="button" class="button quiet" @click="openModal('settlement')">最近结算</button>
            </div>
            <table class="score-list">
              <thead><tr><th scope="col">玩家</th><th scope="col">{{ activeHand ? '本手杠分' : '本手' }}</th><th scope="col">累计</th></tr></thead>
              <tbody>
                <tr v-for="seat in seats.filter((item) => item.status)" :key="seat.seat_index">
                  <th scope="row">{{ seat.nickname }}<small v-if="seat.seat_index === mySeat"> 你</small></th>
                  <td :class="playerScore(seat) < 0 ? 'negative' : 'positive'">{{ playerScore(seat) === null ? '—' : signed(playerScore(seat)) }}</td>
                  <td :class="seat.session_delta < 0 ? 'negative' : 'positive'">{{ signed(seat.session_delta) }}</td>
                </tr>
              </tbody>
            </table>
            <p v-if="!occupied" class="empty-state">暂无积分</p>
          </section>

          <section v-if="tableId" class="panel activity-panel" aria-labelledby="activity-title">
            <div class="panel-header"><h2 id="activity-title">对局动态</h2></div>
            <ul v-if="activity.length" class="activity-list">
              <li v-for="entry in activity" :key="entry.seq" :data-action="entry.action">
                <span v-if="entry.action" class="activity-action-label" aria-hidden="true">{{ activityActionLabels[entry.action] }}</span>
                <span v-else class="activity-marker" :class="{ 'activity-highlight': entry.kind === 27 }" aria-hidden="true"></span>
                <span class="activity-summary">{{ entry.text }}</span>
                <time v-if="entry.at">{{ timeFormat.format(entry.at * 1000) }}</time>
              </li>
            </ul>
            <p v-else class="empty-state">暂无对局动态</p>
          </section>
        </template>
      </aside>
    </main>

    <dialog ref="dialog" class="modal" aria-labelledby="modal-title" @close="closeModal">
      <div class="modal-header">
        <h2 id="modal-title">{{ dialogTitles[modal] }}</h2>
        <button type="button" class="button quiet" aria-label="关闭弹窗" autofocus @click="closeModal">×</button>
      </div>
      <div class="modal-body">
        <p v-if="modalLoading" role="status">正在加载…</p>
        <p v-if="modalError" class="notice" role="status">{{ modalError }}</p>
        <template v-if="modal === 'close'">
          <p>{{ activeHand ? '关闭牌桌会结束当前这手，并结算已产生的分数。' : '关闭后，所有玩家将离开这张牌桌。' }}</p>
          <div class="modal-actions"><button type="button" class="button danger" :disabled="!enabled" @click="modalCommand(COMMAND.CLOSE)">确认收桌</button></div>
        </template>
        <template v-if="modal === 'leave'">
          <p>{{ lastActiveHuman && activeHand ? '离座将结束本手并返回大厅。' : activeHand ? '申请离座后，本手剩余操作将由系统代打。' : '离座后将返回大厅。' }}</p>
          <div class="modal-actions"><button type="button" class="button primary" :disabled="!enabled" @click="modalCommand(COMMAND.LEAVE)">确认离座</button></div>
        </template>
        <div v-if="modal === 'sound'" class="audio-options">
          <label v-for="(label, channel) in audioChannels" :key="channel">
            <input type="checkbox" :checked="audioSettings[channel]" @change="toggleAudio(channel)">
            {{ label }}
          </label>
          <button type="button" class="button quiet" :disabled="audioPreviewing" @click="tryAudio">试听声音</button>
          <p v-if="audioStatus" role="status">{{ audioStatus }}</p>
        </div>
        <template v-if="modal === 'avatar'">
          <div class="avatar-picker" role="group" aria-label="可选头像">
            <button
              v-for="(name, index) in portraitNames" :key="index"
              type="button" class="avatar-choice" :aria-pressed="index === currentAvatar"
              :disabled="!canChangeAvatar || modalLoading" @click="chooseAvatar(index)"
            >
              <img :src="portraitUrl(index)" alt="" width="48" height="48">
              <span>{{ name }}</span>
            </button>
          </div>
          <p v-if="avatarStatus" role="status">{{ avatarStatus }}</p>
        </template>
        <template v-if="modal === 'bots' && !modalLoading">
          <div v-if="botGroups.length" class="modal-actions">
            <button
              type="button" class="button primary"
              :disabled="!canManageBots || !enabled || occupied === 4"
              @click="modalCommand(COMMAND.FILL_BOTS, {}, { dismiss: false })"
            >随机挑选</button>
          </div>
          <section
            v-for="[tier, choices] in botGroups" :key="tier"
            class="bot-tier" :data-tier="tier" :aria-label="tier ? `${tier} 级机器人` : '可选机器人'"
          >
            <h3 v-if="tier">{{ tier }} 级</h3>
            <ul class="bot-choices">
              <li v-for="bot in choices" :key="bot.bot_id">
                <button
                  type="button" class="bot-choice" :class="{ 'bot-choice-seated': bot.seat }"
                  :disabled="!canManageBots || !enabled || occupied === 4 || Boolean(bot.seat)"
                  @click="modalCommand(COMMAND.ADD_BOT, { bot_id: bot.bot_id }, { dismiss: false })"
                >
                  <img :src="portraitUrl(bot.avatar, bot.user_id)" alt="" width="44" height="44">
                  <strong>{{ bot.name }}</strong>
                  <small v-if="bot.seat">{{ bot.seat.pending_leave ? '本手后离开' : '已入座' }}</small>
                </button>
              </li>
            </ul>
          </section>
          <p v-if="botGroups.length" class="muted">
            {{ occupied === 4 ? '牌桌已坐满。' : '点选机器人加入牌桌。' }}长按牌桌上的机器人头像可以请走它。
          </p>
          <button v-else-if="modalError" type="button" class="button quiet" :disabled="!enabled" @click="openModal('bots')">重试</button>
          <p v-else class="muted">暂无机器人</p>
        </template>
        <template v-if="modal === 'removeBot'">
          <p v-if="!botToRemove">这只机器人已离开牌桌。</p>
          <p v-else-if="botToRemove.pending_leave">{{ botToRemove.nickname }} 会打完本手再离开。</p>
          <template v-else>
            <p>请走 {{ botToRemove.nickname }}？{{ botRemovalDeferred ? '它会打完本手再离开。' : '' }}</p>
            <div class="modal-actions">
              <button type="button" class="button danger" :disabled="!canKickBots" @click="kickBot">请走</button>
            </div>
          </template>
        </template>
        <template v-if="modal === 'settlement' && lastSettlement">
          <p class="muted">{{ REASONS[lastSettlement.settlement.reason] }}</p>
          <SettlementDetails :settlement="lastSettlement.settlement" :seats="lastSettlement.seats" :wins="lastSettlement.wins" :user-id="session?.userId" />
        </template>
        <template v-if="modal === 'balance' && account && !modalLoading">
          <p>当前金币 <strong>{{ account.ledger.resource }}</strong></p>
          <h3>最近结算</h3>
          <ul v-if="account.settlements.length" class="history-list">
            <li v-for="entry in account.settlements" :key="entry.hand_id">
              <span>{{ new Date(entry.create_time * 1000).toLocaleString('zh-CN') }} · {{ REASONS[entry.end_reason] }}</span>
              <strong :class="entry.delta_coins < 0 ? 'negative' : 'positive'">{{ signed(entry.delta_coins) }}</strong>
            </li>
          </ul>
          <p v-else class="muted">暂无结算记录</p>
        </template>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.result-arena .arena-content {
  grid-template-columns: minmax(0, 1fr) minmax(155px, .7fr) minmax(0, 1fr);
}

.result-heading {
  display: grid;
  justify-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 12px 22px;
  border: 1px solid #d7ba869e;
  border-radius: 9px;
  background: #184238d9;
  box-shadow: inset 0 0 0 2px #d9c59726;
}

.result-heading h3 { color: #ffedc6; font: 850 calc(clamp(21px, 2.3vw, 29px) + var(--table-font-increase, 0px))/1.1 var(--serif); }
.result-heading p { color: #e4dec2; font-size: calc(13px + var(--table-font-increase, 0px)); }

.exchange-received {
  display: flex;
  align-items: center;
  gap: 4px;
  width: fit-content;
  margin-bottom: 6px;
  padding: 4px 7px;
  border: 1px solid #d9ba826b;
  border-radius: 6px;
  background: #1a4538;
  color: #fbe6bf;
}

.exchange-received strong { margin-right: 3px; font-size: calc(12px + var(--table-font-increase, 0px)); }

.dice-tray {
  display: grid;
  justify-items: center;
  min-width: 0;
  max-width: 100%;
  gap: 10px;
}

.dice-scores {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px;
}

.dice-scores li {
  display: flex;
  align-items: center;
  max-width: 125px;
  min-width: 0;
  gap: 5px;
  padding: 4px 7px;
  border: 1px solid #cdb9856e;
  border-radius: 6px;
  background: #1a4538;
  color: #f9edd3;
  font-size: calc(12px + var(--table-font-increase, 0px));
}

.dice-scores li span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dice-scores li.dice-score-dealer {
  border-color: #f6d493;
  background: #554629;
}

.audio-options { display: grid; gap: 8px; }
.audio-options label { display: flex; align-items: center; gap: 6px; }
.audio-options input { width: auto; min-height: auto; }
.audio-options .button { justify-self: start; }
.profile-avatar-button:disabled { cursor: default; opacity: .55; }

.app-layout-auth { grid-template-columns: minmax(0, 430px); justify-content: center; }
.spectator-hand {
  grid-area: hand-tiles;
  min-width: 0;
  color: #f5e7ca;
  font-size: calc(13px + var(--table-font-increase, 0px));
}
.spectator-tiles {
  --tile-width: clamp(23px, 4.6vw, 42px);
  display: flex;
  gap: 3px;
  overflow-x: auto;
  padding: 5px 1px;
}

@media (max-width: 570px) {
  .result-arena .arena-content {
    grid-template-areas: 'center center' 'north north' 'west east' 'south south';
    grid-template-rows: repeat(4, auto);
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 8px;
  }
  .result-arena .table-center { min-height: 0; }
  .result-arena .result-heading { padding: 8px 17px; }
  .dice-tray { gap: 6px; }
  .dice-scores li { max-width: 86px; font-size: 10px; }
}

@media (orientation: landscape) and (max-height: 520px) {
  .spectator-tiles {
    --tile-width: clamp(23px, calc((100dvh - var(--table-bottom-inset)) * .09), 42px);
    padding-block: 1px;
  }
  .result-arena .arena-content {
    --table-reveal-size: clamp(15px, min(6dvh, 2.9vw), 28px);
    --table-reveal-gap: 2px;
    grid-template-areas: 'center center' 'west north' 'south east';
    grid-template-rows: auto auto auto;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px 8px;
  }
  .result-arena .arena-table > .seat-north,
  .result-arena .south-zone { align-self: center; }
  .result-arena .result-heading { display: flex; align-items: baseline; gap: 8px; padding: 4px 12px; }
  .result-heading h3 { font-size: 20px; }
  .result-heading p { font-size: 12px; }
}
</style>
