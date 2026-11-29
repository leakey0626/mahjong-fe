<script setup>
import { computed } from 'vue'

const props = defineProps({
  tile: { type: Object, default: null },
  size: { type: String, default: 'table' },
  back: Boolean,
})

const numerals = ['','一','二','三','四','五','六','七','八','九']
const suits = ['', '万', '条', '筒']
const circleSizes = [0, 62, 40, 35, 32, 30, 28, 26, 25, 24]
const circleFaces = [
  [],
  [[50, 50]],
  [[50, 27], [50, 73]],
  [[26, 25], [50, 50], [74, 75]],
  [[26, 28], [74, 28], [26, 72], [74, 72]],
  [[25, 24], [75, 24], [50, 50], [25, 76], [75, 76]],
  [[26, 21], [74, 21], [26, 50], [74, 50], [26, 79], [74, 79]],
  [[20, 19], [50, 29], [80, 39], [26, 64], [74, 64], [26, 86], [74, 86]],
  [[27, 16], [73, 16], [27, 39], [73, 39], [27, 62], [73, 62], [27, 85], [73, 85]],
  [[19, 22], [50, 22], [81, 22], [19, 50], [50, 50], [81, 50], [19, 78], [50, 78], [81, 78]],
]
const bambooFaces = [
  [],
  [],
  [[50, 28], [50, 72]],
  [[50, 21], [26, 69], [74, 69]],
  [[27, 26], [73, 26], [27, 74], [73, 74]],
  [[23, 21], [77, 21], [50, 50], [23, 79], [77, 79]],
  [[19, 27], [50, 27], [81, 27], [19, 73], [50, 73], [81, 73]],
  [[50, 13], [19, 45], [50, 45], [81, 45], [19, 80], [50, 80], [81, 80]],
  // Opposing W and M shapes distinguish eight bamboo from the straight rows on the other tiles.
  [[15, 26, -23], [38, 26, 23], [62, 26, -23], [85, 26, 23], [15, 74, 23], [38, 74, -23], [62, 74, 23], [85, 74, -23]],
  [[20, 17], [50, 17], [80, 17], [20, 50], [50, 50], [80, 50], [20, 83], [50, 83], [80, 83]],
]

const suit = computed(() => Number(props.tile?.suit ?? props.tile?.Suit))
const rank = computed(() => Number(props.tile?.rank ?? props.tile?.Rank))
const face = computed(() => props.back || !suits[suit.value] || !numerals[rank.value] ? '牌背' : `${numerals[rank.value]}${suits[suit.value]}`)
const marks = computed(() => suit.value === 2 ? bambooFaces[rank.value] : circleFaces[rank.value])

function markColor(index) {
  if (suit.value === 2) {
    return (rank.value === 5 && index === 2) || (rank.value === 7 && index === 0) ||
      (rank.value === 9 && index >= 3 && index < 6) ? 'red' : 'green'
  }
  if (rank.value === 1 || (rank.value === 5 && index === 2)) return 'red'
  if (rank.value === 2 || rank.value === 3) return ['green', 'red', 'blue'][index]
  if (rank.value === 4 || rank.value === 5) return index % 2 === 0 ? 'blue' : 'green'
  if (rank.value === 6 || rank.value === 7) return index < 3 ? 'red' : 'green'
  return rank.value === 9 ? ['green', 'red', 'blue'][Math.floor(index / 3)] : 'blue'
}
</script>

<template>
  <span
    class="mahjong-tile"
    :class="[`tile-${size}`, { 'tile-back': face === '牌背' }]"
    :data-suit="suit || undefined"
    :data-rank="rank || undefined"
    :style="suit === 3 ? { '--circle-size': `${circleSizes[rank]}%` } : undefined"
    role="img"
    :aria-label="face"
  >
    <span v-if="face === '牌背'" class="tile-back-inlay" aria-hidden="true"></span>
    <span v-else-if="suit === 1" class="tile-character" aria-hidden="true">
      <span>{{ numerals[rank] }}</span><span>萬</span>
    </span>
    <span v-else-if="suit === 2 && rank === 1" class="tile-bird" aria-hidden="true">
      <i class="tile-bird-body"></i><i class="tile-bird-wing"></i><i class="tile-bird-head"></i>
      <i class="tile-bird-tail"></i><i class="tile-bird-feet"></i>
    </span>
    <span v-else class="tile-marks" aria-hidden="true">
      <i
        v-for="([x, y, angle], index) in marks"
        :key="index"
        class="tile-mark"
        :class="[suit === 2 ? 'tile-bamboo' : 'tile-circle', `tile-ink-${markColor(index)}`]"
        :style="{ left: `${x}%`, top: `${y}%`, '--mark-tilt': angle ? `${angle}deg` : undefined }"
      ></i>
    </span>
  </span>
</template>

