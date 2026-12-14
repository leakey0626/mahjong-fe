<script setup>
import { computed, inject } from 'vue'
import ResilientImage from './ResilientImage.vue'
import { tileFace } from '../domain/hand-layout.js'
import { TILE_MATCH_CONTEXT } from '../domain/tile-match.js'

const props = defineProps({
  tile: { type: Object, default: null },
  size: { type: String, default: 'table' },
  back: Boolean,
  inspect: { type: Boolean, default: true },
  decorative: Boolean,
})

const tileMatch = inject(TILE_MATCH_CONTEXT, null)
const numerals = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']
const suits = ['', '万', '条', '筒']
const faces = import.meta.glob('../assets/mahjong-tiles/*.webp', { eager: true, import: 'default', query: '?url&no-inline' })

const suit = computed(() => Number(props.tile?.suit ?? props.tile?.Suit))
const rank = computed(() => Number(props.tile?.rank ?? props.tile?.Rank))
const face = computed(() => !props.back && faces[`../assets/mahjong-tiles/${suit.value}-${rank.value}.webp`])
const label = computed(() => face.value ? `${numerals[rank.value]}${suits[suit.value]}` : '牌背')
const faceTile = computed(() => face.value ? { suit: suit.value, rank: rank.value } : null)
const faceKey = computed(() => props.decorative ? '' : tileFace(faceTile.value))
const matchEnabled = computed(() => Boolean(faceKey.value && tileMatch?.enabled.value))
const inspectable = computed(() => props.inspect && matchEnabled.value)
const matched = computed(() => matchEnabled.value && tileMatch.face.value === faceKey.value)

function inspectTile() {
  if (inspectable.value) tileMatch.inspect(faceTile.value)
}
</script>

<template>
  <component
    :is="inspectable ? 'button' : 'span'"
    :type="inspectable ? 'button' : undefined"
    class="mahjong-tile"
    :class="[`tile-${size}`, { 'tile-back': !face, 'tile-inspect': inspectable }]"
    :data-suit="suit || undefined"
    :data-rank="rank || undefined"
    :data-tile-face="faceKey || undefined"
    :data-tile-match="matched ? '' : undefined"
    :role="inspectable ? undefined : 'img'"
    :aria-label="inspectable ? `${label}，高亮同牌` : label"
    :aria-hidden="decorative || undefined"
    @click="inspectTile"
  >
    <ResilientImage v-if="face" class="tile-face-art" :src="face" width="152" height="206" alt="" draggable="false" aria-hidden="true">
      <span class="tile-face-fallback" aria-hidden="true">{{ label }}</span>
    </ResilientImage>
    <span v-else class="tile-back-inlay" aria-hidden="true"></span>
  </component>
</template>

<style scoped>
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
  border: 1px solid #eeece9;
  border-right-color: #ded9d7;
  border-bottom: max(2px, calc(var(--tile-width, var(--tile-default)) * .07)) solid #d6d0ce;
  border-radius: calc(var(--tile-width, var(--tile-default)) * .06);
  background: #fafafa;
  box-shadow: 0 1px 2px #14291a58;
}

.tile-hand { --tile-default: clamp(24px, 4vw, 52px); }
.tile-mini { --tile-default: clamp(15px, 1.7vw, 23px); }

.tile-inspect {
  appearance: none;
  -webkit-appearance: none;
  padding: 0;
  cursor: pointer;
  touch-action: manipulation;
}

.mahjong-tile[data-tile-match]::after {
  position: absolute;
  z-index: 1;
  inset: 0;
  border: 2px solid #187ca1;
  border-radius: inherit;
  background: #58cfff20;
  content: '';
  pointer-events: none;
}

.mahjong-tile :deep(.tile-face-art) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}

.tile-face-fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: #352d22;
  font-size: calc(var(--tile-width, var(--tile-default)) * .51);
  font-weight: 850;
  line-height: 1;
  writing-mode: vertical-rl;
  pointer-events: none;
}

.tile-back {
  border-color: #174333;
  border-bottom: max(2px, calc(var(--tile-width, var(--tile-default)) * .11)) solid #103c2e;
  border-radius: calc(var(--tile-width, var(--tile-default)) * .13);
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
