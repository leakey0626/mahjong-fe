<script setup>
import { computed, onMounted, onUnmounted, ref, watchEffect } from 'vue'

const touch = window.matchMedia('(pointer: coarse)')
const portrait = window.matchMedia('(orientation: portrait)')
const installed = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)')
const orientation = screen.orientation
const isIPhone = /iPhone|iPod/.test(navigator.userAgent)
const isIPhoneSafari = isIPhone && /Safari\//.test(navigator.userAgent)
  && !/(CriOS|FxiOS|EdgiOS|OPiOS|MicroMessenger|FBAN|FBAV|Instagram)/.test(navigator.userAgent)
const root = document.documentElement
const requestFullscreen = document.fullscreenEnabled && root.requestFullscreen
  ? () => root.requestFullscreen({ navigationUI: 'hide' })
  : document.webkitFullscreenEnabled && root.webkitRequestFullscreen
    ? () => root.webkitRequestFullscreen()
    : null

const guide = ref(null)
const isTouch = ref(touch.matches)
const isPortrait = ref(portrait.matches)
const isInstalled = ref(installed.matches || navigator.standalone === true)
const isFullscreen = ref(false)
const isEntering = ref(false)
const dismissed = ref(false)
const showHelp = ref(false)
const scrollHint = ref(false)
let triedOnRotation = false
let triedOnTap = false
let hintTimer = 0

const showRotate = computed(() => isTouch.value && isPortrait.value && !dismissed.value)
const buttonLabel = computed(() => {
  if (isFullscreen.value) return '退出全屏'
  return requestFullscreen ? '进入全屏' : '隐藏地址栏'
})

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement
}

function syncFullscreen() {
  const active = Boolean(fullscreenElement())
  if (active && !isFullscreen.value && isTouch.value) {
    triedOnRotation = true
    triedOnTap = true
    orientation?.lock?.('landscape')?.catch(() => {})
  }
  isFullscreen.value = active
}

function syncViewport() {
  if (isPortrait.value && !portrait.matches) showHelp.value = false
  isTouch.value = touch.matches
  isPortrait.value = portrait.matches
  isInstalled.value = installed.matches || navigator.standalone === true
  if (isPortrait.value) {
    hideScrollHint()
    window.scrollTo(0, 0)
  }
}

async function enterFullscreen(showFailure = false) {
  if (!requestFullscreen || fullscreenElement() || isEntering.value) return
  isEntering.value = true
  showHelp.value = false
  try {
    await requestFullscreen()
    syncFullscreen()
  } catch {
    showHelp.value = showFailure
  } finally {
    isEntering.value = false
  }
}

function enterOnRotation(event) {
  if (triedOnRotation || triedOnTap || !event.isTrusted || !touch.matches || isInstalled.value) return
  if (!orientation.type.startsWith('landscape')) return
  triedOnRotation = true
  // Some browsers grant fullscreen during a physical rotation. Keep the first tap as a fallback.
  enterFullscreen()
}

function enterOnFirstTap(event) {
  const target = event.target
  if (triedOnTap || isEntering.value || !event.isTrusted || !touch.matches || portrait.matches || isInstalled.value) return
  if (event.defaultPrevented || navigator.userActivation?.isActive === false) return
  if (target instanceof Element && target.closest('button, a, input, textarea, select, label, [contenteditable], dialog')) return
  triedOnTap = true
  enterFullscreen()
}

async function toggleFullscreen() {
  if (fullscreenElement()) {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.webkitExitFullscreen()
    } catch {
      syncFullscreen()
    }
  } else if (requestFullscreen) {
    enterFullscreen(true)
  } else {
    showHelp.value = true
  }
}

function dismissGuide() {
  if (showRotate.value) dismissed.value = true
  showHelp.value = false
}

function hideScrollHint() {
  clearTimeout(hintTimer)
  scrollHint.value = false
}

function armScrollHint() {
  if (scrollHint.value || !isTouch.value || isPortrait.value || isInstalled.value || isFullscreen.value) return
  scrollHint.value = true
  hintTimer = setTimeout(hideScrollHint, 8000)
}

// Safari gives no API to hide its chrome; it only collapses the bar on a real document scroll,
// so give the fixed layout a scrollable tail and keep the UI sticky over it.
watchEffect(() => {
  const swipable = isIPhoneSafari && isTouch.value && !isPortrait.value && !isInstalled.value && !isFullscreen.value
  root.classList.toggle('immersive-scroll', swipable)
  if (swipable) armScrollHint()
  else hideScrollHint()
})

watchEffect(() => {
  if (!guide.value) return
  const open = !isEntering.value && (showRotate.value || showHelp.value)
  if (open && !guide.value.open) guide.value.showModal()
  if (!open && guide.value.open) guide.value.close()
}, { flush: 'post' })

const viewportQueries = [touch, portrait, installed]
const fullscreenEvents = ['fullscreenchange', 'webkitfullscreenchange']

