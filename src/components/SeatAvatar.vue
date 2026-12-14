<script setup>
import { computed, onUnmounted, ref } from 'vue'
import ResilientImage from './ResilientImage.vue'

const props = defineProps({
  src: { type: String, required: true },
  userId: { type: Number, required: true },
  seatIndex: { type: Number, default: -1 },
  label: { type: String, required: true },
  interactive: Boolean,
  viewSwitch: Boolean,
  currentView: Boolean,
  removable: Boolean,
})
const emit = defineEmits(['open', 'longpress'])

const showName = ref(false)
const ariaLabel = computed(() => {
  if (!props.interactive) return undefined
  if (props.removable) return props.viewSwitch ? `从${props.label}的视角观战，长按请走机器人` : `长按请走${props.label}`
  return props.viewSwitch ? `从${props.label}的视角观战` : `${props.label}的头像选项`
})
const title = computed(() => props.removable ? `长按请走 ${props.label}` : props.label)
const initial = computed(() => Array.from(props.label.trim())[0] || '人')
let pointer
let held = false
let pressTimer
let nameTimer

function startPress(event) {
  if (!event.isPrimary || event.button !== 0) return
  held = false
  clearTimeout(nameTimer)
  showName.value = false
  pointer = event
  const trigger = event.currentTarget?.querySelector('.seat-portrait')
  pressTimer = setTimeout(() => {
    if (props.removable) {
      held = true
      emit('longpress', trigger)
    } else if (pointer?.pointerType === 'touch') {
      held = true
      showName.value = true
    }
  }, 500)
}

function stopPress(event) {
  if (event.pointerId !== pointer?.pointerId) return
  clearTimeout(pressTimer)
  pointer = null
  if (held) nameTimer = setTimeout(() => { showName.value = false }, 1600)
}

function movePress(event) {
  if (pointer && Math.hypot(event.clientX - pointer.clientX, event.clientY - pointer.clientY) >= 10) {
    stopPress(event)
  }
}

function open(event) {
  if (held && event.detail !== 0) return
  emit('open', event)
  held = false
  showName.value = false
}

onUnmounted(() => {
  clearTimeout(pressTimer)
  clearTimeout(nameTimer)
})
</script>

<template>
  <span
    class="seat-avatar-anchor"
    :data-seat-avatar-user="userId" :data-seat-avatar-seat="seatIndex"
    @pointerdown="startPress" @pointermove="movePress" @pointerup="stopPress" @pointercancel="stopPress"
    @contextmenu="pointer || held ? $event.preventDefault() : undefined"
  >
    <component
      :is="interactive ? 'button' : 'span'"
      :type="interactive ? 'button' : undefined"
      :aria-label="ariaLabel"
      :title="title"
      :aria-expanded="interactive && (removable || !viewSwitch) ? 'false' : undefined"
      :aria-controls="interactive && (removable || !viewSwitch) ? 'seat-interaction-menu' : undefined"
      :aria-pressed="interactive && viewSwitch ? currentView : undefined"
      class="seat-portrait"
      :class="{ 'seat-portrait-action': interactive }"
      @click="interactive && open($event)"
    >
      <ResilientImage :src="src" alt="" draggable="false">
        <span class="seat-portrait-fallback" aria-hidden="true">{{ initial }}</span>
      </ResilientImage>
    </component>
    <span v-if="showName" class="seat-avatar-name" aria-hidden="true">{{ label }}</span>
  </span>
</template>

<style scoped>
.seat-avatar-anchor { position: relative; flex: none; line-height: 0; -webkit-touch-callout: none; user-select: none; }
.seat-portrait {
  display: grid;
  place-items: center;
  width: var(--table-avatar-size, 34px);
  height: var(--table-avatar-size, 34px);
  padding: 1px;
  border: 1px solid #be9f74;
  border-radius: 5px;
  overflow: hidden;
  background: #f1ddbb;
}
.seat-portrait :deep(img) { display: block; width: 100%; height: 100%; border-radius: 3px; object-fit: cover; }
.seat-portrait-fallback {
  color: #463626;
  font-size: calc(var(--table-avatar-size, 34px) * .46);
  font-weight: 800;
  line-height: 1;
  pointer-events: none;
}
.seat-portrait-action { cursor: pointer; touch-action: manipulation; }
.seat-portrait-action:hover, .seat-portrait-action[aria-expanded='true'] { border-color: #2c624c; box-shadow: 0 0 0 1px #2c624c; }
.seat-portrait-action[aria-pressed='true'] { border-color: #2c624c; box-shadow: 0 0 0 2px #2c624c; }
.seat-avatar-name {
  position: absolute;
  left: 0;
  bottom: calc(100% + 6px);
  z-index: 5;
  padding: 4px 7px;
  border-radius: 5px;
  background: #132b24;
  color: #fff1ce;
  width: max-content;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: calc(12px + var(--table-font-increase, 0px));
  line-height: 1.25;
  pointer-events: none;
}
</style>
