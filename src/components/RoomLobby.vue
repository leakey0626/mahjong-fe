<script setup>
import RankTrophy from './RankTrophy.vue'
import { PHASE_LABELS, portraitUrl, signed } from '../game.js'

defineProps({
  tables: { type: Array, required: true },
  leaderboard: { type: Array, default: () => [] },
  seatedTableId: { type: String, default: '' },
  enabled: Boolean,
  notice: { type: String, default: '' },
})
defineEmits(['create', 'join', 'observe'])
</script>

<template>
  <section
    class="panel room-lobby"
    :class="{ 'room-lobby-empty': !tables.length && !leaderboard.length }"
    aria-label="大厅"
  >
    <section v-if="leaderboard.length" class="lobby-leaderboard" aria-labelledby="leaderboard-title">
      <h2 id="leaderboard-title">排行榜</h2>
      <ol class="leaderboard-list">
        <li v-for="entry in leaderboard" :key="entry.user_id" class="leaderboard-row" :data-rank="entry.rank">
          <span class="leaderboard-rank">
            <RankTrophy v-if="entry.rank <= 3" :rank="entry.rank" :label="`第 ${entry.rank} 名`" />
            <template v-else>{{ entry.rank }}</template>
          </span>
          <img :src="portraitUrl(entry.avatar, entry.user_id)" width="32" height="32" alt="">
          <span class="leaderboard-name" :title="entry.nickname">{{ entry.nickname }}</span>
          <strong class="leaderboard-score">{{ signed(entry.score) }}</strong>
        </li>
      </ol>
    </section>
    <div class="room-lobby-header">
      <h2 v-if="tables.length">房间列表</h2>
      <button
        type="button" class="button primary"
        :disabled="!enabled || Boolean(seatedTableId)"
        :title="seatedTableId ? '请先离开已入座的房间' : undefined"
        @click="$emit('create')"
      >创建房间</button>
    </div>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <ul v-if="tables.length" class="room-list">
      <li v-for="table in tables" :key="table.table_id" class="room-row">
        <div class="room-meta">
          <h3>{{ table.table_id }} 号房</h3>
          <p>{{ table.seat_count }}/4 · {{ PHASE_LABELS[table.phase] || '等候中' }}</p>
        </div>
        <ul class="room-players" aria-label="已入座玩家">
          <li v-for="player in table.players" :key="player.user_id" class="room-player">
            <img :src="portraitUrl(player.avatar, player.user_id)" width="34" height="34" alt="">
            <span :title="player.nickname">{{ player.nickname }}</span>
          </li>
        </ul>
        <button
          v-if="seatedTableId === table.table_id || table.joinable"
          type="button" class="button primary room-entry"
          :disabled="!enabled || Boolean(seatedTableId && seatedTableId !== table.table_id)"
          :title="seatedTableId && seatedTableId !== table.table_id ? '请先离开已入座的房间' : undefined"
          :aria-label="`${seatedTableId === table.table_id ? '返回' : '加入'} ${table.table_id} 号房`"
          @click="$emit('join', table.table_id)"
        >{{ seatedTableId === table.table_id ? '返回牌桌' : '加入' }}</button>
        <button
          v-else type="button" class="button quiet room-entry"
          :disabled="!enabled"
          :aria-label="`观战 ${table.table_id} 号房`"
          @click="$emit('observe', table.table_id)"
        >观战</button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.room-lobby { padding: clamp(14px, 2.25vw, 28px); gap: 18px; }
.lobby-leaderboard { display: grid; gap: 8px; width: 100%; }
.lobby-leaderboard h2 { color: #493824; font: 830 clamp(18px, 2vw, 24px)/1.15 var(--serif); }
.leaderboard-list { display: grid; gap: 6px; }
.leaderboard-row {
  display: grid;
  grid-template-columns: 28px 32px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  padding: 6px 12px 6px 8px;
  border: 1px solid #e6d8bd;
  border-radius: 8px;
  background: #fbf4e6;
}
.leaderboard-row[data-rank='1'] { border-color: #e2c887; background: #fdf6e2; }
.leaderboard-rank { display: grid; place-items: center; color: #7c674d; font: 800 13px/1 var(--mono, monospace); }
.leaderboard-row img { border: 1px solid #c8ac83; border-radius: 6px; background: #eee1cb; object-fit: cover; }
.leaderboard-name { overflow: hidden; font-size: 14px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.leaderboard-score { color: #28704d; font: 800 14px/1 var(--mono, monospace); }
.room-lobby-header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.room-lobby-header h2 { color: #493824; font: 830 clamp(21px, 2.3vw, 28px)/1.15 var(--serif); }
.room-lobby-empty { min-height: clamp(138px, 26vh, 218px); align-content: center; justify-items: center; }
.room-list { display: grid; gap: 8px; }
.room-row {
  display: grid;
  grid-template-columns: minmax(95px, .7fr) minmax(0, 2fr) auto;
  align-items: center;
  gap: clamp(8px, 2vw, 22px);
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid #e1d3b9;
  border-radius: 8px;
  background: #f7efe0;
}
.room-meta { display: grid; gap: 4px; min-width: 0; }
.room-meta h3 { overflow-wrap: anywhere; font-size: 16px; line-height: 1.2; }
.room-meta p { color: var(--muted); font-size: 12px; }
.room-players { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 43px), 1fr)); align-items: start; gap: 6px; min-width: 0; }
.room-player { display: grid; justify-items: start; gap: 3px; min-width: 0; }
.room-player img { border: 1px solid #c8ac83; border-radius: 6px; background: #eee1cb; object-fit: cover; }
.room-player span { min-width: 0; max-width: 100%; overflow-wrap: anywhere; font-size: 12px; }
.room-entry { justify-self: end; min-width: 64px; }

@media (max-width: 540px) {
  .room-row { grid-template-columns: minmax(0, 1fr) auto; gap: 9px 12px; padding: 10px; }
  .room-players { grid-area: 2 / 1; }
  .room-entry { grid-area: 1 / 2 / 3; }
  .room-meta { grid-template-columns: auto minmax(0, 1fr); align-items: baseline; column-gap: 6px; }
}
</style>
