<script setup>
import { onUnmounted, ref } from 'vue'

defineProps({
  src: { type: String, required: true },
  userId: { type: Number, required: true },
  label: { type: String, required: true },
  interactive: Boolean,
  viewSwitch: Boolean,
  currentView: Boolean,
})
const emit = defineEmits(['open'])

const showName = ref(false)
let pointer
let held = false
let pressTimer
let nameTimer

function startPress(event) {
  if (!event.isPrimary || event.pointerType !== 'touch') return
  held = false
  clearTimeout(nameTimer)
  showName.value = false
  pointer = event
  pressTimer = setTimeout(() => {
    held = true
    showName.value = true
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
    :data-seat-avatar-user="userId"
    @pointerdown="startPress" @pointermove="movePress" @pointerup="stopPress" @pointercancel="stopPress"
    @contextmenu="pointer || held ? $event.preventDefault() : undefined"
  >
    <component
      :is="interactive ? 'button' : 'span'"
      :type="interactive ? 'button' : undefined"
      :aria-label="interactive ? (viewSwitch ? `从${label}的视角观战` : `${label}的头像选项`) : undefined"
      :title="label"
      :aria-expanded="interactive && !viewSwitch ? 'false' : undefined"
      :aria-controls="interactive && !viewSwitch ? 'seat-interaction-menu' : undefined"
      :aria-pressed="interactive && viewSwitch ? currentView : undefined"
      class="seat-portrait"
      :class="{ 'seat-portrait-action': interactive }"
      @click="interactive && open($event)"
    ><img :src="src" alt="" draggable="false"></component>
    <span v-if="showName" class="seat-avatar-name" aria-hidden="true">{{ label }}</span>
  </span>
</template>

<style scoped>
.seat-avatar-anchor { position: relative; flex: none; line-height: 0; }
.seat-portrait {
  display: grid;
  place-items: center;
  width: var(--seat-portrait-size, 34px);
  height: var(--seat-portrait-size, 34px);
  padding: 1px;
  border: 1px solid #be9f74;
  border-radius: 5px;
  overflow: hidden;
  background: #f1ddbb;
}
.seat-portrait img { display: block; width: 100%; height: 100%; border-radius: 3px; object-fit: cover; }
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
@media (max-width: 780px) {
  :global(:is(.seat-west, .seat-east):not(.is-finished)) .seat-avatar-anchor { --seat-portrait-size: 29px; }
}
@media (orientation: landscape) and (max-height: 520px) {
  .seat-portrait { width: 23px; height: 23px; }
}
</style>
