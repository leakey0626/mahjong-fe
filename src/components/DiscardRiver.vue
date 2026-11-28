<script setup>
import { computed, nextTick, onMounted, watch } from 'vue'
import MahjongTile from './MahjongTile.vue'
import { SUITS } from '../game.js'

const props = defineProps({
  groups: { type: Array, required: true },
  lastDiscard: { type: Object, default: null },
  claim: { type: Object, default: null },
  wallRemaining: { type: Number, required: true },
  showLanes: { type: Boolean, default: true },
})

const directions = {
  north: { label: '对家', arrow: '↑' },
  west: { label: '左家', arrow: '←' },
  east: { label: '右家', arrow: '→' },
  south: { label: '下方', arrow: '↓' },
}
const ranks = '一二三四五六七八九'
const lanes = new Map()
const latest = computed(() => {
  const discard = props.lastDiscard
  const claim = props.claim
  const seat = claim?.from_seat ?? discard?.seat_index
  const tile = claim?.tile ?? discard?.tile
  const group = props.groups.find((group) => group.index === seat)
  if (!group || !tile) return null

  const tileFace = `${ranks[tile.rank - 1]}${SUITS[tile.suit - 1]}`
  return {
    tile, group,
    name: group.name || directions[group.position].label,
    action: `${claim?.rob_kong ? '尝试补杠' : '打出'}${tileFace}`,
  }
})

function isLatest(group, tile, index) {
  const discard = props.lastDiscard
  return !props.claim?.rob_kong && discard?.seat_index === group.index && index === group.tiles.length - 1
    && discard.tile.suit === tile.suit && discard.tile.rank === tile.rank
}

function rememberLane(seat, element) {
  if (element) lanes.set(seat, element)
  else lanes.delete(seat)
}

function scrollToNewest(lane) {
  lane.scrollLeft = lane.scrollWidth
}

onMounted(() => lanes.forEach(scrollToNewest))
watch(() => props.groups.map((group) => group.tiles.length), async (counts, previousCounts) => {
  const updatedLanes = props.groups.filter((group, index) => counts[index] !== previousCounts[index])
    .map((group) => lanes.get(group.index))
    .filter((lane) => lane && lane.scrollWidth - lane.clientWidth - lane.scrollLeft <= 3)
  await nextTick()
  updatedLanes.forEach(scrollToNewest)
})
</script>

<template>
  <section class="discard-river" aria-label="弃牌区">
    <div class="discard-header">
      <div class="table-readout">
        <span>牌墙剩余</span>
        <strong>{{ wallRemaining }}</strong>
        <span>张</span>
      </div>
      <div class="discard-recent" aria-live="polite" aria-atomic="true">
        <div v-if="latest" class="discard-recent-note" :class="{ 'discard-recent-claim': claim }">
          <span class="discard-recent-direction" aria-hidden="true">{{ directions[latest.group.position].arrow }}</span>
          <span class="discard-recent-caption" :title="latest.name + latest.action">
            <span class="discard-recent-owner">{{ latest.name }}</span><span>{{ latest.action }}</span>
          </span>
          <MahjongTile :tile="latest.tile" size="mini" aria-hidden="true" />
        </div>
        <p v-else class="discard-recent-note discard-recent-empty">
          {{ groups.some((group) => group.tiles.length) ? '弃牌区' : '尚未出牌' }}
        </p>
      </div>
    </div>

    <div v-if="showLanes" class="discard-lanes">
      <div
        v-for="group in groups"
        :key="group.index"
        class="discard-lane"
        :class="{ 'discard-lane-recent': latest?.group.index === group.index && !claim?.rob_kong }"
      >
        <span class="discard-owner" :title="group.name || directions[group.position].label" aria-hidden="true">
          <span class="discard-direction">{{ directions[group.position].arrow }}</span>
          <span class="discard-owner-name">{{ group.name || directions[group.position].label }}</span>
        </span>
        <div
          class="discard-tiles"
          :ref="(element) => rememberLane(group.index, element)"
          :aria-label="`${directions[group.position].label}${group.name ? ` ${group.name}` : ''}的弃牌，共 ${group.tiles.length} 张`"
          :tabindex="group.tiles.length ? 0 : undefined"
          role="group"
        >
          <MahjongTile
            v-for="(tile, index) in group.tiles"
            :key="isLatest(group, tile, index) ? `latest-${lastDiscard.turn_seq}` : index"
            :tile="tile"
            size="mini"
            :class="{ 'discard-latest-tile': isLatest(group, tile, index) }"
          />
          <span v-if="!group.tiles.length" class="discard-empty">—</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.discard-river {
  --river-tile-width: clamp(18px, 2vw, 24px);
  display: grid;
  justify-items: center;
  gap: 5px;
  width: min(100%, 575px);
  min-width: 0;
  color: #f4edda;
}

