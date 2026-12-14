<script setup>
import { onUnmounted, ref, watch } from 'vue'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  src: { type: String, required: true },
})

const requestSrc = ref(props.src)
const unavailable = ref(false)
let retried = false
let retryTimer

watch(() => props.src, (src) => {
  clearTimeout(retryTimer)
  retried = false
  unavailable.value = false
  requestSrc.value = src
}, { flush: 'sync' })

function isCurrentImage(event) {
  return event.currentTarget.getAttribute('src') === requestSrc.value
}

function handleLoad(event) {
  if (isCurrentImage(event)) unavailable.value = false
}

function handleError(event) {
  if (!isCurrentImage(event)) return

  unavailable.value = true
  if (retried) {
    requestSrc.value = ''
    return
  }

  retried = true
  retryTimer = setTimeout(() => {
    const url = new URL(props.src, document.baseURI)
    // Copies of the same image can share one retry request during a burst.
    url.searchParams.set('asset-retry', String(Math.floor(Date.now() / 1000)))
    requestSrc.value = url.href
  }, 250)
}

onUnmounted(() => clearTimeout(retryTimer))
</script>

<template>
  <img
    v-if="requestSrc"
    v-show="!unavailable"
    :key="requestSrc"
    v-bind="$attrs"
    :src="requestSrc"
    @load="handleLoad"
    @error="handleError"
  >
  <slot v-if="unavailable" />
</template>