onMounted(() => {
  syncViewport()
  syncFullscreen()
  for (const query of viewportQueries) query.addEventListener('change', syncViewport)
  for (const event of fullscreenEvents) document.addEventListener(event, syncFullscreen)
  window.addEventListener('scroll', hideScrollHint, { passive: true })
  if (requestFullscreen) {
    orientation?.addEventListener('change', enterOnRotation)
    window.addEventListener('click', enterOnFirstTap)
  }
})

onUnmounted(() => {
  for (const query of viewportQueries) query.removeEventListener('change', syncViewport)
  for (const event of fullscreenEvents) document.removeEventListener(event, syncFullscreen)
  window.removeEventListener('scroll', hideScrollHint)
  orientation?.removeEventListener('change', enterOnRotation)
  window.removeEventListener('click', enterOnFirstTap)
  clearTimeout(hintTimer)
  root.classList.remove('immersive-scroll')
  window.scrollTo(0, 0)
})
</script>

<template>
  <button
    v-if="isTouch && (isFullscreen || (!isInstalled && (requestFullscreen || isIPhone)))"
    type="button" class="button quiet fullscreen-button" data-fullscreen-control
    :aria-label="buttonLabel" :title="buttonLabel" @click="toggleFullscreen"
  >
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path v-if="isFullscreen" d="M8 4v4H4m12-4v4h4M8 20v-4H4m12 4v-4h4" />
      <path v-else d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />
    </svg>
  </button>

  <dialog ref="guide" class="landscape-guide" aria-labelledby="landscape-title" aria-describedby="landscape-description" @cancel.prevent="dismissGuide">
    <div class="guide-content">
      <svg v-if="showRotate" class="rotate-icon" viewBox="0 0 64 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="8" y="4" width="18" height="31" rx="4" opacity=".5" />
        <path d="M35 6a14 14 0 0 1 16 10m-5-2 5 3 3-5" />
        <rect x="30" y="22" width="29" height="18" rx="4" />
        <path d="M41 36h7" />
      </svg>
      <h2 id="landscape-title">{{ showRotate ? '请横屏打牌' : isIPhone ? '隐藏地址栏' : '全屏提示' }}</h2>
      <p id="landscape-description" v-if="showRotate">转动手机横屏，牌更大，点选也更方便。</p>
      <p :id="showRotate ? undefined : 'landscape-description'" v-if="!isInstalled && isIPhone && (!requestFullscreen || showHelp)" class="guide-detail">
        iOS Safari 不支持网页自动全屏：横屏后上滑页面可收起地址栏，或在地址栏旁的「aA」菜单选择「隐藏工具栏」。
      </p>
      <p :id="showRotate ? undefined : 'landscape-description'" v-else-if="showHelp" class="guide-detail" role="status">
        当前浏览器限制了网页全屏，可以继续横屏打牌。
      </p>
      <p v-else-if="showRotate && !isInstalled && !isFullscreen && requestFullscreen" class="guide-detail">横屏后轻点页面，即可尝试全屏。</p>
      <div class="guide-actions">
        <button v-if="showRotate && !isInstalled && !isFullscreen && !showHelp && requestFullscreen" type="button" class="button primary" @click="enterFullscreen(true)">进入全屏</button>
        <button type="button" class="button quiet" @click="dismissGuide">{{ showRotate ? '继续竖屏' : '知道了' }}</button>
      </div>
    </div>
  </dialog>

  <Transition name="chrome-hint">
    <p v-if="scrollHint" class="chrome-hint" aria-hidden="true">上滑页面，收起 Safari 地址栏</p>
  </Transition>
</template>

<style scoped>
.fullscreen-button { flex: none; min-width: 36px; padding-inline: 7px; }

.chrome-hint {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) + 56px);
  left: 50%;
  z-index: 30;
  margin: 0;
  padding: 5px 12px;
  border: 1px solid #d9c5974d;
  border-radius: 999px;
  background: #17392fdd;
  box-shadow: 0 4px 12px #102e2173;
  color: #f6e8c7;
  font-size: 12px;
  font-weight: 750;
  line-height: 1.3;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}

.chrome-hint-enter-active, .chrome-hint-leave-active { transition: opacity .25s, transform .25s; }
.chrome-hint-enter-from, .chrome-hint-leave-to { opacity: 0; transform: translateX(-50%) translateY(-5px); }

.landscape-guide {
  width: min(350px, calc(100% - 32px - env(safe-area-inset-left) - env(safe-area-inset-right)));
  max-height: calc(100% - 32px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  padding: 22px 18px;
  overflow: auto;
  border: 1px solid #c2a574;
  border-radius: 17px;
  background: var(--panel);
  color: var(--text);
  box-shadow: 0 12px 48px #242b2370, inset 0 1px #fffdf3;
  text-align: center;
}

.landscape-guide::backdrop { background: #182821a8; }
.guide-content { display: grid; justify-items: center; gap: 8px; }
.rotate-icon { width: 64px; height: 48px; color: var(--green); }
.guide-content h2 { font: 820 25px/1.15 var(--serif); }
.guide-content p { font-size: 14px; line-height: 1.5; }
.guide-content .guide-detail { color: var(--muted); font-size: 13px; }
.guide-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 6px; }
.guide-actions .button { min-height: 42px; }
</style>
