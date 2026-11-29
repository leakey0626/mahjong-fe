<script setup>
import { computed } from 'vue'
import MahjongTile from './MahjongTile.vue'

const props = defineProps({
  meld: { type: Object, required: true },
  ownerSeat: { type: Number, required: true },
})

const kinds = { 1: '碰', 2: '明杠', 3: '暗杠', 4: '补杠' }
const sources = {
  1: { label: '右家', arrow: '→' },
  2: { label: '对家', arrow: '↑' },
  3: { label: '左家', arrow: '←' },
}
const kind = computed(() => props.meld.kind ?? props.meld.Kind)
const tiles = computed(() => props.meld.tiles ?? props.meld.Tiles ?? [])
const relativeSeat = computed(() => {
  const fromSeat = props.meld.from_seat ?? props.meld.FromSeat
  if ((kind.value !== 2 && kind.value !== 4) || !Number.isInteger(fromSeat) || fromSeat < 0 || fromSeat > 3) return 0
  return (fromSeat - props.ownerSeat + 4) % 4
})
const source = computed(() => sources[relativeSeat.value])
const added = computed(() => kind.value === 4 && source.value && tiles.value.length === 4)
const base = computed(() => added.value ? tiles.value.slice(0, 3) : tiles.value)
const sideways = computed(() => {
  if (relativeSeat.value === 3) return 0
  if (relativeSeat.value === 2) return Math.floor((base.value.length - 1) / 2)
  return relativeSeat.value === 1 ? base.value.length - 1 : -1
})
const label = computed(() => kinds[kind.value] || '副露')
</script>

<template>
  <div class="mahjong-meld" role="group" :aria-label="source ? `${label}，来自${source.label}` : label" :data-kind="kind">
    <div class="meld-tiles" :class="{ 'meld-tiles-added': added }">
      <span
        v-for="(tile, index) in base"
        :key="index"
        class="meld-tile-slot"
        :class="{ 'meld-sideways': index === sideways }"
      >
        <MahjongTile class="meld-tile" :tile="tile" :back="kind === 3 && (index === 1 || index === 2)" size="mini" />
        <MahjongTile v-if="added && index === sideways" class="meld-added-tile" :tile="tiles[3]" size="mini" />
      </span>
    </div>
    <span class="meld-label" aria-hidden="true">{{ label }}<span v-if="source">{{ source.arrow }}</span></span>
  </div>
</template>

<style scoped>
.mahjong-meld {
  --tile-width: var(--meld-tile-size, 17px);
  --meld-tile-height: calc(var(--tile-width) / .76);
  --meld-side-offset: calc((var(--meld-tile-height) - var(--tile-width)) / 2);
  display: grid;
  justify-items: center;
  align-content: end;
  flex: none;
  gap: 2px;
  max-width: 100%;
}

.meld-tiles { display: flex; align-items: flex-end; justify-content: center; gap: 1px; }
.meld-tiles-added { padding-top: calc(var(--tile-width) * .65); }

.meld-tile-slot {
  position: relative;
  display: grid;
  place-items: end center;
  width: var(--tile-width);
  height: var(--meld-tile-height);
}

.meld-sideways { width: var(--meld-tile-height); }
.meld-sideways > .meld-tile { transform: translateY(var(--meld-side-offset)) rotate(-90deg); }
.meld-added-tile {
  position: absolute;
  bottom: calc(var(--tile-width) - 1px);
  left: 50%;
  transform: translate(-50%, var(--meld-side-offset)) rotate(-90deg);
}

.meld-label {
  display: inline-flex;
  gap: 2px;
  padding: 1px 4px;
  border: 1px solid #c8ca9738;
  border-radius: 4px;
  background: #1c4335;
  color: #f5e8c6;
  font-size: calc(10px + var(--table-font-increase, 0px));
  font-weight: 750;
  line-height: 1.15;
  white-space: nowrap;
}

.meld-label > span { color: #e5d3a3; }
</style>
