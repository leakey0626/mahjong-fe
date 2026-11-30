import { computed, onMounted, onUnmounted, ref } from 'vue'
import { api } from './api.js'
import { COMMAND, describeEvent, hasActiveHand } from './game.js'
import { ArenaAudio } from './domain/tex-audio.js'

const SESSION_KEY = 'mahjong-session'
const soundFiles = { 20: 'deal', 25: 'action' }
const SEAT_ACTION_DURATION = 1650
const meldActions = { 1: 'pong', 2: 'kong', 3: 'kong', 4: 'kong' }

function seatActionType(event) {
  if (event.kind === 31) return meldActions[event.payload?.kind]
  if (event.kind === 32) return 'win'
}

function storedSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY))
    if (saved?.token && saved.userId) return saved
  } catch {
    return null
  }
  return null
}

export function useMahjong() {
  const session = ref(storedSession())
  const view = ref(null)
  const tables = ref([])
  const leaderboard = ref([])
  const seatedTableId = ref('')
  const lobbyAvatarLocked = ref(false)
  const activity = ref([])
  const connection = ref('connecting')
  const busy = ref(false)
  const notice = ref('')
  const clockOffset = ref(0)
  const coins = ref(null)
  const lastSettlement = ref(null)
  const seatActions = ref({})
  const audio = new ArenaAudio()
  const audioSettings = ref({
    music: audio.enabled('music'),
    effects: audio.enabled('effects'),
    voice: audio.enabled('voice'),
  })
  const sound = computed(() => Object.values(audioSettings.value).some(Boolean))
  const tableId = computed(() => view.value?.table_id || '')
  let timer
  let pollController
  let avatarController
  let epoch = 0
  let stopped = false
  let eventCursor = 0
  const activityNames = new Map()
  const heardEvents = new Set()
  const seatActionTimers = new Map()

  function unlockSound() {
    audio.unlock({ playbackSession: true })
  }

  function toggleAudio(channel) {
    const enabled = !audioSettings.value[channel]
    audioSettings.value[channel] = enabled
    audio.setEnabled(channel, enabled)
  }

  async function previewAudio() {
    let timeout
    try {
      return await Promise.race([
        audio.preview(),
        new Promise((resolve) => { timeout = setTimeout(() => resolve(false), 4500) }),
      ])
    } finally {
      clearTimeout(timeout)
    }
  }

  function playInteraction(payload) {
    audio.interaction(payload)
  }

  function stopPoll() {
    clearTimeout(timer)
    pollController?.abort()
    pollController = null
  }

  function clearSeatActions() {
    for (const timer of seatActionTimers.values()) clearTimeout(timer)
    seatActionTimers.clear()
    seatActions.value = {}
  }

  function showSeatAction(event, action) {
    const { seat_index: seat } = event.payload
    seatActions.value[seat] = { seq: event.seq, action }
    clearTimeout(seatActionTimers.get(seat))
    seatActionTimers.set(seat, setTimeout(() => {
      delete seatActions.value[seat]
      seatActionTimers.delete(seat)
    }, SEAT_ACTION_DURATION))
  }

  function resetRoomHistory() {
    clearSeatActions()
    audio.clearTableActions()
    activity.value = []
    lastSettlement.value = null
    activityNames.clear()
    heardEvents.clear()
    eventCursor = 0
  }

  function enterLobby(message = '') {
    resetRoomHistory()
    view.value = null
    tables.value = []
    leaderboard.value = []
    seatedTableId.value = ''
    lobbyAvatarLocked.value = false
    audio.setInGame(false)
    connection.value = 'connecting'
    notice.value = message
  }

  function resetSession(message = '') {
    stopPoll()
    avatarController?.abort()
    epoch += 1
    session.value = null
    coins.value = null
    enterLobby(message)
    localStorage.removeItem(SESSION_KEY)
  }

  function acceptAccount(next) {
    if (next?.my_coins !== undefined) coins.value = next.my_coins
    if (next?.server_time) clockOffset.value = next.server_time - Math.floor(Date.now() / 1000)
  }

  function accept(next, { quiet = false, readEvents = false } = {}) {
    if (!next) return
    const previous = view.value
    const changedTable = previous?.table_id !== next.table_id
    const resetHistory = changedTable || (previous && next.seq < previous.seq)
    if (resetHistory) resetRoomHistory()
    else if (previous?.hand?.hand_id !== next.hand?.hand_id) clearSeatActions()
    // Command responses contain only the events produced by the command.
    if (readEvents) eventCursor = next.seq
    const events = next.events || []
    const known = new Set(activity.value.map((entry) => entry.seq))
    for (const player of [...next.seats, ...(next.hand?.players || [])]) {
      if (player.user_id && player.nickname) activityNames.set(player.user_id, player.nickname)
    }
    const occupants = next.seats.map((seat) => seat.user_id)
    const entries = []
    for (const event of events.slice().reverse()) {
      const index = event.payload?.seat_index
      const userId = event.payload?.user_id || occupants[index]
      const text = describeEvent(event, activityNames.get(userId))
      if (text && !known.has(event.seq)) {
        entries.push({ seq: event.seq, at: event.at, kind: event.kind, text, action: seatActionType(event) })
      }
      if (event.kind === 2) occupants[index] = null
      if (event.kind === 4) occupants[index] = userId
    }
    if (entries.length) {
      activity.value = [...entries, ...activity.value].sort((older, newer) => newer.seq - older.seq).slice(0, 32)
    }
    const recentSounds = events.filter((event) => (soundFiles[event.kind] || [26, 31, 32].includes(event.kind))
      && event.at >= next.server_time - 2 && !heardEvents.has(event.seq))
    for (const event of recentSounds) heardEvents.add(event.seq)
    while (heardEvents.size > 128) heardEvents.delete(heardEvents.values().next().value)
    if (!quiet && !resetHistory) {
      let meldAction
      let win = false
      for (const event of recentSounds) {
        const action = seatActionType(event)
        if (!action || event.payload?.hand_id !== next.hand?.hand_id) continue
        showSeatAction(event, action)
        if (action === 'win') win = true
        else meldAction = action
      }
      const myTurn = recentSounds.some((event) => event.kind === 26 && event.payload?.seat_index === next.my_seat)
      const latestSound = recentSounds.findLast((event) => soundFiles[event.kind])
      const actions = []
      if (meldAction) actions.push(meldAction)
      if (win) actions.push('win')
      if (actions.length) audio.playTableActions(actions)
      else if (myTurn) audio.playTurnCue()
      else if (latestSound) audio.effect(soundFiles[latestSound.kind])
    }
    const settled = events.findLast((event) => event.kind === 27 && event.payload?.settlement)
    if (next.hand?.settlement) {
      const resultSeats = next.hand.players?.length ? next.hand.players : next.seats
      lastSettlement.value = { settlement: next.hand.settlement, seats: resultSeats, wins: next.hand.wins, seq: next.seq }
    } else if (settled && settled.seq > (lastSettlement.value?.seq || 0)) {
      const settledHand = previous?.hand?.hand_id === settled.payload.settlement.hand_id ? previous.hand : null
      lastSettlement.value = {
        settlement: settled.payload.settlement,
        seats: settledHand?.players?.length ? settledHand.players : next.seats,
        wins: settledHand?.wins,
        seq: settled.seq,
      }
    }
    acceptAccount(next)
    view.value = next
    audio.setInGame(Boolean(next.table_id && !next.table_ended && (next.hand || next.prehand)))
    connection.value = 'online'
  }

  async function readView({ id = '', since = 0, snapshot = false, perspective } = {}, signal) {
    const query = new URLSearchParams()
    if (id) {
      query.set('tableId', id)
      if (perspective !== undefined) query.set('spectatorSeat', perspective)
    }
    if (snapshot) query.set('snapshot', '1')
    else if (since) query.set('sinceSeq', String(since))
    return (await api(`/view?${query}`, { token: session.value.token, signal })).view
  }

  async function refreshLobby(signal) {
    const token = session.value.token
    const [data, own, ranking] = await Promise.all([
      api('/tables', { token, signal }),
      readView({ snapshot: true }, signal),
      api('/leaderboard', { token, signal }),
    ])
    if (signal.aborted || session.value?.token !== token || tableId.value) return
    tables.value = data.tables || []
    leaderboard.value = ranking.entries || []
    seatedTableId.value = own?.my_seat >= 0 && !own.table_ended ? own.table_id : ''
    const seat = own?.seats?.[own.my_seat]
    lobbyAvatarLocked.value = Boolean(seatedTableId.value && (hasActiveHand(own) || seat?.ready || seat?.pending_leave))
    acceptAccount(own)
    connection.value = 'online'
  }

  function handleSessionError(error) {
    if (error.code !== 10005) return false
    resetSession(error.message)
    return true
  }

  function schedule(delay) {
    const current = view.value
    const prehand = current?.prehand && current.prehand.hand_id !== current.hand?.hand_id
    let interval = 2500
    if (current && !document.hidden) interval = prehand ? 200 : 650
    clearTimeout(timer)
    if (!stopped && session.value && !busy.value && !view.value?.table_ended) {
      timer = setTimeout(poll, delay ?? interval)
    }
  }

  async function poll() {
    if (!session.value || busy.value || stopped) return
    const mark = epoch
    const controller = new AbortController()
    pollController = controller
    let failed = false
    try {
      const previous = view.value
      if (!previous) {
        await refreshLobby(controller.signal)
        return
      }
      const watching = previous.my_seat < 0
      const id = previous.table_id
      const perspective = watching ? previous.spectator_seat_index ?? 'auto' : undefined
      let next = await readView({ id, since: eventCursor, perspective }, controller.signal)
      if (mark !== epoch || controller.signal.aborted) return
      if (next.seq < previous.seq) {
        next = await readView({ id, snapshot: true, perspective }, controller.signal)
      }
      if (mark !== epoch || controller.signal.aborted) return
      const pendingLeave = previous.seats[previous.my_seat]?.pending_leave
      if (next.table_ended && (watching || pendingLeave)) {
        enterLobby(watching ? '房间已关闭。' : '')
        await refreshLobby(controller.signal)
      } else if (!watching && !next.table_ended && next.my_seat < 0) {
        enterLobby()
        await refreshLobby(controller.signal)
      } else {
        accept(next, { quiet: connection.value !== 'online', readEvents: true })
      }
    } catch (error) {
      if (mark !== epoch || controller.signal.aborted || handleSessionError(error)) return
      if (error.code === 20015 && tableId.value) {
        try {
          enterLobby(error.message)
          await refreshLobby(controller.signal)
        } catch (refreshError) {
          if (mark !== epoch || controller.signal.aborted || handleSessionError(refreshError)) return
          failed = true
        }
      } else {
        failed = true
      }
      if (failed) connection.value = 'retrying'
    } finally {
      if (pollController === controller) pollController = null
      if (mark === epoch && !controller.signal.aborted) schedule(failed ? 1800 : undefined)
    }
  }

  async function mutate(task) {
    if (busy.value) return false
    unlockSound()
    audio.effect('click')
    busy.value = true
    notice.value = ''
    stopPoll()
    epoch += 1
    try {
      await task()
      return true
    } catch (error) {
      if (!handleSessionError(error)) notice.value = error.message || '操作失败，请稍后再试'
      return false
    } finally {
      busy.value = false
      schedule(0)
    }
  }

  function authenticate(mode, fields) {
    return mutate(async () => {
      let data
      try {
        data = await api(`/${mode}`, { body: fields })
      } catch (error) {
        if (mode === 'login' && error.code === 10005) throw new Error('昵称或密码有误')
        throw error
      }
      session.value = { token: data.token, userId: data.user_id, nickname: fields.nickname, avatar: data.avatar }
      localStorage.setItem(SESSION_KEY, JSON.stringify(session.value))
      enterLobby()
      acceptAccount(data.view)
    })
  }

  function logout() {
    return mutate(async () => {
      try {
        await api('/logout', { token: session.value.token, method: 'POST' })
      } catch (error) {
        if (error.code !== 10005) throw error
      }
      resetSession()
    })
  }

  function rememberAvatar(avatar) {
    if (session.value.avatar === avatar) return
    session.value = { ...session.value, avatar }
    localStorage.setItem(SESSION_KEY, JSON.stringify(session.value))
  }

  async function loadAvatar() {
    const current = session.value
    if (!current) return
    avatarController?.abort()
    const controller = new AbortController()
    avatarController = controller
    const { signal } = controller
    try {
      const { avatar } = await api('/me/avatar', { token: current.token, signal })
      if (session.value === current && !signal.aborted) rememberAvatar(avatar)
    } catch (error) {
      if (session.value === current && !signal.aborted) handleSessionError(error)
      throw error
    } finally {
      if (avatarController === controller) avatarController = null
    }
  }

  function saveAvatar(index) {
    return mutate(async () => {
      avatarController?.abort()
      const { avatar } = await api('/me/avatar', { token: session.value.token, method: 'PUT', body: { avatar: index } })
      rememberAvatar(avatar)
    })
  }

  function createTable() {
    return mutate(async () => {
      const data = await api('/tables', {
        token: session.value.token, body: {},
      })
      accept(data.view, { readEvents: true })
    })
  }

  function observe(id) {
    return mutate(() => readSpectator(id, 'auto'))
  }

  function returnToLobby() {
    return mutate(() => enterLobby())
  }

  function setSpectatorSeat(seat) {
    if (!tableId.value || view.value.my_seat >= 0 || view.value.table_ended || view.value.spectator_seat_index === seat) return
    return mutate(() => readSpectator(tableId.value, seat, true))
  }

  async function readSpectator(id, perspective, snapshot = false) {
    try {
      const next = await readView({ id, perspective, snapshot })
      if (next.table_ended) enterLobby('房间已关闭。')
      else accept(next, { quiet: true, readEvents: !snapshot })
    } catch (error) {
      if (error.code !== 20015) throw error
      enterLobby(error.message)
    }
  }

  function command(kind, fields = {}) {
    return mutate(async () => {
      const current = view.value
      const id = fields.table_id || current?.table_id || ''
      const target = id === current?.table_id ? current : await readView({ id, snapshot: true })
      if (kind === COMMAND.JOIN && target.my_seat >= 0 && !target.table_ended) {
        accept(target, { quiet: true, readEvents: true })
        return
      }
      const body = {
        seq: target.next_command_seq,
        kind,
        ...(id ? { table_id: id } : {}),
        ...fields,
      }
      try {
        const data = await api('/commands', { token: session.value.token, body })
        const next = data.result?.view
        accept(next)
        if (kind === COMMAND.LEAVE && next && (next.table_ended || next.my_seat < 0)) {
          enterLobby()
        }
      } catch (error) {
        if (kind !== COMMAND.JOIN) accept(error.response?.result?.view)
        throw error
      }
    })
  }

  async function accountData() {
    const token = session.value?.token
    try {
      const [ledger, history] = await Promise.all([
        api('/ledger', { token }), api('/settlements?limit=20', { token }),
      ])
      if (session.value?.token === token) coins.value = ledger.resource
      return { ledger, settlements: history.settlements || [] }
    } catch (error) {
      if (session.value?.token === token) handleSessionError(error)
      throw error
    }
  }

  function botProfiles(signal) {
    return api('/system-bots', { token: session.value?.token, signal })
      .then((data) => data.bots || [])
      .catch((error) => {
        if (!signal?.aborted) handleSessionError(error)
        throw error
      })
  }

  function visibilityChanged() {
    if (busy.value) return
    if (!pollController) schedule(document.hidden ? 2500 : 0)
  }

  onMounted(() => {
    const url = new URL(location.href)
    if (url.searchParams.has('table')) {
      url.searchParams.delete('table')
      history.replaceState(history.state, '', url)
    }
    document.addEventListener('visibilitychange', visibilityChanged)
    schedule(0)
    if (session.value) loadAvatar().catch(() => {})
  })
  onUnmounted(() => {
    stopped = true
    stopPoll()
    clearSeatActions()
    avatarController?.abort()
    audio.destroy()
    document.removeEventListener('visibilitychange', visibilityChanged)
  })

  return {
    session, view, tables, leaderboard, seatedTableId, lobbyAvatarLocked, activity, connection, busy, notice, clockOffset, coins, lastSettlement, seatActions, sound, audioSettings,
    authenticate, logout, loadAvatar, saveAvatar, createTable, observe, returnToLobby, command, accountData, botProfiles, unlockSound, toggleAudio, previewAudio, playInteraction, setSpectatorSeat,
  }
}
