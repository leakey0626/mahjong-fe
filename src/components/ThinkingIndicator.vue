<template>
  <div class="thinking-indicator" role="status">
    <span class="thinking-hourglass" aria-hidden="true"></span>
    <span>有人在思考</span>
  </div>
</template>

<style scoped>
.thinking-indicator {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  padding: 3px 6px;
  color: #f6e7c5;
  border: 1px solid #dac78c60;
  border-radius: 6px;
  background: #183e30c4;
  font-size: calc(11px + var(--table-font-increase, 0px));
  font-weight: 700;
  line-height: 1.3;
  white-space: nowrap;
  pointer-events: none;
}

.thinking-hourglass {
  position: relative;
  flex: none;
  width: 11px;
  height: 13px;
  border-block: 1px solid #f8dd9b;
  animation: hourglass-invert 2.7s ease-in-out infinite;
}

.thinking-hourglass::before {
  content: '';
  position: absolute;
  inset: 0 1px;
  background: #f8dd9b;
  clip-path: polygon(0 0, 100% 0, 60% 50%, 100% 100%, 0 100%, 40% 50%);
}

.thinking-hourglass::after {
  content: '';
  position: absolute;
  inset: 1px 2px 3px;
  background: #234838;
  clip-path: polygon(0 0, 100% 0, 55% 57%, 45% 57%);
}

@keyframes hourglass-invert {
  0%, 62% { transform: rotate(0); }
  82%, 100% { transform: rotate(180deg); }
}

@media (prefers-reduced-motion: reduce) {
  .thinking-hourglass { animation: none; }
}
</style>
