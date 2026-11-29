<script setup>
import { computed, nextTick, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import MahjongTile from './MahjongTile.vue'
import {
  HAND_COLUMNS, HAND_ROWS, emptyHandLayout, insertHandTile, reconcileHandLayout, sortHandLayout, tileFace,
} from '../domain/hand-layout.js'

const props = defineProps({
  tiles: { type: Array, default: () => [] },
  drawnTile: { type: Object, default: null },
  handKey: { type: [String, Number], default: '' },
  canDiscard: Boolean,
  exchangeActive: Boolean,
  exchangeEnabled: Boolean,
  discardable: { type: Function, default: null },
  disabled: Boolean,
})

const emit = defineEmits(['select', 'discard', 'exchange-select'])
const viewport = ref(null)
const grid = ref(null)
const gridId = useId()
const expanded = ref(false)
const cells = shallowRef(emptyHandLayout())
const selectedId = ref(null)
const exchangeIds = shallowRef([])
const drawnId = ref(null)
const activeCell = ref(HAND_COLUMNS * (HAND_ROWS - 1))
const announcement = ref('')
const drag = shallowRef(null)
const suits = ['', '万', '条', '筒']
let nextId = 0
let suppressClickUntil = 0
let lastPointerType = ''
let scrollFrame = 0

const rows = computed(() => Array.from({ length: HAND_ROWS }, (_, row) => (
  cells.value.slice(row * HAND_COLUMNS, (row + 1) * HAND_COLUMNS)
)))
const occupiedRows = computed(() => Math.max(1, rows.value.filter((row) => row.some(Boolean)).length))
const dragSource = computed(() => drag.value?.moving ? drag.value.source : -1)
const dragTarget = computed(() => drag.value?.moving ? drag.value.target : -1)
const movingEntry = computed(() => cells.value[dragSource.value])
const insertionPreview = computed(() => insertHandTile(cells.value, dragSource.value, dragTarget.value))
const previewShifts = computed(() => {
  if (insertionPreview.value === cells.value) return null

  // Move the visible faces while keeping the hit targets and row heights stable until drop.
  const shifts = new Map()
  for (const [index, entry] of insertionPreview.value.entries()) {
    if (!entry || entry === movingEntry.value || entry === cells.value[index]) continue
    shifts.set(entry.id, index - cells.value.indexOf(entry))
  }
  return shifts
})
const exchangeSuit = computed(() => cells.value.find((entry) => entry?.id === exchangeIds.value[0])?.tile.suit)

watch(
  [
    () => props.handKey,
    () => (props.tiles ?? []).map(tileFace).join(','),
    () => tileFace(props.drawnTile),
  ],
  ([handKey], previous) => {
    const reset = handKey !== previous?.[0]
    const next = reconcileHandLayout(
      reset ? emptyHandLayout() : cells.value,
      props.tiles ?? [],
      props.drawnTile,
      reset ? null : drawnId.value,
      reset ? [] : [selectedId.value, ...exchangeIds.value],
      () => nextId += 1,
    )

    const dragged = cells.value[drag.value?.source]
    if (drag.value && !next.cells.some((entry) => entry?.id === dragged?.id)) {
      drag.value = null
    }

    cells.value = next.cells
    drawnId.value = next.drawnId
    if (reset || !cells.value.some((entry) => entry?.id === selectedId.value)) {
      selectEntry(null)
    }
    if (reset) {
      selectExchange([])
      drag.value = null
      activeCell.value = HAND_COLUMNS * (HAND_ROWS - 1)
      announcement.value = ''
    }
  },
  { immediate: true },
)

watch(() => props.exchangeActive, (active) => {
  selectEntry(null)
  if (!active) selectExchange([])
}, { flush: 'post' })

function tileLabel(tile) {
  return `${tile.rank}${suits[tile.suit] ?? ''}`
}

function cellLabel(entry, row, column) {
  const position = `第 ${row + 1} 行第 ${column + 1} 列`
  if (!entry) return `${position}，空位`
  const drawn = entry.id === drawnId.value ? '，刚摸入' : ''
  const restricted = restrictedDiscard(entry) ? '，须先打缺门' : restrictedExchange(entry) ? '，须选同花色' : ''
  return `${tileLabel(entry.tile)}${drawn}${restricted}，${position}`
}

function restrictedDiscard(entry) {
  return entry && props.canDiscard && props.discardable && !props.discardable(entry.tile)
}

function restrictedExchange(entry) {
  return entry && props.exchangeEnabled && exchangeSuit.value && exchangeSuit.value !== entry.tile.suit
}

function isSelected(entry) {
  return entry && (props.exchangeActive ? exchangeIds.value.includes(entry.id) : entry.id === selectedId.value)
}

function selectExchange(ids) {
  exchangeIds.value = ids
  emit('exchange-select', ids.map((id) => cells.value.find((entry) => entry?.id === id)?.tile).filter(Boolean))
}

function toggleExchange(entry) {
  if (exchangeIds.value.includes(entry.id)) {
    selectExchange(exchangeIds.value.filter((id) => id !== entry.id))
  } else if (restrictedExchange(entry)) {
    announcement.value = '请选择三张同花色的牌'
  } else if (exchangeIds.value.length === 3) {
    announcement.value = '已选满三张，可以取消一张后重新选择'
  } else {
    selectExchange([...exchangeIds.value, entry.id])
  }
}

async function toggleZoom() {
  expanded.value = !expanded.value
  await nextTick()
  if (!expanded.value) return

  const selectedCell = cells.value.findIndex((entry) => entry?.id === selectedId.value)
  viewport.value?.scrollIntoView({ block: 'nearest' })
  showCell(grid.value?.querySelector(`[data-hand-cell="${selectedCell < 0 ? activeCell.value : selectedCell}"]`))
}

function scrollToSide(side) {
  if (viewport.value) viewport.value.scrollLeft = side === 'left' ? 0 : viewport.value.scrollWidth
}

function showCell(cell) {
  const scroller = viewport.value
  if (!expanded.value || !cell || !scroller) return
  const bounds = cell.getBoundingClientRect()
  const windowBounds = scroller.getBoundingClientRect()
  if (bounds.left < windowBounds.left) scroller.scrollLeft -= windowBounds.left - bounds.left
  if (bounds.right > windowBounds.right) scroller.scrollLeft += bounds.right - windowBounds.right
  if (bounds.top < windowBounds.top) scroller.scrollTop -= windowBounds.top - bounds.top
  if (bounds.bottom > windowBounds.bottom) scroller.scrollTop += bounds.bottom - windowBounds.bottom
}

function selectEntry(entry) {
  const id = entry?.id ?? null
  if (id === selectedId.value) return
  selectedId.value = id
  emit('select', entry?.tile ?? null)
}

function focusCell(index) {
  activeCell.value = index
  nextTick(() => {
    const cell = grid.value?.querySelector(`[data-hand-cell="${index}"]`)
    cell?.focus({ preventScroll: true })
    showCell(cell)
  })
}

function moveEntry(source, destination) {
  const entry = cells.value[source]
  if (drag.value?.moving || !entry || source === destination || destination < 0) return

  const nextCells = cells.value.slice()
  nextCells[source] = nextCells[destination]
  nextCells[destination] = entry
  placeEntry(nextCells, destination)
}

function placeEntry(nextCells, destination) {
  if (props.disabled || nextCells === cells.value) return

  const entry = nextCells[destination]
  cells.value = nextCells
  selectEntry(null)
  focusCell(destination)

  const row = Math.floor(destination / HAND_COLUMNS) + 1
  const column = destination % HAND_COLUMNS + 1
  announcement.value = `${tileLabel(entry.tile)}已移到第 ${row} 行第 ${column} 列`
}

function sortTiles() {
  if (props.disabled || drag.value?.moving) return

  cells.value = sortHandLayout(cells.value)
  const selectedCell = cells.value.findIndex((entry) => entry?.id === selectedId.value)
  activeCell.value = selectedCell < 0 ? HAND_COLUMNS * (HAND_ROWS - 1) : selectedCell
  selectEntry(null)
  scrollToSide('left')
  announcement.value = '手牌已按花色和点数整理'
}

function clickCell(index) {
  if (props.disabled || performance.now() < suppressClickUntil) return

  const entry = cells.value[index]
  if (props.exchangeActive) {
    if (entry && props.exchangeEnabled) toggleExchange(entry)
    return
  }
  if (entry) {
    selectEntry(entry.id === selectedId.value ? null : entry)
    return
  }

  const source = cells.value.findIndex((item) => item?.id === selectedId.value)
  if (source >= 0) moveEntry(source, index)
}

function discardCell(index) {
  const entry = cells.value[index]
  if (!entry || lastPointerType !== 'mouse' || props.disabled || !props.canDiscard || performance.now() < suppressClickUntil) return
  if (props.discardable && !props.discardable(entry.tile)) return

  selectEntry(entry)
  emit('discard', entry.tile)
}

function onCellKey(event, index) {
  if (props.disabled) return

  if (event.key === 'Escape') {
    if (props.exchangeEnabled) selectExchange([])
    selectEntry(null)
    return
  }

  const row = Math.floor(index / HAND_COLUMNS)
  const column = index % HAND_COLUMNS
  const steps = {
    ArrowLeft: column > 0 ? -1 : 0,
    ArrowRight: column < HAND_COLUMNS - 1 ? 1 : 0,
    ArrowUp: row > 0 ? -HAND_COLUMNS : 0,
    ArrowDown: row < HAND_ROWS - 1 ? HAND_COLUMNS : 0,
    Home: -column,
    End: HAND_COLUMNS - 1 - column,
  }
  if (!Object.hasOwn(steps, event.key)) return
  event.preventDefault()
  if (!steps[event.key]) return

  const destination = index + steps[event.key]
  if (event.shiftKey && cells.value[index]) moveEntry(index, destination)
  else focusCell(destination)
}

function startPointer(event, index) {
  suppressClickUntil = 0
  lastPointerType = event.pointerType
  if (props.disabled || drag.value || !cells.value[index] || event.button !== 0 || !event.isPrimary) return

  const bounds = event.currentTarget.getBoundingClientRect()
  event.currentTarget.setPointerCapture(event.pointerId)
  drag.value = {
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    source: index,
    target: -1,
    startX: event.clientX,
    startY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    width: bounds.width,
    moving: false,
  }
}

function pointerTarget(x, y) {
  const scroller = viewport.value
  const board = grid.value
  const cell = board?.querySelector('.hand-cell')
  if (!scroller || !cell) return -1
  const visible = scroller.getBoundingClientRect()
  const area = board.getBoundingClientRect()
  if (x < Math.max(visible.left, area.left) || x >= Math.min(visible.right, area.right)
    || y < Math.max(visible.top, area.top) || y >= Math.min(visible.bottom, area.bottom)) return -1

  const { width } = cell.getBoundingClientRect()
  const columnStep = (area.width - width) / (HAND_COLUMNS - 1)
  const column = Math.round((x - area.left - width / 2) / columnStep)
  const row = Array.from(board.children).findIndex((rowElement, index) => {
    const nextRow = board.children[index + 1]
    return !nextRow || y < (rowElement.getBoundingClientRect().bottom + nextRow.getBoundingClientRect().top) / 2
  })
  return row * HAND_COLUMNS + column
}

function scrollWithDrag() {
  scrollFrame = 0
  const active = drag.value
  const scroller = viewport.value
  if (!expanded.value || !active?.moving || !scroller) return

  const bounds = scroller.getBoundingClientRect()
  if (active.y >= bounds.top && active.y <= bounds.bottom && active.x >= bounds.left && active.x <= bounds.right) {
    const edge = 28
    const left = Math.max(0, bounds.left + edge - active.x)
    const right = Math.max(0, active.x - bounds.right + edge)
    const top = Math.max(0, bounds.top + edge - active.y)
    const bottom = Math.max(0, active.y - bounds.bottom + edge)
    const beforeX = scroller.scrollLeft
    const beforeY = scroller.scrollTop
    scroller.scrollLeft += (right - left) * .4
    scroller.scrollTop += (bottom - top) * .4
    if (scroller.scrollLeft !== beforeX || scroller.scrollTop !== beforeY) {
      drag.value = { ...active, target: pointerTarget(active.x, active.y) }
    }
  }
  scrollFrame = requestAnimationFrame(scrollWithDrag)
}

function movePointer(event) {
  const active = drag.value
  if (!active || event.pointerId !== active.pointerId) return
  const threshold = active.pointerType === 'mouse' ? 6 : 10
  if (!active.moving && Math.hypot(event.clientX - active.startX, event.clientY - active.startY) < threshold) return

  drag.value = {
    ...active,
    moving: true,
    target: pointerTarget(event.clientX, event.clientY),
    x: event.clientX,
    y: event.clientY,
  }
  if (expanded.value && !scrollFrame) scrollFrame = requestAnimationFrame(scrollWithDrag)
}

function stopPointer(event) {
  const active = drag.value
  if (!active || event.pointerId !== active.pointerId) return

  drag.value = null
  cancelAnimationFrame(scrollFrame)
  scrollFrame = 0
  if (!active.moving) return

  suppressClickUntil = performance.now() + 400
  if (event.type === 'pointerup') {
    const destination = pointerTarget(event.clientX, event.clientY)
    placeEntry(insertHandTile(cells.value, active.source, destination), destination)
  }
}

onUnmounted(() => cancelAnimationFrame(scrollFrame))
</script>

<template>
  <section class="hand-matrix" :class="{ 'hand-expanded': expanded }" :style="{ '--occupied-rows': occupiedRows }" role="region" aria-label="我的手牌">
    <div class="hand-heading">
      <div class="hand-heading-text">
        <strong>我的手牌</strong>
        <span class="hand-instruction">{{ exchangeActive ? '点选三张同花色的牌' : '拖动插入，或点选后移至空位' }}</span>
      </div>
      <div class="hand-tools">
        <button class="hand-tool hand-zoom" type="button" :aria-expanded="expanded" :aria-controls="gridId" :disabled="disabled" @click="toggleZoom">
          {{ expanded ? '恢复全览' : '放大手牌' }}
        </button>
        <button class="hand-tool" type="button" :disabled="disabled || !tiles?.length" @click="sortTiles">
          一键理牌
        </button>
      </div>
    </div>

    <div v-if="expanded" class="hand-scroll-tools">
      <button type="button" class="hand-tool" :aria-controls="gridId" @click="scrollToSide('left')">看左侧</button>
      <span>横滑空处查看其余手牌</span>
      <button type="button" class="hand-tool" :aria-controls="gridId" @click="scrollToSide('right')">看右侧</button>
    </div>

    <div ref="viewport" class="hand-viewport">
      <div
        :id="gridId"
        ref="grid"
        class="hand-grid"
        :class="{ 'has-selection': selectedId !== null && !disabled, 'is-reordering': movingEntry }"
        role="grid"
        :aria-disabled="disabled || undefined"
        aria-label="手牌摆放区，共三行十四列"
        @pointermove="movePointer"
        @pointerup="stopPointer"
        @pointercancel="stopPointer"
        @lostpointercapture="stopPointer"
      >
        <div v-for="(row, rowIndex) in rows" :key="rowIndex" class="hand-row" role="row">
          <div v-for="(entry, columnIndex) in row" :key="columnIndex" class="hand-position" role="gridcell">
            <button
              :data-hand-cell="rowIndex * HAND_COLUMNS + columnIndex"
              :tabindex="activeCell === rowIndex * HAND_COLUMNS + columnIndex ? 0 : -1"
              :aria-label="cellLabel(entry, rowIndex, columnIndex)"
              :aria-pressed="entry ? Boolean(isSelected(entry)) : undefined"
              :class="{
                'has-tile': entry,
                'is-selected': isSelected(entry),
                'is-drawn': entry && entry.id === drawnId,
                'is-restricted': restrictedDiscard(entry) || restrictedExchange(entry),
                'is-source': dragSource === rowIndex * HAND_COLUMNS + columnIndex,
                'is-target': previewShifts && dragTarget === rowIndex * HAND_COLUMNS + columnIndex,
              }"
              class="hand-cell"
              type="button"
              @focus="activeCell = rowIndex * HAND_COLUMNS + columnIndex"
              @click="clickCell(rowIndex * HAND_COLUMNS + columnIndex)"
              @dblclick="discardCell(rowIndex * HAND_COLUMNS + columnIndex)"
              @keydown="onCellKey($event, rowIndex * HAND_COLUMNS + columnIndex)"
              @pointerdown="startPointer($event, rowIndex * HAND_COLUMNS + columnIndex)"
            >
              <span v-if="entry" class="hand-face" :style="{ '--hand-shift': previewShifts?.get(entry.id) }" aria-hidden="true">
                <slot name="tile" :tile="entry.tile" :selected="Boolean(isSelected(entry))" :drawn="entry.id === drawnId">
                  <MahjongTile :tile="entry.tile" size="hand" />
                </slot>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <span class="hand-accessible-status" role="status">{{ announcement }}</span>

    <Teleport to="body">
      <div
        v-if="movingEntry"
        class="hand-drag-preview"
        :class="{ 'hand-drag-touch': drag.pointerType !== 'mouse' }"
        :style="{ left: drag.x + 'px', top: drag.y + 'px', '--tile-width': drag.width + 'px' }"
        aria-hidden="true"
      >
        <slot name="tile" :tile="movingEntry.tile" :selected="false" :drawn="movingEntry.id === drawnId">
          <MahjongTile :tile="movingEntry.tile" size="hand" />
        </slot>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.hand-matrix {
  min-width: 0;
  color: var(--hand-text, #f5e7ca);
  user-select: none;
  -webkit-touch-callout: none;
}

.hand-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  margin-bottom: 7px;
}

