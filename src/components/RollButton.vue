<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({ disabled: Boolean })
const emit = defineEmits(['hold', 'roll'])
const held = ref(false)
let pointerId = null
let pressedKey = null

function setHeld(next) {
  if (next === held.value) return
  held.value = next
  emit('hold', next)
}

function release(roll = false) {
  pointerId = null
  pressedKey = null
  setHeld(false)
  if (roll && !props.disabled) emit('roll')
}

function cancel() {
  release()
}

function onPointerDown(event) {
  if (props.disabled || held.value || !event.isPrimary || event.button !== 0) return
  pointerId = event.pointerId
  event.currentTarget.setPointerCapture(event.pointerId)
  setHeld(true)
}

function onPointerUp(event) {
  if (event.pointerId === pointerId) release(true)
}

function onPointerCancel(event) {
  if (event.pointerId === pointerId) cancel()
}

function onKeyDown(event) {
  if (event.key === 'Escape') {
    cancel()
    return
  }
  if (event.key !== ' ' && event.key !== 'Enter') return
  event.preventDefault()
  if (props.disabled || held.value || event.repeat) return
  pressedKey = event.key
  setHeld(true)
}

function onKeyUp(event) {
  if (event.key !== ' ' && event.key !== 'Enter') return
  event.preventDefault()
  if (event.key === pressedKey) release(true)
}

function onClick(event) {
  if (event.detail === 0 && !props.disabled && !held.value) emit('roll')
}

watch(() => props.disabled, (disabled) => {
  if (disabled) cancel()
})

onMounted(() => window.addEventListener('blur', cancel))
onBeforeUnmount(() => {
  window.removeEventListener('blur', cancel)
  cancel()
})
</script>

<template>
  <button
    type="button"
    class="button primary roll-button"
    :data-held="held ? '' : undefined"
    :disabled="disabled"
    aria-label="掷骰子"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
    @lostpointercapture="onPointerCancel"
    @keydown="onKeyDown"
    @keyup="onKeyUp"
    @click="onClick"
    @blur="cancel"
    @contextmenu.prevent
  >
    <span class="roll-button-die" aria-hidden="true"><i></i><i></i><i></i></span>
    {{ held ? '松开掷骰' : '按住掷骰' }}
  </button>
</template>

<style scoped>
.roll-button {
  min-width: 104px;
  min-height: 39px;
  user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
}

.roll-button[data-held] {
  transform: translateY(1px);
  background: #d8ab6d;
  box-shadow: inset 0 2px 3px #89552f40;
}

.roll-button-die {
  display: grid;
  flex: none;
  align-items: center;
  justify-items: center;
  width: 15px;
  height: 15px;
  grid-template: repeat(3, 1fr) / repeat(3, 1fr);
  padding: 2px;
  border: 1px solid var(--tile-face-edge);
  border-bottom: 2px solid var(--tile-face-base);
  border-radius: 4px;
  background: var(--tile-face-surface);
  transform: rotate(-12deg);
}

.roll-button-die i { width: 2px; height: 2px; border-radius: 50%; background: #27436a; }
.roll-button-die i:nth-child(1) { grid-area: 1 / 3; }
.roll-button-die i:nth-child(2) { grid-area: 2 / 2; }
.roll-button-die i:nth-child(3) { grid-area: 3 / 1; }
</style>
