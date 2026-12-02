<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'

const props = defineProps({
  view: { type: Object, default: null },
  seats: { type: Array, default: () => [] },
  userId: { type: Number, default: 0 },
  canSend: Boolean,
  canKick: Boolean,
  sound: Boolean,
  playInteraction: { type: Function, default: null },
})
const emit = defineEmits(['send', 'remove-bot', 'watch'])

const replyGroups = [
  { label: '打招呼', options: [['greet', '问候'], ['thanks', '感谢'], ['goodbye', '再见']] },
  { label: '牌桌反应', options: [['praise', '称赞'], ['wow', '惊叹'], ['mistake', '失误']] },
  { label: '牌桌评论', options: [['advice', '建议'], ['criticism', '批评'], ['threat', '威胁']] },
]
const gifts = {
  egg: { label: '砸蛋', icon: '🥚' },
  flower: { label: '送花', icon: '🌸' },
}
const replyKinds = new Set(replyGroups.flatMap(({ options }) => options.map(([kind]) => kind)))
const board = ref(null)
const menu = ref(null)
const menuPosition = ref({})
const active = shallowRef(null)
const cooling = ref(false)
const visuals = shallowRef([])
const speechAnnouncement = ref('')
const visibleGift = shallowRef(null)
const giftQueue = []
const visualTimers = new Map()
const playerNames = new Map()
let giftTimer
let cooldownTimer
let layoutFrame
const seenEvents = new Map()
let table = ''
let giftKey = 0
let giftPushing = false
let mounted = false

const showWatch = computed(() => Boolean(
  active.value && (props.view?.my_seat ?? -1) < 0 && !active.value.own
  && active.value.seat.seat_index !== props.view?.spectator_seat_index,
))

function avatar(userId, seatIndex = -1) {
  const arena = board.value?.closest('.arena')
  return (seatIndex >= 0 ? arena?.querySelector(`[data-seat-avatar-seat="${seatIndex}"]`) : null)
    ?? arena?.querySelector(`[data-seat-avatar-user="${userId}"]`)
}

function close(restoreFocus = false) {
  const trigger = active.value?.trigger
  active.value = null
  if (trigger?.isConnected) {
    trigger.setAttribute('aria-expanded', 'false')
    if (restoreFocus) trigger.focus({ preventScroll: true })
  }
}

async function open(seat, event, { canRemove = false } = {}) {
  const trigger = event.currentTarget
  const toggle = trigger === active.value?.trigger
  close()
  if (toggle || !seat?.user_id || !trigger) return
  const selection = { seat, trigger, canRemove, own: seat.user_id === props.userId }
  active.value = selection
  trigger.setAttribute('aria-expanded', 'true')
  await nextTick()
  if (active.value !== selection) return
  layout()
  if (event.detail === 0) menu.value?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
}

defineExpose({ open })

function choose(kind) {
  const selection = active.value
  if (!selection) return
  if (kind === 'watch') {
    close(true)
    emit('watch', selection.seat)
    return
  }
  if (kind === 'remove') {
    if (!props.canKick) return
    close(true)
    emit('remove-bot', selection.seat)
    return
  }
  if (!props.canSend) return
  if (Object.hasOwn(gifts, kind) && cooling.value) return
  close(true)
  emit('send', kind, selection.own ? undefined : selection.seat.user_id)
}

function handleOutside(event) {
  if (active.value && !menu.value?.contains(event.target) && !active.value.trigger.contains(event.target)) close()
}

function handleEscape(event) {
  if (event.key !== 'Escape' || !active.value) return
  close(true)
  event.preventDefault()
}

function setCooldown(milliseconds) {
  clearTimeout(cooldownTimer)
  cooling.value = milliseconds > 0
  if (cooling.value) cooldownTimer = setTimeout(() => { cooling.value = false }, milliseconds)
}

function queueGift(gift) {
  if (giftQueue.length === 18) giftQueue.shift()
  giftQueue.push(gift)
  if (!giftPushing) showNextGift()
}

function showNextGift() {
  clearTimeout(giftTimer)
  giftTimer = undefined
  visibleGift.value = giftQueue.shift() ?? null
  if (!visibleGift.value) return
  giftPushing = true
  giftTimer = setTimeout(() => {
    giftPushing = false
    if (giftQueue.length) showNextGift()
    else giftTimer = setTimeout(() => {
      visibleGift.value = null
      giftTimer = undefined
    }, 2800)
  }, 200)
}

