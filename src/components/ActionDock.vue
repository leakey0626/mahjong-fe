<script setup>
import MahjongTile from './MahjongTile.vue'

defineProps({
  active: Boolean,
  compact: Boolean,
  title: { type: String, required: true },
  description: { type: String, default: '' },
  remaining: { type: Number, default: null },
  clockLabel: { type: String, default: '' },
  claimRemaining: { type: Number, default: null },
  claimTile: { type: Object, default: null },
  claimSource: { type: String, default: '' },
  hintText: { type: String, default: '' },
  hintVisible: Boolean,
  hideHintAction: Boolean,
  notice: { type: String, default: '' },
})

defineEmits(['accept-hint'])
</script>

<template>
  <div class="action-dock-anchor">
    <div class="action-dock">
      <div :class="compact ? 'portrait-dock-status' : 'dock-status'">
        <div v-if="compact" class="portrait-dock-copy" aria-live="polite">
          <MahjongTile v-if="claimTile" class="portrait-claim-tile" :tile="claimTile" size="mini" />
          <h3>{{ title }}</h3>
          <p v-if="hintVisible" class="portrait-hint">{{ hintText }}</p>
          <p v-else-if="description || claimSource" class="portrait-dock-description">{{ description || claimSource }}</p>
        </div>
        <div v-else-if="hintVisible" class="hint-bar">
          <p class="hint-copy" role="status" aria-live="polite" aria-atomic="true">
            <MahjongTile v-if="active && claimTile" class="hint-claim-tile" :tile="claimTile" size="mini" />
            <svg v-else class="hint-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 18h6M10 21h4" />
              <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.2 1.4 1.3 2.2h4.6c.1-.8.6-1.6 1.3-2.2A6 6 0 0 0 12 3Z" />
            </svg>
            <span class="hint-label">打法提示</span>
            <strong>{{ hintText }}</strong>
          </p>
          <button v-if="!hideHintAction" type="button" class="button hint-accept" aria-label="采纳打法建议" @click="$emit('accept-hint')">采纳</button>
        </div>
        <div v-else class="dock-copy" aria-live="polite">
          <div v-if="active && claimTile" class="dock-claim">
            <MahjongTile :tile="claimTile" size="mini" />
            <div class="dock-claim-copy">
              <h3>{{ title }}</h3>
              <p v-if="claimSource" class="dock-claim-source">{{ claimSource }}</p>
              <p v-else-if="description">{{ description }}</p>
            </div>
          </div>
          <template v-else>
            <h3>{{ title }}</h3>
            <p v-if="description">{{ description }}</p>
          </template>
        </div>

        <div v-if="active && (remaining !== null || claimRemaining !== null)" class="dock-clocks">
          <span
            v-if="claimRemaining !== null"
            class="countdown"
            :class="{ 'countdown-alert': claimRemaining <= 5 }"
            :aria-label="`鸣牌剩余 ${claimRemaining} 秒`"
            role="timer"
          ><small>鸣牌 </small>{{ claimRemaining }}<small> 秒</small></span>
          <span
            v-if="remaining !== null"
            class="countdown"
            :class="{ 'countdown-alert': remaining <= 5 }"
            :aria-label="`${claimRemaining !== null ? '出牌' : clockLabel}剩余 ${remaining} 秒`"
            role="timer"
          ><small v-if="clockLabel || claimRemaining !== null">{{ claimRemaining !== null ? '出牌' : clockLabel }} </small>{{ remaining }}<small> 秒</small></span>
        </div>
      </div>

      <div class="dock-actions">
        <slot />
      </div>
      <p v-if="notice" class="notice dock-notice" role="status">{{ notice }}</p>
    </div>
  </div>
</template>

<style scoped>
.action-dock-anchor {
  min-width: 0;
}

.dock-status { display: contents; }

.portrait-dock-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px 8px;
}

.portrait-dock-copy {
  display: flex;
  flex: 1 1 150px;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 6px;
  min-width: 0;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.portrait-dock-copy h3 {
  color: #4c3927;
  font-size: 14px;
  line-height: 1.25;
}

.portrait-hint { color: #235845; font-weight: 700; }
.portrait-dock-description { color: var(--muted); }
.portrait-claim-tile { --tile-width: 15px; flex: none; }
.portrait-dock-status .dock-clocks { margin-inline-start: auto; }

.hint-bar {
  flex: 1 1 260px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px 10px;
  min-width: 0;
  padding: 4px 4px 4px 10px;
  border: 1px solid #d9ba82;
  border-radius: 9px;
  background: #f6efdb;
  box-shadow: inset 0 1px #fffaf0;
  color: #5a4527;
}

.hint-copy {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
  font-size: calc(13px + var(--table-font-increase, 0px));
}

.hint-copy strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hint-icon {
  flex: none;
  width: 16px;
  height: 16px;
  color: #b1762a;
}

.hint-claim-tile {
  --tile-width: 26px;
  flex: none;
}

.hint-label {
  flex: none;
  padding: 1px 6px;
  border-radius: 4px;
  background: #ecdcb9;
  color: #7a5a2c;
  font-size: calc(11px + var(--table-font-increase, 0px));
  font-weight: 750;
  letter-spacing: .04em;
}

.hint-copy strong { font-weight: 800; }

.hint-accept {
  --button-face: var(--green);
  --button-rim: #1e4b38;
  --button-light: #4d7f66;
  flex: none;
  min-height: 30px;
  padding-inline: 12px;
  color: #fdf7e7;
}

.dock-claim {
  --tile-width: var(--dock-claim-size, 30px);
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dock-claim-copy {
  min-width: 0;
}

.dock-claim-source {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dock-clocks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 4px 8px;
}

.dock-clocks .countdown {
  white-space: nowrap;
}

.dock-actions:empty {
  display: none;
}

.dock-notice {
  flex-basis: 100%;
}

@media (max-width: 570px) and (orientation: portrait) {
  .dock-claim { --tile-width: 23px; gap: 5px; }
  .dock-copy { flex-basis: 95px; }
  .dock-actions { justify-content: flex-end; margin-inline-start: auto; }
  .dock-actions :deep(.button) { min-width: 36px; min-height: 40px; padding-inline: 5px; }
  .hint-bar { flex: 1 1 0; padding: 2px 4px 2px 8px; }
  .hint-copy { gap: 4px 6px; font-size: calc(12px + var(--table-font-increase, 0px)); }
  .hint-label { display: none; }
  .hint-accept { min-height: 34px; }
}

@media (orientation: landscape) and (max-height: 340px) {
  .hint-bar { flex: 1 1 140px; padding: 2px 4px 2px 8px; }
  .hint-label { display: none; }
  .hint-accept { min-height: 26px; }
}

</style>
