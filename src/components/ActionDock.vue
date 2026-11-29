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
  notice: { type: String, default: '' },
})
</script>

<template>
  <div class="action-dock-anchor">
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
  min-width: 0;
}

.dock-claim {
  --tile-width: 30px;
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
}

@media (orientation: landscape) and (max-height: 280px) {
  .dock-claim { --tile-width: 22px; }
}
</style>
