export const HAND_COLUMNS = 14
export const HAND_ROWS = 3
const CELL_COUNT = HAND_COLUMNS * HAND_ROWS
const BOTTOM_ROW_START = CELL_COUNT - HAND_COLUMNS

export function emptyHandLayout() {
  return Array(CELL_COUNT).fill(null)
}

export function insertHandTile(cells, source, destination) {
  if (!Number.isInteger(source) || !Number.isInteger(destination) || source === destination) return cells

  const limit = Math.min(cells.length, CELL_COUNT)
  if (source < 0 || source >= limit || destination < 0 || destination >= limit || !cells[source]) return cells

  let opening = destination
  if (cells[destination]) {
    const rowStart = Math.floor(destination / HAND_COLUMNS) * HAND_COLUMNS
    const rowEnd = Math.min(rowStart + HAND_COLUMNS, limit)
    for (let distance = 1; distance < HAND_COLUMNS; distance += 1) {
      const right = destination + distance
      const left = destination - distance
      if (right < rowEnd && (right === source || !cells[right])) {
        opening = right
        break
      }
      if (left >= rowStart && (left === source || !cells[left])) {
        opening = left
        break
      }
    }
    if (opening === destination) return cells
  }

  const nextCells = cells.slice()
  nextCells[source] = null
  const step = opening > destination ? 1 : -1
  for (let index = opening; index !== destination; index -= step) {
    nextCells[index] = nextCells[index - step]
  }
  nextCells[destination] = cells[source]
  return nextCells
}

export function tileFace(tile) {
  return tile ? `${tile.suit}:${tile.rank}` : ''
}

function readInventory(tiles) {
  const inventory = new Map()

  for (const tile of tiles) {
    const face = tileFace(tile)
    const group = inventory.get(face) ?? { tile, count: 0 }
    group.count += 1
    inventory.set(face, group)
  }

  return inventory
}

function groupByFace(cells) {
  const groups = new Map()

  for (const entry of cells) {
    if (!entry) continue
    const face = tileFace(entry.tile)
    const group = groups.get(face) ?? []
    group.push(entry)
    groups.set(face, group)
  }

  return groups
}

function firstOpenCell(cells) {
  for (let index = BOTTOM_ROW_START; index < cells.length; index += 1) {
    if (!cells[index]) return index
  }
  return cells.indexOf(null)
}

// Snapshots contain face counts. Give each visible copy its own local identity so
// repeated snapshots and other players' turns leave manually grouped tiles in place.
export function reconcileHandLayout(cells, tiles, drawnTile, previousDrawnId, selectedIds, createId) {
  const inventory = readInventory(tiles)
  const drawnFace = tileFace(drawnTile)
  const removedIds = new Set()

  for (const [face, entries] of groupByFace(cells)) {
    const group = inventory.get(face)
    const count = group?.count ?? 0
    const toRemove = entries.length - count

    if (toRemove > 0) {
      // When an equal copy disappears, prefer a copy picked for discard or exchange.
      const removalPriority = (entry) => {
        if (selectedIds.includes(entry.id)) return 2
        if (entry.id === previousDrawnId && face !== drawnFace) return 1
        return 0
      }
      const removalOrder = entries.slice().reverse().sort((left, right) => (
        removalPriority(right) - removalPriority(left)
      ))

      for (const entry of removalOrder.slice(0, toRemove)) {
        removedIds.add(entry.id)
      }
    }

    if (group) group.count = Math.max(0, count - entries.length)
  }

  const nextCells = cells.map((entry) => removedIds.has(entry?.id) ? null : entry)
  const additions = []

  for (const { tile, count } of inventory.values()) {
    for (let copy = 0; copy < count; copy += 1) {
      additions.push({ id: createId(), tile })
    }
  }

  const newDrawn = drawnFace && additions.find((entry) => tileFace(entry.tile) === drawnFace)

  if (newDrawn) nextCells[nextCells.lastIndexOf(null)] = newDrawn

  for (const entry of additions) {
    if (entry === newDrawn) continue
    const index = firstOpenCell(nextCells)
    if (index >= 0) nextCells[index] = entry
  }

  let drawnId = null
  if (drawnFace) {
    const matches = nextCells.filter((entry) => tileFace(entry?.tile) === drawnFace)
    drawnId = newDrawn?.id ?? matches.find((entry) => entry.id === previousDrawnId)?.id ?? matches.at(-1)?.id ?? null
  }

  return { cells: nextCells, drawnId }
}

export function sortHandLayout(cells) {
  const entries = cells.filter(Boolean).sort((left, right) => (
    left.tile.suit - right.tile.suit || left.tile.rank - right.tile.rank
  ))
  const nextCells = emptyHandLayout()
  entries.forEach((entry, index) => {
    nextCells[BOTTOM_ROW_START + index] = entry
  })
  return nextCells
}
