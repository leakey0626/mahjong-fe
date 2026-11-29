<script setup>
import { computed } from 'vue'
import MahjongMeld from './MahjongMeld.vue'
import MahjongTile from './MahjongTile.vue'
import { fanName, portraitUrl } from '../game.js'

const props = defineProps({
  seat: { type: Object, default: null },
  player: { type: Object, default: null },
  position: { type: String, default: 'south' },
  active: Boolean,
  self: Boolean,
  viewing: Boolean,
  dealer: Boolean,
  ended: Boolean,
  win: { type: Object, default: null },
  winRank: { type: Number, default: 0 },
  winSource: { type: String, default: '' },
  latestAction: { type: Object, default: null },
  settlement: { type: Object, default: null },
  exchangeTarget: Boolean,
  ready: { type: Boolean, default: null },
  score: { type: Number, default: undefined },
  canRemoveBot: Boolean,
  botActionDisabled: Boolean,
  botLeaving: Boolean,
})
defineEmits(['remove-bot'])

const positions = { north: '对家', west: '左家', east: '右家', south: '本位' }
const suitNames = { 1: '万', 2: '条', 3: '筒' }
const trophies = ['', '率先胡牌 · 金杯', '第二位胡牌 · 银杯', '第三位胡牌 · 铜杯']
const actionLabels = { pong: '碰！', kong: '杠！', win: '胡！' }
const seatIndex = computed(() => props.seat?.seat_index ?? props.seat?.SeatIndex ?? props.player?.seat_index)
const userId = computed(() => props.seat?.user_id ?? props.seat?.UserId ?? props.player?.user_id)
const seated = computed(() => Boolean(userId.value || props.seat?.status === 1 || props.seat?.Status === 1))
const nickname = computed(() => props.seat?.nickname || props.seat?.Nickname || props.player?.nickname || '玩家')
const acting = computed(() => props.active || props.player?.is_acting || props.player?.IsActing)
const won = computed(() => Boolean(props.win || props.settlement?.won || props.player?.is_won || props.player?.IsWon))
const isDealer = computed(() => props.dealer || (props.player?.is_dealer ?? props.player?.IsDealer))
const hasDingque = computed(() => props.player?.has_dingque ?? props.player?.HasDingque ?? props.seat?.has_dingque ?? props.seat?.HasDingque)
const dingqueSuit = computed(() => props.player?.dingque_suit ?? props.player?.DingqueSuit ?? props.seat?.dingque_suit ?? props.seat?.DingqueSuit)
const melds = computed(() => props.player?.melds ?? props.player?.Melds ?? [])
const reveals = computed(() => props.ended ? (props.player?.revealed_tiles ?? props.player?.RevealedTiles ?? []) : [])
const tileCount = computed(() => props.player?.tile_count ?? props.player?.TileCount ?? 0)
const displayTileCount = computed(() => reveals.value.length || tileCount.value)
const revealedWinIndex = computed(() => {
  const tile = props.win?.tile
  return tile ? reveals.value.findLastIndex((face) => face.suit === tile.suit && face.rank === tile.rank) : -1
})
const hasPublicHand = computed(() => seated.value && props.player && (props.ended || (!props.self && !props.viewing)))
const fanTotal = computed(() => props.settlement?.fan_total ?? props.win?.fan_total)
const fans = computed(() => props.settlement?.fans ?? props.win?.fans ?? [])
const waitingTiles = computed(() => props.settlement?.tings ?? [])
const seatScore = computed(() => props.score ?? props.seat?.session_delta ?? props.seat?.SessionDelta ?? 0)
const scoreText = computed(() => seatScore.value > 0 ? `+${seatScore.value}` : String(seatScore.value))
const portrait = computed(() => portraitUrl(props.seat?.avatar || props.seat?.Avatar || props.player?.avatar, userId.value))
const winLabel = computed(() => props.win?.self_draw ? '自摸' : props.winSource ? '点炮' : '胡牌')
</script>

