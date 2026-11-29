import { computed, onMounted, onUnmounted, ref } from 'vue'
import { api } from './api.js'
import { COMMAND, describeEvent } from './game.js'

const SESSION_KEY = 'mahjong-session'
const SOUND_KEY = 'mahjong-sound'
const soundFiles = { 20: 'deal', 25: 'action' }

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
  const sound = ref(localStorage.getItem(SOUND_KEY) !== 'off')
  const tableId = computed(() => view.value?.table_id || '')
  let timer
  let pollController
  let avatarController
  let epoch = 0
  let stopped = false
  let lobbyRefresh = 0
  let soundEnabled = false
  const audio = new Map()

  function setTableLink(id = '') {
    const url = new URL(location.href)
    if (id) url.searchParams.set('table', id)
    else url.searchParams.delete('table')
    if (url.href !== location.href) history.replaceState(null, '', url)
  }

  function playSound(name) {
    if (!sound.value || !soundEnabled) return
    const clip = audio.get(name) || new Audio(`${import.meta.env.BASE_URL}audio/${name}.mp3`)
    audio.set(name, clip)
    clip.volume = name === 'win' ? 0.4 : 0.27
    clip.currentTime = 0
    clip.play().catch(() => {})
  }

  function unlockSound() {
    soundEnabled = true
    playSound('click')
  }

  function toggleSound() {
    sound.value = !sound.value
    localStorage.setItem(SOUND_KEY, sound.value ? 'on' : 'off')
    unlockSound()
  }

  function stopPoll() {
    clearTimeout(timer)
    pollController?.abort()
    pollController = null
  }

  function resetSession(message = '') {
    stopPoll()
    avatarController?.abort()
    epoch += 1
    session.value = null
    view.value = null
    tables.value = []
    activity.value = []
    coins.value = null
    lastSettlement.value = null
    localStorage.removeItem(SESSION_KEY)
    connection.value = 'connecting'
    notice.value = message
  }

  function accept(next, { quiet = false } = {}) {
    if (!next) return
    const previous = view.value
    const changedTable = previous?.table_id !== next.table_id
    const resetHistory = changedTable || next.seq < previous.seq
    const previousSeq = resetHistory ? 0 : previous.seq
    if (resetHistory) {
      activity.value = []
      lastSettlement.value = null
      lobbyRefresh = 0
    }
    const events = next.events || []
    const known = new Set(activity.value.map((entry) => entry.seq))
    const entries = events.map((event) => ({
      seq: event.seq, at: event.at, kind: event.kind, text: describeEvent(event, next.seats),
    })).filter((entry) => entry.text && !known.has(entry.seq))
    if (entries.length) {
      activity.value = [...entries, ...activity.value].sort((older, newer) => newer.seq - older.seq).slice(0, 32)
    }
    if (!quiet && !changedTable) {
      const recent = events.filter((event) => event.seq > previousSeq)
      const win = recent.some((event) => event.kind === 32)
      const myTurn = recent.some((event) => event.kind === 26 && event.payload?.seat_index === next.my_seat)
      const latestSound = recent.findLast((event) => soundFiles[event.kind])
      if (win) playSound('win')
      else if (myTurn) playSound('turn')
      else if (latestSound) playSound(soundFiles[latestSound.kind])
    }
    const settled = events.findLast((event) => event.kind === 27 && event.payload?.settlement)
    if (next.hand?.settlement) {
      const resultSeats = next.hand.players?.length ? next.hand.players : next.seats
      lastSettlement.value = { settlement: next.hand.settlement, seats: resultSeats, seq: next.seq }
    } else if (settled && settled.seq > (lastSettlement.value?.seq || 0)) {
      lastSettlement.value = { settlement: settled.payload.settlement, seats: next.seats, seq: settled.seq }
    }
    if (next.my_coins !== undefined) coins.value = next.my_coins
    if (next.server_time) clockOffset.value = next.server_time - Math.floor(Date.now() / 1000)
    view.value = next
    setTableLink(next.table_id)
    connection.value = 'online'
  }

  function viewPath({ id = tableId.value, since = view.value?.seq || 0, snapshot = false } = {}) {
    const query = new URLSearchParams()
    if (id) query.set('tableId', id)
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
    if (own.table_id || !desired) return own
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

  function schedule(delay = document.hidden ? 2500 : 650) {
    clearTimeout(timer)
    if (!stopped && session.value && !busy.value && !view.value?.table_ended) {
      timer = setTimeout(poll, delay)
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
      if (previous?.my_seat >= 0 && next.my_seat < 0 && !next.table_ended) {
        next = await readView({ id: '', snapshot: true }, controller.signal)
      }
      if (mark !== epoch || controller.signal.aborted) return
      accept(next, { quiet: connection.value !== 'online' })
      await refreshTables(controller.signal)
    } catch (error) {
      if (mark !== epoch || controller.signal.aborted || handleSessionError(error)) return
      if (error.code === 20015) {
        try {
          const next = await readView({ id: '', snapshot: true }, controller.signal)
          if (mark !== epoch || controller.signal.aborted) return
          accept(next, { quiet: true })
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
      schedule()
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
      if (data.view.table_id || !linkedTable()) {
        accept(data.view, { quiet: true })
      } else {
        try {
          accept(await readInitial(), { quiet: true })
        } catch (error) {
          if (error.code === 10005) throw error
          connection.value = 'retrying'
        }
      }
      if (!tableId.value) await refreshTables(undefined, true).catch(() => {})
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
      accept(data.view)
      if (botCount && !data.view.config?.enable_bots) notice.value = '当前服务未启用机器人，已创建普通牌桌。'
    })
  }

  function observe(id) {
    return mutate(async () => {
      const next = await readView({ id, since: 0 })
      accept(next, { quiet: true })
      if (!tableId.value) await refreshTables(undefined, true).catch(() => {})
    })
  }

  function command(kind, fields = {}) {
    return mutate(async () => {
      const current = view.value
      const id = fields.table_id || current?.table_id || ''
      const body = {
        seq: id === current?.table_id ? current.next_command_seq : 1,
        kind,
        ...(id ? { table_id: id } : {}),
        ...fields,
      }
      let failure
      try {
        const data = await api('/commands', { token: session.value.token, body })
        accept(data.result?.view)
      } catch (error) {
        if (error.code === 10005) throw error
        failure = error
        accept(error.response?.result?.view)
      }
      if (!view.value?.table_ended) {
        const leaveCompleted = kind === COMMAND.LEAVE && !failure && view.value?.my_seat < 0
        try {
          accept(await readView({
            id: leaveCompleted ? '' : tableId.value,
            since: !leaveCompleted && current?.table_id === tableId.value ? current.seq : 0,
          }))
          if (!tableId.value) await refreshTables(undefined, true)
        } catch (error) {
          if (error.code === 10005) throw error
          connection.value = 'retrying'
        }
      }
      if (failure) throw failure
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
    avatarController?.abort()
    document.removeEventListener('visibilitychange', visibilityChanged)
  })

  return {
    session, view, tables, activity, connection, busy, notice, clockOffset, coins, lastSettlement, sound,
    authenticate, logout, loadAvatar, saveAvatar, createTable, observe, command, accountData, botProfiles, unlockSound, toggleSound,
  }
}
