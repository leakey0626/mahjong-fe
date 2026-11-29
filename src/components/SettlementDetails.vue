<script setup>
import MahjongTile from './MahjongTile.vue'
import { playerName, SCORE_ITEMS, signed } from '../game.js'

defineProps({
  settlement: { type: Object, required: true },
  seats: { type: Array, required: true },
  userId: { type: Number, default: 0 },
})
</script>

<template>
  <ul class="settlement-list">
    <li v-for="entry in settlement.entries" :key="entry.seat_index" class="settlement-entry">
      <div class="settlement-line">
        <strong>{{ playerName(seats, entry.seat_index) }} <span v-if="entry.user_id === userId" class="muted">（你）</span></strong>
        <strong :class="entry.delta_coins < 0 ? 'negative' : 'positive'">{{ signed(entry.delta_coins) }}</strong>
      </div>
      <p v-if="entry.won" class="muted">胡牌 {{ entry.fan_total }} 番 · {{ entry.multiplier }} 倍<span v-if="entry.fans?.length"> · {{ entry.fans.map((fan) => `${fan.name} ${fan.fan} 番`).join('、') }}</span></p>
      <p v-else class="muted">未胡 · 0 番</p>
      <p v-if="entry.hua_zhu" class="muted">查花猪</p>
      <div v-if="entry.tings?.length" class="settlement-tiles">
        <span class="muted">听牌最高 {{ entry.ting_fan_total }} 番</span>
        <MahjongTile v-for="tile in entry.tings" :key="`${tile.suit}-${tile.rank}`" :tile="tile" size="mini" />
      </div>
      <ul v-if="entry.items?.length" class="settlement-items">
        <li v-for="(item, index) in entry.items" :key="index">
          <span>{{ SCORE_ITEMS[item.kind] }}</span> {{ signed(item.amount) }}
        </li>
      </ul>
    </li>
  </ul>
</template>

<style scoped>
.settlement-list, .settlement-items { list-style: none; padding: 0; margin: 0; }
.settlement-list { display: grid; gap: .65rem; }
.settlement-entry { display: grid; gap: .4rem; padding: .75rem; border: 1px solid var(--line, #d7c7ad); border-radius: 12px; }
.settlement-line { display: flex; align-items: baseline; justify-content: space-between; gap: .5rem; }
.settlement-items { display: flex; flex-wrap: wrap; gap: .35rem .75rem; font-size: calc(.85rem + var(--table-font-increase, 0px)); }
.settlement-items span { color: var(--muted, #625747); }
.settlement-tiles { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem; }
</style>
