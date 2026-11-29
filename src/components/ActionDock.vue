<script setup>
import MahjongTile from './MahjongTile.vue'

defineProps({
  active: Boolean,
  title: { type: String, required: true },
  description: { type: String, default: '' },
  remaining: { type: Number, default: null },
  claimRemaining: { type: Number, default: null },
  claimTile: { type: Object, default: null },
  claimSource: { type: String, default: '' },
  hintText: { type: String, default: '' },
  hintVisible: Boolean,
  notice: { type: String, default: '' },
})

defineEmits(['accept-hint'])
</script>

<template>
  <div class="action-dock-anchor">
    <div v-if="hintVisible" class="hint-bar">
      <p class="hint-copy" role="status" aria-live="polite" aria-atomic="true">
        <svg class="hint-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9 18h6M10 21h4" />
          <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.2 1.4 1.3 2.2h4.6c.1-.8.6-1.6 1.3-2.2A6 6 0 0 0 12 3Z" />
        </svg>
        <span class="hint-label">打法提示</span>
        <strong>{{ hintText }}</strong>
      </p>
      <button type="button" class="button hint-accept" aria-label="采纳打法建议" @click="$emit('accept-hint')">采纳</button>
    </div>
    <div class="action-dock">
      <div class="dock-copy" aria-live="polite">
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
          :aria-label="claimRemaining !== null ? `出牌剩余 ${remaining} 秒` : `剩余 ${remaining} 秒`"
          role="timer"
        ><small v-if="claimRemaining !== null">出牌 </small>{{ remaining }}<small> 秒</small></span>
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
  display: grid;
  gap: 6px;
  min-width: 0;
}

.hint-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  padding: 6px 8px 6px 12px;
  border: 1px solid #d9ba82;
  border-radius: 9px;
  background: #f4ecd6;
  box-shadow: inset 0 1px #fffaf0, 0 2px 6px #70512b14;
  color: #5a4527;
}

.hint-copy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
  font-size: calc(13px + var(--table-font-increase, 0px));
}

.hint-icon {
  flex: none;
  width: 16px;
  height: 16px;
  color: #b1762a;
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
  .hint-bar { padding: 5px 6px 5px 9px; }
  .hint-copy { font-size: calc(12px + var(--table-font-increase, 0px)); }
  .hint-accept { min-height: 34px; }
}

@media (orientation: landscape) and (max-height: 340px) {
  .action-dock-anchor { gap: 3px; }
  .hint-bar { padding: 2px 5px 2px 8px; }
  .hint-label { display: none; }
  .hint-accept { min-height: 26px; }
}

</style>