<template>
  <div
    class="seat-panel"
    :class="[`seat-${position}`, { 'is-acting': acting, 'is-self': self, 'is-won': won, 'is-empty': !seated, 'is-finished': ended, 'is-exchange-target': exchangeTarget, 'has-seat-action': latestAction }]"
    :aria-label="`${positions[position]}${seated ? ` ${nickname}` : ' 空位'}`"
  >
    <div v-if="seated" class="seat-plate">
      <span
        v-if="won && trophies[winRank]"
        class="seat-trophy" :data-rank="winRank" role="img"
        :aria-label="trophies[winRank]"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">
          <path d="M7 5H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4M12 14v5m-4 1h8" fill="none" />
          <path d="M7 3h10v6a5 5 0 0 1-10 0z" />
        </svg>
      </span>
      <slot name="portrait" :src="portrait" :nickname="nickname">
        <button
          v-if="canRemoveBot" type="button" class="seat-portrait seat-portrait-action"
          :disabled="botActionDisabled" :aria-label="`请走 ${nickname}`" title="请走机器人"
          @click="$emit('remove-bot')"
        ><img :src="portrait" alt=""></button>
        <span v-else class="seat-portrait" aria-hidden="true"><img :src="portrait" alt=""></span>
      </slot>
      <div class="seat-details">
        <div class="seat-name-line">
          <strong class="seat-name" :title="nickname">{{ nickname }}</strong>
          <span v-if="self" class="seat-tag">我</span>
          <span v-else-if="viewing" class="seat-tag">视角</span>
        </div>
        <div class="seat-data-line">
          <span v-if="!won || ended" :class="{ 'positive-score': seatScore > 0, 'negative-score': seatScore < 0 }" :aria-label="`积分 ${scoreText}`">{{ scoreText }}</span>
          <span v-if="!won && ended && player" class="seat-state">未胡</span>
          <span v-else-if="!won && isDealer" class="seat-state is-gold">庄</span>
          <span v-if="hasDingque && suitNames[dingqueSuit]" class="seat-state" :data-suit="dingqueSuit">缺{{ suitNames[dingqueSuit] }}</span>
          <span v-else-if="hasDingque" class="seat-state">已选缺门</span>
        </div>
      </div>
      <span v-if="acting" class="seat-turn" aria-label="当前行动"></span>
      <div class="seat-action-layer" aria-live="polite">
        <div v-if="latestAction" :key="latestAction.seq" class="seat-action" :data-action="latestAction.action">
          <span class="seat-action-text" aria-hidden="true">{{ actionLabels[latestAction.action] }}</span>
          <span class="seat-action-announcement">{{ nickname }}{{ actionLabels[latestAction.action] }}</span>
        </div>
      </div>
    </div>
    <div v-else class="seat-plate seat-empty">
      <span class="seat-empty-mark" aria-hidden="true">{{ positions[position]?.slice(0, 1) }}</span><span>空位</span>
    </div>
    <div v-if="seated && won" class="seat-win">
      <span class="seat-win-label" :title="`${winSource}${winLabel}`">
        <span v-if="winSource" class="seat-win-source">{{ winSource }}</span>{{ winLabel }}
      </span>
      <div v-if="!ended && win?.tile" class="seat-win-tile" role="group" aria-label="胡牌">
        <MahjongTile :tile="win.tile" size="mini" />
      </div>
    </div>
    <span v-if="seated && ready !== null" class="seat-ready" :class="{ 'seat-ready-on': ready }">
      {{ ready ? '已准备' : '待准备' }}
    </span>
    <span v-if="botLeaving" class="seat-ready" title="本手后离开" aria-label="本手后离开">待离场</span>
    <span v-if="seated && exchangeTarget" class="seat-target">换给此家</span>

    <div v-if="hasPublicHand" class="seat-hand-display">
      <span class="seat-hand-count">手牌 <strong>{{ displayTileCount }}</strong> 张</span>
      <div v-if="ended && reveals.length" class="seat-open-hand" role="group" aria-label="终局手牌">
        <MahjongTile
          v-for="(tile, index) in reveals"
          :key="index"
          :tile="tile"
          :class="{ 'seat-reveal-win': index === revealedWinIndex }"
          size="mini"
        />
      </div>
      <span v-else-if="!ended && !won && tileCount" class="seat-tile-stack" aria-hidden="true">
        <MahjongTile v-for="tile in tileCount" :key="tile" back size="mini" />
      </span>
    </div>
    <div
      v-if="seated && melds.length && (ended || !won || self)"
      class="seat-melds" :tabindex="!ended && melds.length > 1 ? 0 : undefined" role="group" aria-label="副露"
    >
      <MahjongMeld v-for="(meld, index) in melds" :key="index" :meld="meld" :owner-seat="seatIndex" />
    </div>
    <div v-if="seated && ended && player" class="seat-result">
      <template v-if="won">
        <span v-if="fanTotal != null" class="seat-result-fan">总番 {{ fanTotal }}</span>
        <span v-if="fans.length" class="seat-result-names">
          <span v-for="(fan, index) in fans" :key="index">{{ fanName(fan.name) }} {{ fan.fan }} 番</span>
        </span>
      </template>
      <template v-else>
        <span class="seat-result-unwon">总番 0</span>
        <template v-if="waitingTiles.length">
          <span class="seat-result-fan">听牌<span v-if="settlement.ting_fan_total">最高 {{ settlement.ting_fan_total }} 番</span></span>
          <div class="seat-waits" role="group" aria-label="听牌牌面">
            <MahjongTile v-for="(tile, index) in waitingTiles" :key="index" :tile="tile" size="mini" />
          </div>
        </template>
        <span v-else-if="settlement?.hua_zhu" class="seat-result-fan">花猪</span>
      </template>
    </div>
    <slot></slot>
  </div>
