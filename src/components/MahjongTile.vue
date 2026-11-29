<script setup>
import { computed } from 'vue'

const props = defineProps({
  tile: { type: Object, default: null },
  size: { type: String, default: 'table' },
  back: Boolean,
})

const numerals = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九']
const suits = ['', '万', '条', '筒']
const faces = import.meta.glob('../assets/mahjong-tiles/*.webp', { eager: true, import: 'default', query: '?url&no-inline' })

const suit = computed(() => Number(props.tile?.suit ?? props.tile?.Suit))
const rank = computed(() => Number(props.tile?.rank ?? props.tile?.Rank))
const face = computed(() => !props.back && faces[`../assets/mahjong-tiles/${suit.value}-${rank.value}.webp`])
const label = computed(() => face.value ? `${numerals[rank.value]}${suits[suit.value]}` : '牌背')
</script>

<template>
  <span
    class="mahjong-tile"
    :class="[`tile-${size}`, { 'tile-back': !face }]"
    :data-suit="suit || undefined"
    :data-rank="rank || undefined"
    role="img"
    :aria-label="label"
  >
    <img v-if="face" class="tile-face-art" :src="face" width="152" height="206" alt="" draggable="false" aria-hidden="true">
    <span v-else class="tile-back-inlay" aria-hidden="true"></span>
  </span>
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

.tile-face-art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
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