function removeVisual(key) {
  clearTimeout(visualTimers.get(key))
  visualTimers.delete(key)
  visuals.value = visuals.value.filter((visual) => visual.key !== key)
}

function play(event) {
  const { interaction_kind: kind, source_user_id: source, target_user_id: target, text } = event.payload
  const seat = kind === 'reserve' ? event.payload.seat_index ?? -1 : -1
  const gift = Object.hasOwn(gifts, kind) ? gifts[kind] : null
  const sourceName = event.payload.source_nickname || playerNames.get(source) || `玩家 ${source}`
  if (gift) {
    const targetName = event.payload.target_nickname || playerNames.get(target) || `玩家 ${target}`
    queueGift({ key: ++giftKey, sender: sourceName, recipient: targetName, label: gift.label })
  } else if ((replyKinds.has(kind) || kind === 'reserve') && text) {
    const previous = visuals.value.find((visual) => visual.target === target && !visual.gift)
    if (previous) removeVisual(previous.key)
    speechAnnouncement.value = kind === 'reserve' ? text : `${sourceName}：${text}`
  } else return

  if (avatar(target, seat)) {
    const visual = { key: event.seq, target, seat, kind, gift, text }
    visuals.value = [...visuals.value, visual]
    visualTimers.set(visual.key, setTimeout(() => removeVisual(visual.key), gift ? 950 : 2800))
    scheduleLayout()
  }
  if (props.sound) props.playInteraction?.(event.payload)
}

function clearVisuals() {
  giftQueue.length = 0
  clearTimeout(giftTimer)
  giftTimer = undefined
  giftPushing = false
  visibleGift.value = null
  speechAnnouncement.value = ''
  for (const timer of visualTimers.values()) clearTimeout(timer)
  visualTimers.clear()
  visuals.value = []
}

