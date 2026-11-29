<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  dice: { type: Array, default: () => [] },
  rolling: Boolean,
  label: { type: String, default: '' },
})

const faces = [
  [5],
  [1, 9],
  [1, 5, 9],
  [1, 3, 7, 9],
  [1, 3, 5, 7, 9],
  [1, 3, 4, 6, 7, 9],
]
const numerals = ['','一','二','三','四','五','六']
const tray = ref(null)
const settleAnimations = new Map()
const hasResult = computed(() => props.dice?.length === 2 && props.dice.every((value) => Number.isInteger(value) && value >= 1 && value <= 6))
const visibleFaces = computed(() => hasResult.value ? props.dice : [0, 0])
const caption = computed(() => {
  if (props.rolling) return '骰子转动中'
  if (props.label) return props.label
  if (!hasResult.value) return '待掷骰'
  const [first, second] = visibleFaces.value
  return `${numerals[first]}点和${numerals[second]}点`
})

function stopSettling() {
  for (const animation of settleAnimations.values()) animation.cancel()
  settleAnimations.clear()
}

watch(() => [props.rolling, ...visibleFaces.value], async ([rolling, first, second], [wasRolling, previousFirst, previousSecond]) => {
  if (rolling) {
    stopSettling()
    return
  }
  if (!tray.value || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    || (!wasRolling && first === previousFirst && second === previousSecond)) return

  const pieces = Array.from(tray.value.querySelectorAll('.dice-piece'))
  const initialTransforms = pieces.map((piece) => getComputedStyle(piece).transform)
  stopSettling()
  await nextTick()

  if (props.rolling || !tray.value) return
  for (const [index, piece] of pieces.entries()) {
    if (!piece.animate) continue
    const animation = piece.animate([
      { transform: initialTransforms[index] },
      { transform: 'none' },
    ], { duration: 260 + index * 40, easing: 'cubic-bezier(.15, .75, .3, 1)' })
    settleAnimations.set(piece, animation)
    animation.onfinish = () => {
      if (settleAnimations.get(piece) === animation) settleAnimations.delete(piece)
    }
  }
})

onBeforeUnmount(stopSettling)
</script>

<template>
  <div ref="tray" class="table-dice" :class="{ 'dice-rolling': rolling }">
    <div class="dice-board" aria-hidden="true">
      <div
        v-for="(value, index) in visibleFaces"
        :key="index"
        class="dice-slot"
        :data-value="hasResult && !rolling ? value : undefined"
      >
        <div class="dice-piece">
          <div
            v-for="(pips, faceIndex) in faces"
            :key="faceIndex"
            class="dice-face"
            :class="{ 'dice-face-visible': value === faceIndex + 1 }"
            :data-face="faceIndex + 1"
            :style="{ '--face-index': faceIndex }"
          >
            <i v-for="pip in pips" :key="pip" class="dice-pip" :style="{ 'grid-row': Math.ceil(pip / 3), 'grid-column': (pip - 1) % 3 + 1 }"></i>
          </div>
        </div>
      </div>
    </div>
    <span class="dice-caption" role="status">{{ caption }}</span>
  </div>
</template>

<style scoped>
.table-dice {
  --dice-size: clamp(36px, 5.6vw, 52px);
  --die-edge: polygon(0 17%, 8% 17%, 8% 8%, 17% 8%, 17% 0, 83% 0, 83% 8%, 92% 8%, 92% 17%, 100% 17%, 100% 83%, 92% 83%, 92% 92%, 83% 92%, 83% 100%, 17% 100%, 17% 92%, 8% 92%, 8% 83%, 0 83%);
  display: grid;
  justify-items: center;
  gap: 3px;
  min-width: 0;
  width: fit-content;
  max-width: 100%;
}

.dice-board {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: calc(var(--dice-size) * .44);
  width: 100%;
  padding: calc(var(--dice-size) * .24) calc(var(--dice-size) * .20);
}

.dice-slot {
  --dice-cycle: .60s;
  --dice-step: -.10s;
  position: relative;
  flex: none;
  width: var(--dice-size);
  height: var(--dice-size);
}

.dice-slot + .dice-slot { --dice-cycle: .72s; --dice-step: -.12s; }
.dice-slot::before {
  position: absolute;
  inset: auto -9% -7%;
  height: 25%;
  background: #143a2eaa;
  content: '';
  clip-path: polygon(0 27%, 12% 27%, 12% 0, 88% 0, 88% 27%, 100% 27%, 100% 73%, 88% 73%, 88% 100%, 12% 100%, 12% 73%, 0 73%);
}

.dice-piece {
  --dice-outline: #4b3828;
  position: absolute;
  inset: 0;
  isolation: isolate;
  background: var(--dice-outline);
  clip-path: var(--die-edge);
}

.dice-piece::before {
  position: absolute;
  inset: 2px;
  background: linear-gradient(to bottom, #fff9e2 0 10%, #f8e9c6 10% 82%, #dfc48f 82% 94%, #d3ad75 94%);
  clip-path: var(--die-edge);
  content: '';
}

.dice-face {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template: repeat(3, 1fr) / repeat(3, 1fr);
  place-items: center;
  padding: 16%;
  opacity: 0;
}

.dice-face-visible { opacity: 1; }

.dice-pip {
  width: 66%;
  aspect-ratio: 1;
  background: linear-gradient(to bottom, #5d5844 0 22%, #303832 22%);
  clip-path: polygon(0 25%, 25% 25%, 25% 0, 75% 0, 75% 25%, 100% 25%, 100% 75%, 75% 75%, 75% 100%, 25% 100%, 25% 75%, 0 75%);
}

.dice-face:is([data-face='1'], [data-face='4']) .dice-pip { background: linear-gradient(to bottom, #bd6248 0 22%, #a23c32 22%); }
.dice-face[data-face='1'] .dice-pip { width: 96%; }

.dice-rolling .dice-piece { animation: dice-roll .72s linear infinite; }
.dice-rolling .dice-slot + .dice-slot .dice-piece { animation: dice-roll .83s -.22s linear infinite reverse; }
.dice-rolling .dice-face { animation: dice-cycle var(--dice-cycle) calc(var(--face-index) * var(--dice-step)) step-end infinite; }

.dice-caption {
  color: #f8eccc;
  font-size: calc(12px + var(--table-font-increase, 0px));
  font-weight: 750;
  line-height: 1.35;
  text-align: center;
}

@keyframes dice-roll {
  0% { transform: translate(-4%, 0) rotate(0turn); }
  25% { transform: translate(4%, -18%) rotate(.25turn); }
  50% { transform: translate(5%, -5%) rotate(.5turn); }
  75% { transform: translate(-2%, -16%) rotate(.75turn); }
  100% { transform: translate(-4%, 0) rotate(1turn); }
}

@keyframes dice-cycle {
  0% { opacity: 1; }
  16.6667%, 100% { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .dice-rolling .dice-piece, .dice-rolling .dice-slot + .dice-slot .dice-piece, .dice-rolling .dice-face { animation: none; }
}
</style>
