<script setup>
defineProps({
  rank: { type: Number, required: true },
  label: { type: String, required: true },
})
</script>

<template>
  <span class="rank-trophy" :data-rank="rank" role="img" :aria-label="label">
    <svg viewBox="0 0 24 24" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">
      <path d="M7 5H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4M12 14v5m-4 1h8" fill="none" />
      <path d="M7 3h10v6a5 5 0 0 1-10 0z" />
    </svg>
  </span>
</template>

<style scoped>
.rank-trophy {
  display: grid;
  place-items: center;
  width: var(--rank-trophy-size, 24px);
  aspect-ratio: 1;
  border: 1px solid var(--trophy-outline);
  border-radius: 50%;
  background: var(--trophy-background);
  box-shadow: 0 1px 3px #3f2e1e79;
}
.rank-trophy svg { width: 75%; fill: var(--trophy-fill); stroke: var(--trophy-outline); stroke-width: 1.7; }
.rank-trophy[data-rank='1'] { --trophy-background: #fff1bb; --trophy-fill: #e9ac38; --trophy-outline: #865618; }
.rank-trophy[data-rank='2'] { --trophy-background: #edf2f5; --trophy-fill: #b3c2ce; --trophy-outline: #546774; }
.rank-trophy[data-rank='3'] { --trophy-background: #f9e0c9; --trophy-fill: #d99567; --trophy-outline: #875038; }
</style>