function layout() {
  const { clientWidth: width, clientHeight: height } = document.documentElement
  if (active.value && !active.value.trigger.isConnected) close()
  if (menu.value && active.value) {
    const rect = active.value.trigger.getBoundingClientRect()
    const { offsetWidth, offsetHeight } = menu.value
    const middle = rect.left + rect.width / 2
    const above = rect.top - offsetHeight - 8
    const below = rect.bottom + 8
    const preferBelow = rect.top < height / 3 && below + offsetHeight < height - 8
    const y = preferBelow || above < 8 ? below : above
    const x = Math.max(8, Math.min(width - 8 - offsetWidth, middle - offsetWidth / 2))
    menuPosition.value = { left: `${x}px`, top: `${Math.max(8, Math.min(y, height - offsetHeight - 8))}px` }
  }
  const occupied = []
  for (const visual of [...visuals.value].reverse()) {
    const anchor = avatar(visual.target, visual.seat)
    const effect = document.getElementById(`seat-interaction-${visual.key}`)
    if (!effect) continue
    if (!anchor) {
      effect.hidden = true
      continue
    }
    const rect = anchor.getBoundingClientRect()
    effect.hidden = false
    if (visual.gift) {
      Object.assign(effect.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` })
      continue
    }
    const { offsetWidth, offsetHeight } = effect
    const x = Math.max(8, Math.min(width - 8 - offsetWidth, rect.left + (rect.width - offsetWidth) / 2))
    const positions = [rect.top - offsetHeight - 8, rect.bottom + 8]
    if (rect.top < height / 3) positions.reverse()
    const y = positions.find((top) => top >= 0 && top + offsetHeight <= height && !occupied.some((other) => (
      x < other.right && x + offsetWidth > other.left && top < other.bottom && top + offsetHeight > other.top
    )))
    if (y === undefined) {
      effect.hidden = true
      continue
    }
    effect.classList.toggle('speech-below', y > rect.top)
    Object.assign(effect.style, { left: `${x}px`, top: `${y}px` })
    occupied.push({ left: x, right: x + offsetWidth, top: y, bottom: y + offsetHeight })
  }
}

function scheduleLayout() {
  if (!layoutFrame) layoutFrame = requestAnimationFrame(() => {
    layoutFrame = undefined
    layout()
  })
}

function resetWhenHidden() {
  if (document.hidden) {
    close()
    clearVisuals()
  }
}

function handleView(view) {
  if (!mounted) return
  const tableId = view?.table_id || ''
  if (tableId !== table) {
    table = tableId
    seenEvents.clear()
    playerNames.clear()
    close()
    clearVisuals()
  }
  for (const seat of props.seats) {
    if (seat.user_id && seat.nickname) playerNames.set(seat.user_id, seat.nickname)
  }
  if (active.value && (view?.table_ended || !props.seats.some((seat) => seat.user_id === active.value.seat.user_id))) close()
  setCooldown(view?.table_ended ? 0 : view?.avatar_gift_cooldown_ms || 0)
  const cutoff = view?.server_time * 1000 - 4000
  for (const [seq, occurredAt] of seenEvents) {
    if (occurredAt <= cutoff) seenEvents.delete(seq)
  }
  for (const event of view?.events || []) {
    if (event.kind !== 8 || !event.payload || seenEvents.has(event.seq) || event.payload.occurred_at_ms <= cutoff) continue
    seenEvents.set(event.seq, event.payload.occurred_at_ms)
    if (table && !view.table_ended && !document.hidden) play(event)
  }
  if (active.value || visuals.value.length) scheduleLayout()
}

watch(() => props.view, handleView, { flush: 'post' })
onMounted(() => {
  mounted = true
  handleView(props.view)
  document.addEventListener('pointerdown', handleOutside, true)
  document.addEventListener('keydown', handleEscape)
  document.addEventListener('visibilitychange', resetWhenHidden)
  window.addEventListener('resize', scheduleLayout)
  window.addEventListener('scroll', scheduleLayout, { capture: true, passive: true })
})
onUnmounted(() => {
  close()
  clearVisuals()
  clearTimeout(cooldownTimer)
  cancelAnimationFrame(layoutFrame)
  document.removeEventListener('pointerdown', handleOutside, true)
  document.removeEventListener('keydown', handleEscape)
  document.removeEventListener('visibilitychange', resetWhenHidden)
  window.removeEventListener('resize', scheduleLayout)
  window.removeEventListener('scroll', scheduleLayout, true)
})
</script>

<template>
  <div ref="board" class="seat-interaction-layer">
    <div class="gift-feed" aria-hidden="true">
      <Transition name="gift-line">
        <span v-if="visibleGift" :key="visibleGift.key" class="gift-line"><strong>{{ visibleGift.sender }}</strong> 向 <strong>{{ visibleGift.recipient }}</strong> {{ visibleGift.label }}</span>
      </Transition>
    </div>
    <span class="seat-announcement" role="status">{{ visibleGift ? `${visibleGift.sender} 向 ${visibleGift.recipient} ${visibleGift.label}` : '' }}</span>
    <span class="seat-announcement" role="status">{{ speechAnnouncement }}</span>
  </div>
  <Teleport to="body">
    <div
      v-if="active" id="seat-interaction-menu" ref="menu" class="seat-menu" :class="{ 'seat-quick-menu': active.own }" :style="menuPosition"
      role="group" :aria-label="active.own ? '快捷回复' : '互动选项'"
    >
      <template v-if="active.own">
        <div v-for="group in replyGroups" :key="group.label" class="seat-option-group" role="group" :aria-label="group.label">
          <button v-for="[kind, label] in group.options" :key="kind" type="button" class="seat-option" :disabled="!canSend" @click="choose(kind)">{{ label }}</button>
        </div>
      </template>
      <template v-else>
        <button v-if="showWatch" type="button" class="seat-option seat-watch" @click="choose('watch')">观战</button>
        <template v-if="canSend">
          <button v-for="(gift, kind) in gifts" :key="kind" type="button" class="seat-option" :disabled="cooling" @click="choose(kind)"><span aria-hidden="true">{{ gift.icon }}</span> {{ gift.label }}</button>
          <small v-if="cooling" class="seat-cooldown">互动冷却中</small>
        </template>
        <button v-if="active.canRemove" type="button" class="seat-option seat-remove" :disabled="!canKick" @click="choose('remove')">请走</button>
      </template>
    </div>
    <div
      v-for="visual in visuals" :id="`seat-interaction-${visual.key}`" :key="visual.key"
      :class="visual.gift ? 'seat-effect' : 'seat-speech'" :data-kind="visual.kind" aria-hidden="true"
    >
      <span v-if="visual.gift" class="seat-effect-icon">{{ visual.gift.icon }}</span>
      <template v-else>{{ visual.text }}</template>
    </div>
  </Teleport>
</template>

<style scoped src="./seat-interactions.css"></style>
