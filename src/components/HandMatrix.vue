<script setup>
import { computed, inject, nextTick, ref, shallowRef, toRef, watch } from 'vue'
import MahjongTile from './MahjongTile.vue'
import {
  COMPACT_HAND_COLUMNS, HAND_COLUMNS, HAND_ROWS, emptyHandLayout, insertHandTile, reconcileHandLayout, sortHandLayout, tileFace,
} from '../domain/hand-layout.js'
import { TILE_MATCH_CONTEXT } from '../domain/tile-match.js'

const props = defineProps({
  tiles: { type: Array, default: () => [] },
  drawnTile: { type: Object, default: null },
  handKey: { type: [String, Number], default: '' },
  compact: Boolean,
  canDiscard: Boolean,
  exchangeActive: Boolean,
  exchangeEnabled: Boolean,
  dimmed: { type: Function, default: null },
  suggestedTiles: { type: Array, default: () => [] },
  disabled: Boolean,
})

const emit = defineEmits(['select', 'discard', 'exchange-select'])
const tileMatch = inject(TILE_MATCH_CONTEXT, null)
const compact = toRef(props, 'compact')
const columns = computed(() => compact.value ? COMPACT_HAND_COLUMNS : HAND_COLUMNS)
const rowCount = computed(() => compact.value && props.tiles.length <= columns.value ? 1 : HAND_ROWS)
const firstCell = computed(() => compact.value ? 0 : HAND_COLUMNS * (HAND_ROWS - 1))
const viewport = ref(null)
const grid = ref(null)
const cells = shallowRef(emptyHandLayout(columns.value))
const selectedId = ref(null)
const exchangeIds = shallowRef([])
const drawnId = ref(null)
const activeCell = ref(firstCell.value)
const announcement = ref('')
const drag = shallowRef(null)
const suits = ['', '万', '条', '筒']
const DOUBLE_TAP_MS = 350
let nextId = 0
let suppressClickUntil = 0
let lastPointerType = ''
let previousActivation = null
let mouseClickId = null
let mouseDoubleId = null

const rows = computed(() => Array.from({ length: rowCount.value }, (_, row) => (
  cells.value.slice(row * columns.value, (row + 1) * columns.value)
)))
const dragSource = computed(() => drag.value?.moving ? drag.value.source : -1)
const dragTarget = computed(() => drag.value?.moving ? drag.value.target : -1)
const movingEntry = computed(() => cells.value[dragSource.value])
const insertionPreview = computed(() => insertHandTile(cells.value, dragSource.value, dragTarget.value, columns.value))
const previewShifts = computed(() => {
  if (insertionPreview.value === cells.value) return null

  // Move the visible faces while keeping the hit targets and row heights stable until drop.
  const shifts = new Map()
  for (const [index, entry] of insertionPreview.value.entries()) {
    if (!entry || entry === movingEntry.value || entry === cells.value[index]) continue
    const previous = cells.value.indexOf(entry)
    const width = columns.value
    shifts.set(entry.id, {
      '--hand-shift-x': index % width - previous % width,
      '--hand-shift-y': Math.floor(index / width) - Math.floor(previous / width),
    })
  }
  return shifts
})
const exchangeSuit = computed(() => cells.value.find((entry) => entry?.id === exchangeIds.value[0])?.tile.suit)
const suggestedFaces = computed(() => new Set((props.suggestedTiles ?? []).map(tileFace)))