.discard-header {
  display: grid;
  justify-items: center;
  gap: 3px;
  min-width: 0;
  max-width: 100%;
}

.discard-recent {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-items: center;
  align-items: center;
  width: 100%;
  min-width: 0;
  min-height: 29px;
}

.discard-recent-note {
  --tile-width: 17px;
  display: flex;
  align-items: center;
  max-width: 100%;
  min-height: 29px;
  gap: 5px;
  padding: 2px 7px;
  border: 1px solid #bca976aa;
  border-radius: 6px;
  background: #163a2dd9;
  color: #e9dec2;
  font-size: 11px;
  white-space: nowrap;
}

.discard-recent-direction { flex: none; color: #d5ca98; }
.discard-recent-caption { display: flex; min-width: 0; }
.discard-recent-owner { min-width: 0; overflow: hidden; color: #f6e8c7; font-weight: 750; text-overflow: ellipsis; }
.discard-recent-caption > :last-child { flex: none; }
.discard-recent-claim { border-color: #ecc57f; color: #ffda94; box-shadow: 0 0 9px #eed08a2b; }
.discard-recent-empty { border-color: transparent; background: transparent; color: #e2e8cf; }

.discard-lanes { display: grid; gap: 2px; width: 100%; min-width: 0; }

.discard-lane {
  display: grid;
  grid-template-columns: minmax(60px, 85px) minmax(0, 1fr);
  align-items: center;
  gap: 4px;
  min-width: 0;
  border: 1px solid #becda337;
  border-radius: 5px;
  padding-inline: 5px 2px;
  background: #163c3036;
  text-align: left;
}

.discard-lane-recent { border-color: #d4bd8780; background: #2c413039; }
.discard-owner { display: flex; align-items: center; gap: 4px; min-width: 0; font-size: 11px; }
.discard-direction { flex: none; width: 12px; color: #e7d6a4; text-align: center; }
.discard-owner-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.discard-lane-recent .discard-owner { color: #fae8b8; font-weight: 750; }

.discard-tiles {
  --tile-width: var(--river-tile-width);
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: calc(var(--river-tile-width) / .76 + 6px);
  gap: 2px;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 3px;
  overscroll-behavior-inline: contain;
  scrollbar-color: #a6b491 transparent;
  scrollbar-width: thin;
}

.discard-tiles:focus-visible { outline: 1px solid #f8dfa6; outline-offset: -1px; }
.discard-latest-tile { outline: 2px solid #efcc7a; animation: discard-in .25s ease-out both; }
.discard-empty { color: #c3cdb7; font-size: 11px; }

@keyframes discard-in { from { opacity: .5; transform: translateY(-2px); } to { opacity: 1; transform: none; } }

@media (min-width: 861px) and (max-height: 800px) {
  .discard-river { --river-tile-width: 19px; }
}

@media (max-width: 570px) {
  .discard-river { --river-tile-width: 16px; display: contents; }
  .discard-header { grid-area: center; justify-self: center; }
  .discard-lanes { grid-area: river; justify-self: center; }
  .discard-lane { grid-template-columns: minmax(0, 48px) minmax(0, 1fr); gap: 1px; padding-inline: 3px 1px; }
  .discard-owner { gap: 2px; font-size: 10px; }
  .discard-direction { width: 10px; }
  .discard-tiles { gap: 1px; }
}
</style>