</template>

<style scoped>
.seat-panel {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  z-index: 1;
}

.seat-plate {
  position: relative;
  display: flex;
  min-width: 102px;
  max-width: 100%;
  min-height: 48px;
  align-items: center;
  gap: 7px;
  padding: 4px 9px 4px 4px;
  border: 1px solid #b8996a;
  border-radius: 9px;
  background: linear-gradient(140deg, #fff1d9, #e7d3b1);
  color: #463323;
  box-shadow: inset 0 0 0 1px #fff3d6b0, 0 3px 7px #07291e50;
  line-height: 1.2;
}

.is-self .seat-plate { background: linear-gradient(130deg, #fff0cc, #e9c991); }
.is-acting .seat-plate, .is-won .seat-plate { border-color: #fce4a7; box-shadow: inset 0 0 0 1px #fff3d6b0, 0 0 0 2px #a36c37, 0 0 0 4px #f4cc77a5, 0 5px 15px #10281b66; }
.is-exchange-target .seat-plate { border-color: #eaffc0; box-shadow: inset 0 0 0 1px #fff3d6b0, 0 0 0 2px #40695b, 0 0 0 4px #d8ec9e, 0 3px 14px #122d205e; }

.seat-trophy {
  position: absolute;
  z-index: 1;
  inset-block-start: -8px;
  inset-inline-start: -8px;
  display: grid;
  place-items: center;
  width: 24px;
  aspect-ratio: 1;
  border: 1px solid var(--trophy-outline);
  border-radius: 50%;
  background: var(--trophy-background);
  box-shadow: 0 1px 3px #3f2e1e79;
  pointer-events: none;
}

.seat-trophy svg { width: 75%; fill: var(--trophy-fill); stroke: var(--trophy-outline); stroke-width: 1.7; }
.seat-trophy[data-rank='1'] { --trophy-background: #fff1bb; --trophy-fill: #e9ac38; --trophy-outline: #865618; }
.seat-trophy[data-rank='2'] { --trophy-background: #edf2f5; --trophy-fill: #b3c2ce; --trophy-outline: #546774; }
.seat-trophy[data-rank='3'] { --trophy-background: #f9e0c9; --trophy-fill: #d99567; --trophy-outline: #875038; }

.seat-portrait {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--table-avatar-size, 34px);
  height: var(--table-avatar-size, 34px);
  padding: 1px;
  overflow: hidden;
  border: 1px solid #be9f74;
  border-radius: 5px;
  background: #f1ddbb;
}

.seat-portrait img { display: block; width: 100%; height: 100%; border-radius: 3px; object-fit: cover; }
.seat-portrait-action:hover:not(:disabled) { border-color: #2c624c; box-shadow: 0 0 0 1px #2c624c; }
[src$='/7.png'] { image-rendering: auto; }
.seat-details { min-width: 0; display: grid; gap: 4px; }
.seat-ready {
  padding: 2px 5px;
  border-radius: 4px;
  background: #153d3291;
  color: #f4e2c0;
  font-size: calc(11px + var(--table-font-increase, 0px));
  line-height: 1.35;
  white-space: nowrap;
}
.seat-ready-on {
  background: #e4edd6;
  color: #255742;
}
.seat-target {
  padding: 2px 5px;
  border-radius: 4px;
  background: #e9f2ca;
  color: #30553d;
  font-size: calc(10px + var(--table-font-increase, 0px));
  font-weight: 750;
  white-space: nowrap;
}
.seat-name-line, .seat-data-line { display: flex; min-width: 0; align-items: center; gap: 4px; }
.seat-name { overflow: hidden; max-width: 100px; text-overflow: ellipsis; white-space: nowrap; font-size: calc(13px + var(--table-font-increase, 0px)); }
.seat-data-line { flex-wrap: wrap; color: #79634d; font: 700 calc(10px + var(--table-font-increase, 0px))/1.1 var(--mono, monospace); }
.seat-tag, .seat-state { flex: none; font-size: calc(9px + var(--table-font-increase, 0px)); font-weight: 800; white-space: nowrap; }
.seat-tag { border-radius: 2px; padding: 2px 3px; background: #b3bc9d6b; color: #365345; }
.seat-state { font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.seat-state.is-gold { color: #88541f; }
.seat-win { display: flex; align-items: flex-start; gap: 4px; min-width: 0; max-width: 100%; }
.seat-win-label {
  display: inline-flex;
  min-width: 0;
  max-width: 100%;
  align-items: center;
  padding: 2px 6px;
  border: 1px solid #e1b46f;
  border-radius: 5px;
  background: #754925;
  color: #fff1d4;
  font-size: calc(10px + var(--table-font-increase, 0px));
  font-weight: 800;
  line-height: 1.15;
  white-space: nowrap;
}
.seat-win-source { overflow: hidden; text-overflow: ellipsis; }
.seat-state[data-suit='1'], .negative-score { color: #a04437; }
.seat-state[data-suit='2'], .positive-score { color: #28704d; }
.seat-state[data-suit='3'] { color: #3c5e83; }

.seat-turn {
  position: absolute;
  right: -3px;
  top: -3px;
  width: 8px;
  height: 8px;
  border: 1px solid #856237;
  border-radius: 50%;
  background: #f8d087;
  box-shadow: 0 0 6px #fcdb93;
}

.has-seat-action { z-index: 3; }
.seat-action-layer, .seat-action { position: absolute; inset: 0; pointer-events: none; }
.seat-action-layer { z-index: 2; }
.seat-action { --callout-bg: #e4f7d4; --callout-ink: #204e3a; --callout-edge: #add582; }
.seat-action[data-action='kong'] { --callout-bg: #d9f1fa; --callout-ink: #254167; --callout-edge: #8dc6de; }
.seat-action[data-action='win'] { --callout-bg: #fff0bb; --callout-ink: #852f23; --callout-edge: #f8c457; }
.seat-action::before {
  position: absolute;
  inset: -2px;
  border: 2px solid var(--callout-edge);
  border-radius: 10px;
  box-shadow: 0 0 13px var(--callout-edge);
  animation: seat-action-ring 640ms ease-out both;
  content: '';
}
.seat-action-text {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 5px);
  translate: -50% 0;
  padding: 3px 7px 3px 10px;
  border: 2px solid var(--callout-edge);
  border-radius: 8px;
  background: var(--callout-bg);
  color: var(--callout-ink);
  box-shadow: 0 3px 7px #172d26b3;
  font-size: clamp(17px, 3.3vw, 28px);
  font-weight: 950;
  line-height: 1.1;
  white-space: nowrap;
  animation: seat-action-pop 1.65s ease-out both;
}
.seat-panel.is-won { --seat-action-offset: calc(21px + var(--table-font-increase, 0px)); }
.seat-panel.is-won:not(.is-finished) { --seat-action-offset: 30px; }
.seat-north .seat-action-text { top: calc(100% + 4px + var(--seat-action-offset, 0px)); bottom: auto; }
.seat-west .seat-action-text { top: 50%; left: calc(100% + 4px); bottom: auto; translate: 0 -50%; }
.seat-east .seat-action-text { top: 50%; right: calc(100% + 4px); bottom: auto; left: auto; translate: 0 -50%; }
.seat-action-announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

@media (max-width: 570px) and (orientation: portrait) {
  :is(.seat-west, .seat-east) .seat-action-text { top: calc(100% + 4px + var(--seat-action-offset, 0px)); right: auto; left: 50%; translate: -50% 0; }
}

@keyframes seat-action-ring {
  from { opacity: 1; transform: scale(1); }
  to { opacity: 0; transform: scale(1.2); }
}

@keyframes seat-action-pop {
  0% { opacity: 0; transform: scale(.65); }
  13% { opacity: 1; transform: scale(1.12); }
  23%, 79% { opacity: 1; transform: scale(1); }
  100% { opacity: 0; transform: scale(.96); }
}

@media (prefers-reduced-motion: reduce) {
  .seat-action::before { content: none; }
  .seat-action-text { animation: none; }
}

.seat-empty {
  justify-content: center;
  border: 1px dashed #dddfc691;
  background: #173f2f38;
  color: #e2e5cc;
  box-shadow: none;
  font-size: calc(12px + var(--table-font-increase, 0px));
  font-weight: 700;
}

.seat-empty-mark {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: 1px solid #aac1a48c;
  border-radius: 5px;
  color: #d9e5d1;
  font-size: calc(12px + var(--table-font-increase, 0px));
}

.seat-hand-display {
  display: grid;
  justify-items: center;
  gap: 3px;
  width: 100%;
  min-width: 0;
}

.seat-hand-count {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: #e3e9cf;
  font-size: calc(10px + var(--table-font-increase, 0px));
  white-space: nowrap;
}

.seat-hand-count strong { color: #fff2cb; font: 800 calc(12px + var(--table-font-increase, 0px))/1 var(--mono, monospace); }
.seat-tile-stack { --tile-width: 9px; display: flex; align-items: center; }
.seat-tile-stack .mahjong-tile + .mahjong-tile { margin-inline-start: -3px; }
.seat-tile-stack .mahjong-tile { border-radius: 2px; }
.seat-open-hand, .seat-melds, .seat-waits { display: flex; flex-wrap: wrap; justify-content: center; max-width: 100%; }
.seat-open-hand { --tile-width: var(--table-reveal-size, clamp(21px, 3vw, 37px)); gap: var(--table-reveal-gap, 3px); }
.seat-reveal-win { outline: 1px solid #f3ca78; }
.seat-melds { --meld-tile-size: clamp(20px, 2.5vw, 32px); gap: 4px; align-items: flex-end; }
.seat-melds:focus-visible { outline-color: #f8dfa6; outline-offset: 1px; }
.seat-west:not(.is-finished) .seat-melds, .seat-east:not(.is-finished) .seat-melds { --meld-tile-size: clamp(13px, 1.65vw, 23px); }
.seat-win-tile { --tile-width: clamp(18px, 2.4vw, 26px); display: grid; flex: none; place-items: center; padding: 1px; border: 1px solid #eccb82; border-radius: 4px; background: #4f4a31; }
@media (max-height: 680px) {
  .is-won:not(.is-finished) .seat-hand-display { display: none; }
}
@media (orientation: landscape) and (max-height: 340px) {
  .seat-panel.is-won:not(.is-finished) { --seat-action-offset: 23px; }
}
.seat-result { display: grid; justify-items: center; gap: 3px; max-width: 100%; color: #f9e8c5; text-align: center; }
.seat-result:empty { display: none; }
.seat-result-fan { color: #ffe0a1; font-size: calc(12px + var(--table-font-increase, 0px)); font-weight: 800; }
.seat-result-unwon { color: #d1dec8; font-size: calc(11px + var(--table-font-increase, 0px)); font-weight: 700; }
.seat-result-names { display: flex; justify-content: center; flex-wrap: wrap; gap: 3px; font-size: calc(11px + var(--table-font-increase, 0px)); line-height: 1.35; }
.seat-result-names > span { padding: 1px 4px; border-radius: 4px; background: #1c4436; }
.seat-waits { --tile-width: 20px; gap: 2px; }

@media (max-width: 780px) {
  :is(.seat-west, .seat-east):not(.is-finished) .seat-plate { flex-direction: column; min-width: 0; width: 100%; gap: 3px; padding: 5px 3px; text-align: center; }
  :is(.seat-west, .seat-east):not(.is-finished) .seat-details { width: 100%; gap: 3px; }
  :is(.seat-west, .seat-east):not(.is-finished) :is(.seat-name-line, .seat-data-line) { justify-content: center; }
  :is(.seat-west, .seat-east):not(.is-finished) .seat-name { font-size: calc(11px + var(--table-font-increase, 0px)); }
  :is(.seat-west, .seat-east):not(.is-finished) .seat-tag { display: none; }
  :is(.seat-west, .seat-east) .seat-tile-stack { --tile-width: clamp(5px, 1.55vw, 6px); }
  :is(.seat-west, .seat-east) .seat-tile-stack .mahjong-tile + .mahjong-tile { margin-inline-start: -2px; }
  :is(.seat-west, .seat-east):not(.is-finished) .seat-melds { --meld-tile-size: clamp(10px, 3.1vw, 14px); }
}

@media (orientation: landscape) and (max-height: 520px) {
  .seat-panel { gap: 3px; }
  .seat-trophy { width: 20px; inset-block-start: -5px; inset-inline-start: -5px; }
  .seat-plate { min-width: 0; min-height: 34px; gap: 5px; padding: 2px 5px; border-radius: 6px; }
  .seat-details { gap: 2px; }
  .seat-name { font-size: calc(11px + var(--table-font-increase, 0px)); }
  .seat-empty-mark { width: 19px; height: 19px; }
  .seat-hand-count { line-height: 1.15; }
  .seat-tile-stack { display: none; }
  :is(.seat-west, .seat-east):not(.is-finished) .seat-plate { width: 100%; padding: 2px 3px; }
  :is(.seat-west, .seat-east):not(.is-finished) .seat-melds { --meld-tile-size: clamp(13px, 2.3vw, 20px); }
  :is(.seat-north, .seat-south):not(.is-finished) .seat-melds { --meld-tile-size: clamp(18px, 2.6vw, 26px); }
  .seat-panel.is-finished { flex-flow: row wrap; gap: 3px 5px; }
  .is-finished .seat-hand-display { order: 1; }
  .is-finished .seat-hand-count { position: absolute; clip-path: inset(50%); }
  .is-finished .seat-melds { --meld-tile-size: var(--table-reveal-size); order: 2; }
  .is-finished .seat-result {
    display: flex;
    flex: 0 0 100%;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 3px 6px;
    order: 3;
  }
}

@media (orientation: landscape) and (max-height: 520px) and (min-width: 650px) {
  :is(.seat-west, .seat-east):not(.is-finished) .seat-plate {
    flex-direction: row;
    text-align: start;
    padding: 2px 5px;
  }
  :is(.seat-west, .seat-east):not(.is-finished) .seat-details { width: auto; }
  :is(.seat-west, .seat-east):not(.is-finished) :is(.seat-name-line, .seat-data-line) { justify-content: flex-start; }
}

@media (orientation: landscape) and (max-height: 680px) {
  .seat-panel:not(.is-finished) .seat-melds {
    width: 100%;
    flex-wrap: nowrap;
    justify-content: safe center;
    overflow-x: auto;
    padding: 0 1px 2px;
    overscroll-behavior-inline: contain;
    scrollbar-width: thin;
    scrollbar-color: #a6b491 transparent;
  }
  .seat-south.is-self:not(.is-finished) .seat-melds { --meld-tile-size: clamp(15px, 2.1vw, 23px); }
}

@media (orientation: landscape) and (max-height: 280px) {
  .seat-panel { gap: 2px; }
  .seat-plate { min-height: 26px; }
  .seat-north:not(.is-finished) .seat-plate { gap: 3px; padding-inline: 3px; }
  .seat-north:not(.is-finished) .seat-data-line { flex-wrap: nowrap; gap: 2px; }
  .seat-north:not(.is-finished) .seat-data-line > :first-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .seat-win-tile { padding: 0; border: 0; }
}
</style>