watch(
  [
    () => props.handKey,
    () => (props.tiles ?? []).map(tileFace).join(','),
    () => tileFace(props.drawnTile),
    columns,
  ],
  ([handKey, , , width], previous) => {
    const reset = handKey !== previous?.[0]
    const resized = width !== previous?.[3]
    const focused = cells.value[activeCell.value]
    const next = reconcileHandLayout(
      reset ? emptyHandLayout(width) : cells.value,
      props.tiles ?? [],
      props.drawnTile,
      reset ? null : drawnId.value,
      reset ? [] : [selectedId.value, ...exchangeIds.value],
      () => nextId += 1,
      width,
    )

    if (drag.value) {
      const previousSource = drag.value.source
      const dragged = cells.value[previousSource]
      const source = next.cells.findIndex((entry) => entry?.id === dragged?.id)
      if (resized || source < 0) drag.value = null
      else if (source !== previousSource) drag.value = { ...drag.value, source }
    }

    cells.value = next.cells
    drawnId.value = next.drawnId
    if (reset || !cells.value.some((entry) => entry?.id === selectedId.value)) {
      selectEntry(null)
    }
    if (reset) {
      selectExchange([])
      drag.value = null
      announcement.value = ''
    }
    const focusedRowRemoved = activeCell.value >= rowCount.value * width
    if (reset || resized || focusedRowRemoved) {
      clearTapSequence()
      const focusIndex = reset || !focused ? -1 : next.cells.findIndex((entry) => entry?.id === focused.id)
      const target = focusIndex < 0 ? firstCell.value : focusIndex
      if (focusedRowRemoved && grid.value?.contains(document.activeElement)) focusCell(target)
      else activeCell.value = target
    }
  },
  { immediate: true },
)

watch(() => props.exchangeActive, (active) => {
  clearTapSequence()
  selectEntry(null)
  if (!active) selectExchange([])
}, { flush: 'post' })

watch(() => props.canDiscard, clearTapSequence)

function clearTapSequence() {
  previousActivation = null
  mouseClickId = null
  mouseDoubleId = null
}

function inspect(tile) {
  if (tileMatch?.enabled.value) tileMatch.inspect(tile)
}

function tileLabel(tile) {
  return `${tile.rank}${suits[tile.suit] ?? ''}`
}

function cellLabel(entry, row, column) {
  const position = `第 ${row + 1} 行第 ${column + 1} 列`
  if (!entry) return `${position}，空位`
  const drawn = entry.id === drawnId.value ? '，刚摸入' : ''
  const restricted = dimmedEntry(entry) ? '，非缺门牌' : restrictedExchange(entry) ? '，须选同花色' : ''
  return `${tileLabel(entry.tile)}${drawn}${restricted}，${position}`
}

function dimmedEntry(entry) {
  return entry && props.canDiscard && props.dimmed && props.dimmed(entry.tile)
}

function restrictedExchange(entry) {
  return entry && props.exchangeEnabled && exchangeSuit.value && exchangeSuit.value !== entry.tile.suit
}

function isSelected(entry) {
  return entry && (props.exchangeActive ? exchangeIds.value.includes(entry.id) : entry.id === selectedId.value)
}

function isSuggested(entry) {
  return Boolean(entry && suggestedFaces.value.has(tileFace(entry.tile)))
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

  if (compact.value) {
    const target = Math.min(destination, props.tiles.length - 1)
    placeEntry(insertHandTile(cells.value, source, target, columns.value), target)
    return
  }

  const nextCells = cells.value.slice()
  nextCells[source] = nextCells[destination]
  nextCells[destination] = entry
  placeEntry(nextCells, destination)
}

function placeEntry(nextCells, destination) {
  if (props.disabled || nextCells === cells.value) return

  const entry = nextCells[destination]
  cells.value = nextCells
  clearTapSequence()
  selectEntry(null)
  focusCell(destination)

  const row = Math.floor(destination / columns.value) + 1
  const column = destination % columns.value + 1
  announcement.value = `${tileLabel(entry.tile)}已移到第 ${row} 行第 ${column} 列`
}

function sortTiles() {
  if (props.disabled || drag.value?.moving) return

  clearTapSequence()
  cells.value = sortHandLayout(cells.value, columns.value)
  const selectedCell = cells.value.findIndex((entry) => entry?.id === selectedId.value)
  activeCell.value = selectedCell < 0 ? firstCell.value : selectedCell
  selectEntry(null)
  announcement.value = '手牌已按花色和点数整理'
}

