import { computed, onMounted, onUnmounted, ref } from 'vue'
import { api } from './api.js'
import { COMMAND, describeEvent } from './game.js'
import { ArenaAudio } from './domain/tex-audio.js'

const SESSION_KEY = 'mahjong-session'
const PERSPECTIVE_KEY = 'mahjong-spectator'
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

function linkedTable() {
  return new URL(location.href).searchParams.get('table') || ''
}

export function useMahjong() {
  const session = ref(storedSession())
  const view = ref(null)
  const tables = ref([])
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
  let spectatorPreference
  let timer
  let pollController
  let avatarController
  let epoch = 0
  let stopped = false
  let lobbyRefresh = 0
  let eventCursor = 0
  const activityNames = new Map()
  const heardEvents = new Set()
  const seatActionTimers = new Map()

  function setTableLink(id = '') {
    const url = new URL(location.href)
    if (id) url.searchParams.set('table', id)
    else url.searchParams.delete('table')
    if (url.href !== location.href) history.replaceState(null, '', url)
  }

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

  function resetSession(message = '') {
    stopPoll()
    clearSeatActions()
    avatarController?.abort()
    epoch += 1
    session.value = null
    view.value = null
    tables.value = []
    activity.value = []
    coins.value = null
    lastSettlement.value = null
    activityNames.clear()
    heardEvents.clear()
    eventCursor = 0
    spectatorPreference = undefined
    audio.setInGame(false)
    localStorage.removeItem(SESSION_KEY)
    connection.value = 'connecting'
    notice.value = message
  }

  function accept(next, { quiet = false, readEvents = false } = {}) {
    if (!next) return
    const previous = view.value
    const changedTable = previous?.table_id !== next.table_id
    const resetHistory = changedTable || (previous && next.seq < previous.seq)
    if (resetHistory || previous?.hand?.hand_id !== next.hand?.hand_id) clearSeatActions()
    if (resetHistory) {
      activity.value = []
      lastSettlement.value = null
      lobbyRefresh = 0
      activityNames.clear()
      heardEvents.clear()
      eventCursor = 0
    }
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
      let meld = false
      let win = false
      for (const event of recentSounds) {
        const action = seatActionType(event)
        if (!action || event.payload?.hand_id !== next.hand?.hand_id) continue
        showSeatAction(event, action)
        if (action === 'win') win = true
        else meld = true
      }
      const myTurn = recentSounds.some((event) => event.kind === 26 && event.payload?.seat_index === next.my_seat)
      const latestSound = recentSounds.findLast((event) => soundFiles[event.kind])
      if (meld) audio.effect('meld')
      if (win) audio.effect('win', meld ? 210 : 0)
      if (!meld && !win) {
        if (myTurn) audio.playTurnCue()
        else if (latestSound) audio.effect(soundFiles[latestSound.kind])
      }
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
    if (next.my_coins !== undefined) coins.value = next.my_coins
    if (next.server_time) clockOffset.value = next.server_time - Math.floor(Date.now() / 1000)
    view.value = next
    audio.setInGame(Boolean(next.table_id && !next.table_ended && (next.hand || next.prehand)))
    setTableLink(next.table_id)
    connection.value = 'online'
  }

  function savedPerspective(id) {
    try {
      const saved = spectatorPreference ?? JSON.parse(sessionStorage.getItem(PERSPECTIVE_KEY))
      if (saved?.table === id && saved.user === session.value?.userId) return saved.seat
    } catch {
      return undefined
    }
  }

  function viewPath({ id = tableId.value, since = eventCursor, snapshot = false, perspective = savedPerspective(id) } = {}) {
    const query = new URLSearchParams()
    if (id) {
      query.set('tableId', id)
      query.set('spectatorSeat', perspective ?? 'auto')
    }
    if (snapshot) query.set('snapshot', '1')
    else if (since) query.set('sinceSeq', String(since))
    return `/view?${query}`
  }

  async function readView(options, signal) {
    return (await api(viewPath(options), { token: session.value.token, signal })).view
  }

  async function refreshTables(signal, force = false) {
    if (tableId.value || (!force && Date.now() - lobbyRefresh < 3000)) return
    const token = session.value.token
    const data = await api('/tables', { token, signal })
    if (!signal?.aborted && session.value?.token === token && !tableId.value) {
      tables.value = data.tables || []
      lobbyRefresh = Date.now()
    }
  }

  async function readInitial(signal) {
    const desired = linkedTable()
    const own = await readView({ id: '', snapshot: true }, signal)
    if (own.table_id) {
      if (desired && desired !== own.table_id) notice.value = `已返回你入座的 ${own.table_id} 号牌桌。`
      return own
    }
    if (!desired) return own
    try {
      return await readView({ id: desired, since: 0 }, signal)
    } catch (error) {
      if (error.code !== 20015) throw error
      notice.value = error.message
      return own
    }
  }

  function handleSessionError(error) {
    if (error.code !== 10005) return false
    resetSession(error.message)
    return true
  }

  function schedule(delay) {
    const current = view.value
    const prehand = current?.prehand && current.prehand.hand_id !== current.hand?.hand_id
    const interval = document.hidden ? 2500 : prehand ? 200 : 650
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
      let next = view.value ? await readView({}, controller.signal) : await readInitial(controller.signal)
      if (mark !== epoch || controller.signal.aborted) return
      const previous = view.value
      if (previous?.table_id === next.table_id && next.seq < previous.seq) {
        next = await readView({ id: next.table_id, snapshot: true }, controller.signal)
      }
      if (mark !== epoch || controller.signal.aborted) return
      const previousSeat = previous?.seats?.[previous.my_seat]
      const left = previous?.my_seat >= 0 && next.my_seat < 0
      const closedAfterLeaving = previousSeat?.pending_leave && next.table_ended
      const settled = next.hand?.settlement || next.events?.some((event) => event.kind === 27)
      if (closedAfterLeaving || (left && !next.table_ended && !settled)) {
        next = await readView({ id: '', snapshot: true }, controller.signal)
      }
      if (mark !== epoch || controller.signal.aborted) return
      accept(next, { quiet: connection.value !== 'online', readEvents: true })
      await refreshTables(controller.signal)
    } catch (error) {
      if (mark !== epoch || controller.signal.aborted || handleSessionError(error)) return
      if (error.code === 20015) {
        try {
          const next = await readView({ id: '', snapshot: true }, controller.signal)
          if (mark !== epoch || controller.signal.aborted) return
          accept(next, { quiet: true, readEvents: true })
          notice.value = error.message
          await refreshTables(controller.signal, true)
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
      const desired = linkedTable()
      if (data.view && (!desired || desired === data.view.table_id)) {
        accept(data.view, { quiet: true, readEvents: true })
      }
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
      setTableLink()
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

  function createTable(botCount) {
    return mutate(async () => {
      const data = await api('/tables', {
        token: session.value.token, body: { bot_count: botCount },
      })
      accept(data.view, { readEvents: true })
      if (botCount && !data.view.config?.enable_bots) notice.value = '当前服务未启用机器人，已创建普通牌桌。'
    })
  }

  function observe(id) {
    return mutate(async () => {
      const next = await readView({ id, since: 0 })
      accept(next, { quiet: true, readEvents: true })
    })
  }

  function setSpectatorSeat(seat) {
    if (view.value?.my_seat >= 0 || !tableId.value || view.value?.table_ended) return
    return mutate(async () => {
      const next = await readView({ perspective: seat, snapshot: true })
      accept(next, { quiet: true })
      spectatorPreference = { table: next.table_id, user: session.value.userId, seat: next.spectator_seat_index }
      try {
        sessionStorage.setItem(PERSPECTIVE_KEY, JSON.stringify(spectatorPreference))
      } catch {
        // The current view still works when session storage is unavailable.
      }
    })
  }

  function command(kind, fields = {}) {
    return mutate(async () => {
      const current = view.value
      const id = fields.table_id || current?.table_id || ''
      const target = id === current?.table_id ? current : await readView({ id, snapshot: true })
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
          accept({ table_id: '', my_seat: -1, seq: 0, seats: [], events: [] }, { quiet: true, readEvents: true })
        }
      } catch (error) {
        accept(error.response?.result?.view)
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
    session, view, tables, activity, connection, busy, notice, clockOffset, coins, lastSettlement, seatActions, sound, audioSettings,
    authenticate, logout, loadAvatar, saveAvatar, createTable, observe, command, accountData, botProfiles, unlockSound, toggleAudio, previewAudio, playInteraction, setSpectatorSeat,
  }
}
