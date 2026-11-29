<script setup>
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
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
const cells = shallowRef(emptyHandLayout())
const selectedId = ref(null)
const exchangeIds = shallowRef([])
const drawnId = ref(null)
const activeCell = ref(HAND_COLUMNS * (HAND_ROWS - 1))
const announcement = ref('')
const drag = shallowRef(null)
const suits = ['', '万', '条', '筒']
const DOUBLE_TAP_MS = 350
let nextId = 0
let suppressClickUntil = 0
let lastPointerType = ''
let touchTap = null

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
      touchTap = null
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

watch(() => props.canDiscard, () => { touchTap = null })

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

  touchTap = null
  cells.value = sortHandLayout(cells.value)
  const selectedCell = cells.value.findIndex((entry) => entry?.id === selectedId.value)
  activeCell.value = selectedCell < 0 ? HAND_COLUMNS * (HAND_ROWS - 1) : selectedCell
  selectEntry(null)
  announcement.value = '手牌已按花色和点数整理'
}

function clickCell(event, index) {
  if (props.disabled || performance.now() < suppressClickUntil) return

  const entry = cells.value[index]
  const previousTap = touchTap
  touchTap = null
  if (props.exchangeActive) {
    if (entry && props.exchangeEnabled) toggleExchange(entry)
    return
  }
  if (entry) {
    // WebKit can report a touch-generated click as a mouse click.
    const fromTouch = event.detail > 0 && lastPointerType === 'touch'
    if (fromTouch && canDiscardEntry(entry)) {
      const now = performance.now()
      if (previousTap?.id === entry.id && now - previousTap.at <= DOUBLE_TAP_MS) {
        discardEntry(entry)
        return
      }
      touchTap = { id: entry.id, at: now }
    }
    selectEntry(entry.id === selectedId.value ? null : entry)
    return
  }

  const source = cells.value.findIndex((item) => item?.id === selectedId.value)
  if (source >= 0) moveEntry(source, index)
}

function canDiscardEntry(entry) {
  return entry && props.canDiscard && !props.exchangeActive && !restrictedDiscard(entry)
}

function discardCell(index) {
  const entry = cells.value[index]
  if (lastPointerType !== 'mouse' || props.disabled || performance.now() < suppressClickUntil || !canDiscardEntry(entry)) return

  discardEntry(entry)
}

function discardEntry(entry) {
  selectEntry(entry)
  emit('discard', entry.tile)
}

function onCellKey(event, index) {
  if (props.disabled) return

  if (event.key === 'Escape') {
    touchTap = null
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
  if (event.button !== 0 || !event.isPrimary) return
  suppressClickUntil = 0
  lastPointerType = event.pointerType
  if (props.disabled || drag.value || !cells.value[index]) return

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

function movePointer(event) {
  const active = drag.value
  if (!active || event.pointerId !== active.pointerId) return
  const threshold = active.pointerType === 'mouse' ? 6 : 10
  if (!active.moving && Math.hypot(event.clientX - active.startX, event.clientY - active.startY) < threshold) return

  touchTap = null
  drag.value = {
    ...active,
    moving: true,
    target: pointerTarget(event.clientX, event.clientY),
    x: event.clientX,
    y: event.clientY,
  }
}

function stopPointer(event) {
  const active = drag.value
  if (!active || event.pointerId !== active.pointerId) return

  drag.value = null
  if (event.type !== 'pointerup') touchTap = null
  if (!active.moving) return

  suppressClickUntil = performance.now() + 400
  if (event.type === 'pointerup') {
    const destination = pointerTarget(event.clientX, event.clientY)
    placeEntry(insertHandTile(cells.value, active.source, destination), destination)
  }
}
</script>

<template>
  <section class="hand-matrix" :style="{ '--occupied-rows': occupiedRows }" role="region" aria-label="我的手牌">
    <div class="hand-heading">
      <div class="hand-heading-text">
        <strong>我的手牌</strong>
        <span class="hand-instruction">{{ exchangeActive ? '点选三张同花色的牌' : '拖动插入，或点选后移至空位' }}</span>
      </div>
      <button class="hand-tool" type="button" :disabled="disabled || !tiles?.length" @click="sortTiles">
        一键理牌
      </button>
    </div>

    <div ref="viewport" class="hand-viewport">
      <div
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
              @click="clickCell($event, rowIndex * HAND_COLUMNS + columnIndex)"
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

.hand-viewport { container-type: inline-size; }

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
  .hand-tool { min-height: 44px; padding-inline: 7px; }
}

@media (orientation: landscape) {
  .hand-matrix { --empty-hand-row-height: clamp(12px, 3dvh, 22px); }

  .hand-row:not(:has(.has-tile)) .hand-cell {
    min-height: var(--empty-hand-row-height);
    aspect-ratio: auto;
    border-radius: 4px;
  }

  .hand-grid:is(.has-selection, :has(.is-source)) .hand-row:not(:has(.has-tile)) .hand-cell {
    box-shadow: inset 0 0 0 1px rgb(255 224 163 / 28%);
  }
}

@media (max-width: 570px) and (orientation: portrait) {
  .hand-matrix { --hand-column-gap: 2px; --hand-row-gap: 2px; --hand-tile-cap: 21px; }
  .hand-viewport { width: min(100%, 320px); margin-inline: auto; }
  .hand-row:not(:has(.has-tile)) .hand-cell { min-height: 14px; aspect-ratio: auto; }
}

@media (min-width: 571px) and (max-height: 800px), (orientation: landscape) and (max-height: 520px), (max-width: 570px) and (max-height: 650px) {
  .hand-matrix { --hand-column-gap: 2px; --hand-row-gap: 2px; display: contents; }
  .hand-heading { grid-area: hand-heading; margin: 0; gap: 4px 8px; }
  .hand-heading-text { column-gap: 6px; }
  .hand-heading strong { font-size: calc(12px + var(--table-font-increase, 0px)); }
  .hand-instruction { font-size: calc(10px + var(--table-font-increase, 0px)); }
  .hand-tool { min-height: 32px; padding-inline: 6px; }
  .hand-viewport {
    grid-area: hand-tiles;
    justify-self: center;
    width: min(100%, 14 * var(--hand-tile-cap, 42px) + 13 * var(--hand-column-gap));
    margin-top: 2px;
  }
}

@media (max-width: 570px) and (max-height: 650px) and (orientation: portrait) {
  .hand-instruction { display: none; }
}

@media (orientation: landscape) and (max-height: 520px) and (pointer: coarse) {
  .hand-matrix {
    --empty-hand-row-height: 12px;
    --hand-tile-cap: max(19px, min(8dvh, 32px, calc((100dvh - 204px) * .76 / var(--occupied-rows))));
  }
}

@media (orientation: landscape) and (max-height: 280px) {
  .hand-matrix { --empty-hand-row-height: 10px; --hand-row-gap: 1px; }
  .hand-viewport { margin-top: 0; }
}
</style>