function clickCell(event, index) {
  if (props.disabled || performance.now() < suppressClickUntil) return

  const entry = cells.value[index]
  const previousTap = previousActivation
  const previousMouseId = mouseClickId
  clearTapSequence()
  if (props.exchangeActive) {
    if (entry && props.exchangeEnabled) toggleExchange(entry)
    if (entry) inspect(entry.tile)
    return
  }
  if (entry) {
    // WebKit can report touch clicks as mouse events. A zero-detail click is a keyboard or assistive activation.
    const activation = event.detail > 0 ? lastPointerType : compact.value ? 'keyboard' : ''
    if ((activation === 'touch' || activation === 'keyboard') && canDiscardEntry(entry)) {
      const now = performance.now()
      if (previousTap?.id === entry.id && previousTap.kind === activation && now - previousTap.at <= DOUBLE_TAP_MS) {
        discardEntry(entry)
        return
      }
      previousActivation = { id: entry.id, kind: activation, at: now }
    }
    if (compact.value && lastPointerType === 'mouse' && event.detail > 0) {
      mouseClickId = entry.id
      if (event.detail === 2 && previousMouseId === entry.id) mouseDoubleId = entry.id
    }
    const inspected = !tileMatch?.enabled.value || tileMatch.face.value === tileFace(entry.tile)
    const next = entry.id === selectedId.value && inspected ? null : entry
    selectEntry(next)
    inspect(next?.tile ?? null)
    return
  }

  const source = cells.value.findIndex((item) => item?.id === selectedId.value)
  if (source >= 0) moveEntry(source, index)
}

function canDiscardEntry(entry) {
  return entry && props.canDiscard && !props.exchangeActive
}

function discardCell(index) {
  const entry = cells.value[index]
  if (lastPointerType !== 'mouse' || props.disabled || performance.now() < suppressClickUntil || !canDiscardEntry(entry)) return
  if (compact.value && mouseDoubleId !== entry.id) return

  discardEntry(entry)
}

function discardEntry(entry) {
  clearTapSequence()
  selectEntry(entry)
  inspect(entry.tile)
  emit('discard', entry.tile)
}

function onCellKey(event, index) {
  if (props.disabled) return

  if (compact.value && event.repeat && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault()
    return
  }

  if (event.key === 'Escape') {
    clearTapSequence()
    if (props.exchangeEnabled) selectExchange([])
    selectEntry(null)
    inspect(null)
    return
  }

  const width = columns.value
  const row = Math.floor(index / width)
  const column = index % width
  const steps = {
    ArrowLeft: column > 0 ? -1 : 0,
    ArrowRight: column < width - 1 ? 1 : 0,
    ArrowUp: row > 0 ? -width : 0,
    ArrowDown: row < rowCount.value - 1 ? width : 0,
    Home: -column,
    End: width - 1 - column,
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
  if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId)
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
  const columnStep = (area.width - width) / (columns.value - 1)
  const column = Math.round((x - area.left - width / 2) / columnStep)
  const row = Array.from(board.children).findIndex((rowElement, index) => {
    const nextRow = board.children[index + 1]
    return !nextRow || y < (rowElement.getBoundingClientRect().bottom + nextRow.getBoundingClientRect().top) / 2
  })
  const target = row * columns.value + column
  return compact.value ? Math.min(target, props.tiles.length - 1) : target
}

function movePointer(event) {
  const active = drag.value
  if (!active || event.pointerId !== active.pointerId) return
  const threshold = active.pointerType === 'mouse' ? 6 : 10
  if (!active.moving && Math.hypot(event.clientX - active.startX, event.clientY - active.startY) < threshold) return

  clearTapSequence()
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
  if (event.type !== 'pointerup') clearTapSequence()
  if (!active.moving) return

  suppressClickUntil = performance.now() + 400
  if (event.type === 'pointerup') {
    const destination = pointerTarget(event.clientX, event.clientY)
    placeEntry(insertHandTile(cells.value, active.source, destination, columns.value), destination)
  }
}
</script>

