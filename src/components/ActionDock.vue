<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MahjongTile from './MahjongTile.vue'

const props = defineProps({
  active: Boolean,
  title: { type: String, required: true },
  description: { type: String, default: '' },
  remaining: { type: Number, default: null },
  claimRemaining: { type: Number, default: null },
  claimTile: { type: Object, default: null },
  claimSource: { type: String, default: '' },
  notice: { type: String, default: '' },
})

const dock = ref(null)
const height = ref(0)
let resizeObserver

function measureDock() {
  height.value = Math.ceil(dock.value.getBoundingClientRect().height)
}

watch([() => props.active, height], ([active, dockHeight]) => {
  if (active) document.documentElement.style.setProperty('--mahjong-dock-reserve', `${dockHeight + 8}px`)
  else document.documentElement.style.removeProperty('--mahjong-dock-reserve')
}, { flush: 'post' })

onMounted(() => {
  measureDock()
  resizeObserver = new ResizeObserver(measureDock)
  resizeObserver.observe(dock.value)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  document.documentElement.style.removeProperty('--mahjong-dock-reserve')
})
</script>

<template>
  <div class="action-dock-anchor" :class="{ 'action-dock-timed': active }" :style="{ '--dock-height': `${height}px` }">
    <div ref="dock" class="action-dock">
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
  --tile-width: 26px;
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

@media (max-width: 570px) {
  :global(html:has(.action-dock-timed)) {
    scroll-padding-block-end: var(--mahjong-dock-reserve, 0px);
  }

  .action-dock-timed {
    min-height: var(--dock-height, 0px);
  }

  .action-dock-timed > .action-dock {
    position: fixed;
    z-index: 10;
    inset: auto 0 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 6px 10px;
    padding: 8px max(10px, env(safe-area-inset-right))
      calc(9px + env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
    border-width: 1px 0 0;
    border-radius: 12px 12px 0 0;
    box-shadow: 0 -4px 16px #59401c24, inset 0 1px #fffaf0;
  }

  .action-dock-timed .dock-actions {
    grid-column: 1 / -1;
    justify-content: flex-end;
    gap: 5px;
  }

  .action-dock-timed .dock-actions :deep(.button) {
    min-width: 44px;
    min-height: 44px;
  }

  .action-dock-timed .dock-notice {
    grid-column: 1 / -1;
  }
}
</style>