<style scoped>
@font-face {
  font-family: 'Noto Sans TC';
  src: url('/fonts/noto-sans-tc-black-wan.woff2') format('woff2');
  font-style: normal;
  font-weight: 900;
  font-display: swap;
}

.mahjong-tile {
  --tile-default: clamp(22px, 2.3vw, 31px);
  position: relative;
  display: inline-grid;
  flex: none;
  place-items: center;
  width: var(--tile-width, var(--tile-default));
  aspect-ratio: .76;
  box-sizing: border-box;
  overflow: hidden;
  isolation: isolate;
  vertical-align: middle;
  border: 1px solid var(--tile-face-edge);
  border-bottom: max(2px, calc(var(--tile-width, var(--tile-default)) * .11)) solid var(--tile-face-base);
  border-radius: calc(var(--tile-width, var(--tile-default)) * .13);
  background: var(--tile-face-surface);
  box-shadow: inset 0 0 0 1px var(--tile-face-inlay), 0 1px 2px #14291a58;
  color: #1d3030;
  line-height: 1;
  font-size: calc(var(--tile-width, var(--tile-default)) * .5);
}

.tile-hand { --tile-default: clamp(24px, 4vw, 52px); }
.tile-mini { --tile-default: clamp(15px, 1.7vw, 23px); }

.tile-character {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: .015em;
  width: 100%;
  height: 100%;
  font-family: 'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif;
  font-weight: 900;
  line-height: 1;
}

.tile-character span:last-child { color: #ad342e; }

.tile-marks {
  position: absolute;
  inset: 10% 10% 9%;
}

.tile-mark {
  position: absolute;
  display: block;
  transform: translate(-50%, -50%) rotate(var(--mark-tilt, 0deg));
}

.tile-ink-green { --ink: #287154; --ink-dark: #15503e; }
.tile-ink-red { --ink: #b03b33; --ink-dark: #8b2924; }
.tile-ink-blue { --ink: #3c5d83; --ink-dark: #27436a; }

.tile-circle {
  width: var(--circle-size);
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle, var(--ink-dark) 0 19%, #faf3dd 23% 33%, var(--ink) 38% 61%, var(--ink-dark) 65% 78%, transparent 81%);
}

[data-rank='1'] .tile-circle {
  background: repeating-radial-gradient(circle, #b74738 0 12%, #efe1c8 13% 18%, #327453 19% 26%, #efe1c8 27% 31%, #b74738 32% 40%, #efe1c8 41% 48%);
  border: 1px solid #a6352d;
}

.tile-bamboo {
  width: 19%;
  height: 35%;
  border-radius: 35%;
  background: linear-gradient(to bottom, var(--ink-dark) 0 17%, var(--ink) 18% 47%, #eddcbb 48% 55%, var(--ink) 56% 83%, var(--ink-dark) 84% 100%);
}

[data-rank='7'] .tile-bamboo, [data-rank='8'] .tile-bamboo, [data-rank='9'] .tile-bamboo { height: 27%; }
[data-rank='8'] .tile-bamboo { width: 16%; }

.tile-bird { position: absolute; inset: 13% 12%; }
.tile-bird i { position: absolute; display: block; }
.tile-bird-body { z-index: 1; top: 34%; left: 25%; width: 55%; height: 41%; border-radius: 63% 34% 58% 46%; background: #277457; transform: rotate(-27deg); }
.tile-bird-wing { z-index: 2; top: 45%; left: 38%; width: 30%; height: 20%; border-radius: 20% 70% 36%; background: #b44a36; transform: rotate(-23deg); }
.tile-bird-head { z-index: 2; top: 15%; left: 60%; width: 29%; height: 31%; border-radius: 55% 56% 44% 52%; background: radial-gradient(circle at 67% 42%, #f5efdc 0 10%, transparent 13%), #246348; }
.tile-bird-head::after { content: ''; position: absolute; top: 40%; left: 85%; width: 59%; height: 35%; background: #bb5f3c; clip-path: polygon(0 0, 100% 50%, 0 100%); }
.tile-bird-tail { top: 42%; left: 2%; width: 57%; height: 24%; border-radius: 75% 10%; background: linear-gradient(40deg, #30577c, #3e7993); transform: rotate(26deg); }
.tile-bird-feet { top: 62%; left: 49%; width: 13%; height: 22%; border: 1px solid #a75232; border-width: 0 0 1px 1px; transform: rotate(-15deg); }

.tile-back {
  border-color: #174333;
  border-bottom-color: #103c2e;
  background: linear-gradient(145deg, #579177, #3c725d 53%, #24523f);
  box-shadow: inset 0 0 0 1px #86b59a83, 0 1px 2px #14291a58;
}

.tile-back-inlay {
  width: 53%;
  aspect-ratio: 1;
  border: 1px solid #b4cbb887;
  transform: rotate(45deg);
  border-radius: 10%;
}
</style>