<template>
  <section class="hand-matrix" :class="{ 'hand-matrix-compact': compact }" :style="{ '--hand-columns': columns }" role="region" aria-label="我的手牌">
    <div class="hand-heading">
      <button class="hand-tool" type="button" :disabled="disabled || !tiles?.length" @click="sortTiles">
        一键理牌
      </button>
      <slot name="actions" />
    </div>

    <div ref="viewport" class="hand-viewport">
      <div
        ref="grid"
        class="hand-grid"
        :class="{ 'has-selection': selectedId !== null && !disabled, 'is-reordering': movingEntry }"
        role="grid"
        :aria-disabled="disabled || undefined"
        aria-label="手牌摆放区"
        :aria-rowcount="rowCount"
        :aria-colcount="columns"
        @pointermove="movePointer"
        @pointerup="stopPointer"
        @pointercancel="stopPointer"
        @lostpointercapture="stopPointer"
      >
        <div v-for="(row, rowIndex) in rows" :key="rowIndex" class="hand-row" role="row">
          <div v-for="(entry, columnIndex) in row" :key="columnIndex" class="hand-position" role="gridcell">
            <button
              :data-hand-cell="rowIndex * columns + columnIndex"
              :tabindex="activeCell === rowIndex * columns + columnIndex ? 0 : -1"
              :aria-label="cellLabel(entry, rowIndex, columnIndex)"
              :aria-pressed="entry ? Boolean(isSelected(entry)) : undefined"
              :class="{
                'has-tile': entry,
                'is-selected': isSelected(entry),
                'is-suggested': isSuggested(entry),
                'is-drawn': entry && entry.id === drawnId,
                'is-restricted': dimmedEntry(entry) || restrictedExchange(entry),
                'is-source': dragSource === rowIndex * columns + columnIndex,
                'is-target': previewShifts && dragTarget === rowIndex * columns + columnIndex,
              }"
              class="hand-cell"
              type="button"
              @focus="activeCell = rowIndex * columns + columnIndex"
              @click="clickCell($event, rowIndex * columns + columnIndex)"
              @dblclick="discardCell(rowIndex * columns + columnIndex)"
              @keydown="onCellKey($event, rowIndex * columns + columnIndex)"
              @pointerdown="startPointer($event, rowIndex * columns + columnIndex)"
            >
              <span v-if="entry" class="hand-face" :style="previewShifts?.get(entry.id)" aria-hidden="true">
                <slot name="tile" :tile="entry.tile" :selected="Boolean(isSelected(entry))" :drawn="entry.id === drawnId">
                  <MahjongTile :tile="entry.tile" size="hand" :inspect="false" />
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
          <MahjongTile :tile="movingEntry.tile" size="hand" :inspect="false" />
        </slot>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.hand-matrix {
  --hand-cell-gap: var(--hand-column-gap, clamp(2px, 0.35vw, 5px));
  --hand-grid-gap: var(--hand-row-gap, clamp(2px, 0.5vw, 6px));
  min-width: 0;
  color: var(--hand-text, #f5e7ca);
  user-select: none;
  -webkit-touch-callout: none;
}

.hand-heading {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 7px;
}

.hand-heading:has(.hand-turn-action) {
  flex-direction: column;
  gap: 4px;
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

.hand-viewport {
  container-type: inline-size;
  width: min(100%, var(--hand-columns) * var(--hand-tile-cap, 60px) + (var(--hand-columns) - 1) * var(--hand-cell-gap));
  margin-inline: auto;
}

.hand-grid {
  display: grid;
  gap: var(--hand-grid-gap);
}

.hand-row {
  --tile-width: calc((100cqw - (var(--hand-columns) - 1) * var(--hand-cell-gap)) / var(--hand-columns));
  display: grid;
  grid-template-columns: repeat(var(--hand-columns), minmax(0, 1fr));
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

.is-reordering .hand-cell:where(:not(.has-tile), .is-source) {
  box-shadow: inset 0 0 0 1px rgb(255 224 163 / 22%);
  background: rgb(22 65 44 / 20%);
}

.hand-cell.is-selected:not(.is-source) {
  z-index: 3;
  filter: drop-shadow(0 5px 4px rgb(8 32 20 / 45%));
  transform: translateY(calc(var(--hand-lift, 15%) * -1));
  transition: transform 120ms ease-out;
}

.hand-cell.is-selected:not(.is-source)::after {
  position: absolute;
  inset: -1px;
  border: 2px solid #3ee67e;
  border-radius: inherit;
  box-shadow: 0 0 0 1px rgb(8 48 27 / 55%), 0 0 10px rgb(62 230 126 / 75%);
  content: '';
  pointer-events: none;
}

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

.hand-cell.is-suggested:not(.is-selected):not(.is-source) .hand-face::after {
  position: absolute;
  inset: -1px;
  border: 2px dashed #ff9f43;
  border-radius: 12%;
  box-shadow: 0 0 0 1px rgb(8 48 27 / 55%), 0 0 10px rgb(255 159 67 / 55%);
  content: '';
  pointer-events: none;
  animation: hand-hint-pulse 1.6s ease-in-out infinite;
}

@keyframes hand-hint-pulse {
  50% { opacity: .55; }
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
  transform: translate(
    calc(var(--hand-shift-x, 0) * (var(--tile-width) + var(--hand-cell-gap))),
    calc(var(--hand-shift-y, 0) * (var(--hand-row-size, 100%) + var(--hand-grid-gap)) + var(--hand-face-lift, 0px))
  );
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

@media (max-width: 570px) {
  .hand-tool { min-height: 44px; padding-inline: 7px; }
}

@media (max-width: 570px) and (orientation: portrait) {
  .hand-matrix { --hand-column-gap: 2px; --hand-row-gap: 3px; --hand-tile-cap: 28px; }
}

@media (min-width: 571px) and (max-height: 800px), (orientation: landscape) and (max-height: 520px), (max-width: 570px) and (max-height: 650px) {
  .hand-matrix { display: contents; }
  .hand-heading { grid-area: hand-heading; margin: 0; }
  .hand-tool { min-height: 32px; padding-inline: 6px; }
  .hand-viewport {
    grid-area: hand-tiles;
    justify-self: stretch;
  }
}

@media (orientation: landscape) and (min-height: 521px) and (max-height: 680px) {
  .hand-matrix { --hand-tile-cap: clamp(42px, calc((100dvh - 165px) * .132), 60px); }
}

@media (orientation: landscape) and (max-height: 520px) {
  .hand-matrix {
    --hand-column-gap: clamp(2px, 0.45vw, 5px);
    --hand-row-gap: 4px;
    --hand-tile-cap: clamp(22px, calc((100dvh - var(--table-top-inset) - var(--table-bottom-inset) - 115px) * .15), 48px);
  }
}

@media (orientation: landscape) and (max-height: 280px) {
  .hand-matrix { --hand-row-gap: 2px; --hand-tile-cap: clamp(19px, calc(10dvh - 5px), 23px); }
  .hand-tool { min-height: 28px; }
}

.hand-matrix-compact { --hand-tile-cap: var(--portrait-hand-tile-cap, 54px); }
.hand-matrix-compact .hand-viewport { margin-inline: 0; justify-self: start; }
.hand-matrix-compact .hand-cell.is-selected:not(.is-source) { transform: none; filter: none; }
.hand-matrix-compact .hand-cell.is-selected:not(.is-source)::after { content: none; }
.hand-matrix-compact .hand-cell.is-selected:not(.is-source) .hand-face {
  --hand-face-lift: -3px;
  border-radius: 10%;
  outline: 2px solid #246a54;
}
</style>
