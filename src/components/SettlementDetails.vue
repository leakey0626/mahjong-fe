<script setup>
import { computed } from 'vue'
import MahjongTile from './MahjongTile.vue'
import { fanName, playerName, SCORE_ITEMS, signed, winLabel } from '../game.js'

const props = defineProps({
  settlement: { type: Object, required: true },
  seats: { type: Array, required: true },
  wins: { type: Array, default: () => [] },
  userId: { type: Number, default: 0 },
})

const DISCARD_WIN = 4
const SELF_DRAW = 5

function scoreLabel(item, win) {
  if (item.kind === SELF_DRAW || (win?.self_draw && item.counterparty_seat == null)) {
    return item.amount < 0 && win ? `${playerName(props.seats, win.seat)}自摸` : '自摸'
  }
  if (item.kind === DISCARD_WIN) {
    const other = item.counterparty_seat ?? (item.amount > 0 ? win?.from_seat : win?.seat)
    if (Number.isInteger(other) && other >= 0) {
      const name = playerName(props.seats, other)
      return item.amount > 0 ? `${name} 点炮` : `点炮给 ${name}`
    }
  }
  return SCORE_ITEMS[item.kind]
}

const rows = computed(() => props.settlement.entries.map((entry) => {
  const wins = props.wins || []
  const win = wins.find((win) => win.seat === entry.seat_index)
  // Older score records used the discard-win kind for all wins and omitted the other seat.
  const payments = wins.flatMap((win) => {
    const payers = win.payers ?? (win.self_draw ? [] : [win.from_seat])
    if (win.seat === entry.seat_index) return payers.map(() => win)
    return payers.includes(entry.seat_index) ? [win] : []
  })
  const items = (entry.items || []).map((item) => ({
    ...item,
    label: scoreLabel(item, item.kind === DISCARD_WIN || item.kind === SELF_DRAW ? payments.shift() : undefined),
  }))
  const outcome = win ? winLabel(win, props.seats) : items.find((item) =>
    item.amount > 0 && (item.kind === DISCARD_WIN || item.kind === SELF_DRAW),
  )?.label || '胡牌'
  return { entry, outcome, items }
}))
</script>

<template>
  <ul class="settlement-list">
    <li v-for="{ entry, outcome, items } in rows" :key="entry.seat_index" class="settlement-entry">
      <div class="settlement-line">
        <strong>{{ playerName(seats, entry.seat_index) }} <span v-if="entry.user_id === userId" class="muted">（你）</span></strong>
        <strong :class="entry.delta_coins < 0 ? 'negative' : 'positive'">{{ signed(entry.delta_coins) }}</strong>
      </div>
      <p v-if="entry.won" class="muted">{{ outcome }} · {{ entry.fan_total }} 番 · {{ entry.multiplier }} 倍<span v-if="entry.fans?.length"> · {{ entry.fans.map((fan) => `${fanName(fan.name)} ${fan.fan} 番`).join('、') }}</span></p>
      <p v-else class="muted">未胡 · 0 番</p>
      <p v-if="entry.hua_zhu" class="muted">查花猪</p>
      <div v-if="entry.tings?.length" class="settlement-tiles">
        <span class="muted">听牌最高 {{ entry.ting_fan_total }} 番</span>
        <MahjongTile v-for="tile in entry.tings" :key="`${tile.suit}-${tile.rank}`" :tile="tile" size="mini" />
      </div>
      <ul v-if="items.length" class="settlement-items">
        <li v-for="(item, index) in items" :key="index">
          <span>{{ item.label }}</span> {{ signed(item.amount) }}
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