.hand-heading-text {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  min-width: 0;
}

.hand-tools, .hand-scroll-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
}

.hand-scroll-tools {
  margin-bottom: 4px;
  color: var(--hand-muted, #d8cbac);
  font-size: calc(12px + var(--table-font-increase, 0px));
  text-align: center;
}

.hand-heading strong {
  font-size: calc(13px + var(--table-font-increase, 0px));
  white-space: nowrap;
}

.hand-instruction {
  color: var(--hand-muted, #d8cbac);
  font-size: calc(11px + var(--table-font-increase, 0px));
  line-height: 1.25;
}

.hand-tool {
  flex: none;
  padding: 4px 8px;
  border: 1px solid rgb(246 218 165 / 45%);
  border-radius: 5px;
  box-shadow: inset 0 1px rgb(255 255 255 / 10%);
  color: inherit;
  background: rgb(23 18 10 / 35%);
  font: inherit;
  font-size: calc(11px + var(--table-font-increase, 0px));
  font-weight: 700;
  line-height: 1.35;
  white-space: nowrap;
  cursor: pointer;
}

.hand-tool:hover:not(:disabled) {
  border-color: #f1d49c;
  background: rgb(243 211 155 / 18%);
}

.hand-tool:disabled {
  opacity: 0.5;
  cursor: default;
}

.hand-matrix:not(.hand-expanded) .hand-zoom { display: none; }

.hand-viewport { container-type: inline-size; }

.hand-expanded {
  --hand-zoom-tile: 44px;
  --hand-row-gap: 4px;
}

.hand-expanded .hand-viewport {
  overflow-x: auto;
  padding-block: 2px 4px;
  overscroll-behavior-inline: contain;
  scroll-margin-block-end: 94px;
  scrollbar-color: #c4b688 #1f473b;
  scrollbar-width: thin;
}

.hand-expanded .hand-grid { width: max-content; }
.hand-expanded .hand-row {
  --hand-cell-gap: 4px;
  --tile-width: var(--hand-zoom-tile);
  grid-template-columns: repeat(14, var(--hand-zoom-tile));
}
.hand-expanded .hand-cell:not(.has-tile) { touch-action: pan-x pan-y; }

.hand-grid {
  display: grid;
  gap: var(--hand-row-gap, clamp(2px, 0.5vw, 6px));
}

.hand-row {
  --hand-cell-gap: var(--hand-column-gap, clamp(1px, 0.4vw, 5px));
  --tile-width: calc((100cqw - 13 * var(--hand-cell-gap)) / 14);
  display: grid;
  grid-template-columns: repeat(14, minmax(0, 1fr));
  gap: var(--hand-cell-gap);
}

.hand-cell {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: .76;
  padding: 0;
  border: 0;
  border-radius: 12%;
  outline: 0;
  background: transparent;
  color: inherit;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}

.hand-cell.has-tile {
  cursor: grab;
  touch-action: none;
}

.hand-cell.is-selected:not(.is-source)::after,
.hand-cell.is-target::after,
.hand-cell:focus-visible::after {
  position: absolute;
  inset: 0;
  border: 1px solid #ffe0a3;
  border-radius: inherit;
  box-shadow: 0 0 7px rgb(244 195 104 / 65%);
  content: '';
  pointer-events: none;
}

@media (hover: hover) {
  .hand-grid.has-selection .hand-cell:not(.has-tile):not(:focus-visible):hover::after {
    position: absolute;
    inset: 1px;
    border: 1px dashed rgb(255 224 163 / 52%);
    border-radius: inherit;
    content: '';
    pointer-events: none;
  }
}

.hand-cell.is-target {
  background: rgb(244 195 104 / 20%);
}

.hand-cell.is-source .hand-face {
  visibility: hidden;
}

.hand-cell.is-restricted:not(.is-source):not(.is-selected) .hand-face {
  opacity: 0.56;
}

.hand-cell.is-drawn .hand-face::before {
  position: absolute;
  z-index: 1;
  top: 4%;
  right: 7%;
  width: clamp(3px, 0.55vw, 6px);
  aspect-ratio: 1;
  border-radius: 50%;
  background: #b66f24;
  box-shadow: 0 0 2px #fff0c3;
  content: '';
  pointer-events: none;
}

.hand-face {
  display: block;
  position: relative;
  width: 100%;
  line-height: 0;
  pointer-events: none;
  transform: translateX(calc(var(--hand-shift, 0) * (100% + var(--hand-cell-gap))));
}

.hand-face :deep(.mahjong-tile) { width: 100%; }

.hand-grid.is-reordering .hand-face { transition: transform 120ms ease-out; }

.hand-drag-preview {
  width: var(--tile-width);
  position: fixed;
  z-index: 1000;
  transform: translate(-50%, -60%) rotate(4deg);
  filter: drop-shadow(0 8px 8px rgb(30 19 4 / 50%));
  pointer-events: none;
}

.hand-drag-touch {
  transform: translate(-50%, calc(-100% - 12px)) rotate(4deg);
}

.hand-accessible-status {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@media (max-width: 440px) {
  .hand-heading {
    gap: 6px;
  }

  .hand-heading-text {
    column-gap: 6px;
  }

  .hand-heading strong {
    font-size: calc(12px + var(--table-font-increase, 0px));
  }

  .hand-instruction {
    font-size: calc(10px + var(--table-font-increase, 0px));
  }
}

@media (max-width: 570px) {
  .hand-matrix:not(.hand-expanded) .hand-zoom { display: inline-block; }
  .hand-tool { min-height: 44px; padding-inline: 7px; }
}

@media (orientation: landscape) {
  .hand-matrix { --empty-hand-row-height: clamp(18px, 4dvh, 28px); }

  .hand-row:not(:has(.has-tile)) .hand-cell {
    min-height: var(--empty-hand-row-height);
    aspect-ratio: auto;
    border-radius: 4px;
  }

  .hand-grid:is(.has-selection, :has(.is-source)) .hand-row:not(:has(.has-tile)) .hand-cell {
    box-shadow: inset 0 0 0 1px rgb(255 224 163 / 28%);
  }
}

@media (orientation: landscape) and (max-height: 520px) {
  .hand-matrix { --hand-column-gap: 2px; --hand-row-gap: 2px; display: contents; }
  .hand-heading { grid-area: hand-heading; margin: 0; gap: 4px 8px; }
  .hand-heading-text { column-gap: 6px; }
  .hand-heading strong { font-size: calc(12px + var(--table-font-increase, 0px)); }
  .hand-instruction { font-size: calc(10px + var(--table-font-increase, 0px)); }
  .hand-tool { min-height: 32px; padding-inline: 6px; }
  .hand-scroll-tools { grid-area: hand-zoom-tools; margin: 3px 0 0; }
  .hand-viewport { grid-area: hand-tiles; margin-top: 2px; }
  .hand-expanded .hand-viewport { scroll-margin-block-end: 56px; }
}

@media (orientation: landscape) and (max-height: 520px) and (pointer: coarse) {
  .hand-matrix:not(.hand-expanded) .hand-zoom { display: inline-block; }
  .hand-expanded :is(.hand-instruction, .hand-scroll-tools > span) { display: none; }
  .hand-expanded .hand-scroll-tools { margin: 0 0 0 4px; }

  .hand-viewport {
    /* Size the occupied rows from the space left inside the table. */
    --empty-rows-height: calc((3 - var(--occupied-rows)) * var(--empty-hand-row-height));
    --fitted-tile-width: max(16px, calc((100cqh - var(--hand-layout-reserve, 102px) - var(--empty-rows-height)) * .76 / var(--occupied-rows)));
    justify-self: center;
    inline-size: min(100%, calc(14 * var(--fitted-tile-width) + 13 * var(--hand-column-gap)));
  }

  .hand-expanded .hand-viewport {
    inline-size: 100%;
    max-block-size: max(66px, calc(100cqh - var(--hand-layout-reserve, 102px)));
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .hand-expanded .hand-row {
    --hand-zoom-tile: max(44px, calc(min(var(--fitted-tile-width), (100cqw - 13 * var(--hand-column-gap)) / 14) * 1.2));
  }
}
</style>
