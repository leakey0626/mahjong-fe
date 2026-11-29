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
const rollingFaces = [1, 2, 3, 4, 5, 6]
const numerals = ['','一','二','三','四','五','六']
const tray = ref(null)
const settleAnimations = new Map()
const hasResult = computed(() => props.dice?.length === 2 && props.dice.every((value) => Number.isInteger(value) && value >= 1 && value <= 6))
const visibleFaces = computed(() => hasResult.value ? props.dice : [1, 2])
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
            v-for="face in rolling ? rollingFaces : [value]"
            :key="face"
            class="dice-face"
            :class="{ 'dice-face-visible': face === value }"
            :data-face="face"
            :style="{ '--face-index': face - 1 }"
          >
            <i v-for="pip in faces[face - 1]" :key="pip" class="dice-pip" :style="{ 'grid-row': Math.ceil(pip / 3), 'grid-column': (pip - 1) % 3 + 1 }"></i>
          </div>
        </div>
      </div>
    </div>
    <span class="dice-caption" role="status">{{ caption }}</span>
  </div>
</template>

<style scoped>
.table-dice {
  --dice-size: var(--table-dice-size, 32px);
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
  padding: calc(var(--dice-size) * .30) calc(var(--dice-size) * .20) calc(var(--dice-size) * .15);
}

.dice-slot {
  --dice-cycle: .60s;
  --dice-step: -.10s;
  position: relative;
  flex: none;
  width: var(--dice-size);
  height: var(--dice-size);
}

.dice-slot + .dice-slot {
  --dice-cycle: .72s;
  --dice-step: -.12s;
}

.dice-piece {
  position: absolute;
  inset: 0;
  border: 1px solid #fffdf4b0;
  border-radius: 22%;
  background: linear-gradient(145deg, #fffdf6, #f2ebdc);
  box-shadow: 0 2px 5px #16332652;
}

.dice-face {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template: repeat(3, minmax(0, 1fr)) / repeat(3, minmax(0, 1fr));
  place-items: center;
  padding: 10%;
  opacity: 0;
}

.dice-face-visible { opacity: 1; }

.dice-pip {
  width: 66%;
  aspect-ratio: 1;
  border-radius: 50%;
  background: #302b29;
  box-shadow: inset 0 1px 1px #0006, 0 1px #fff9;
}

.dice-face:is([data-face='1'], [data-face='4']) .dice-pip {
  background: #b0312d;
}

.dice-face[data-face='1'] .dice-pip { width: 90%; }

.dice-rolling .dice-piece { animation: dice-roll .72s linear infinite; }
.dice-rolling .dice-slot + .dice-slot .dice-piece { animation: dice-roll .83s -.22s linear infinite reverse; }
.dice-rolling .dice-face { animation: dice-cycle var(--dice-cycle) calc(var(--face-index) * var(--dice-step)) step-end infinite; }

.dice-caption {
  color: #fff7e6;
  font-size: calc(12px + var(--table-font-increase, 0px));
  font-weight: 750;
  line-height: 1.35;
  text-align: center;
  text-shadow: 0 1px 2px #102e21;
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
