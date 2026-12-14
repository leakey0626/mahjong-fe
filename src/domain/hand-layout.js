export const HAND_COLUMNS = 14
export const COMPACT_HAND_COLUMNS = 7
export const HAND_ROWS = 2
const BOTTOM_ROW_START = HAND_COLUMNS * (HAND_ROWS - 1)

export function emptyHandLayout(columns = HAND_COLUMNS) {
  return Array(columns * HAND_ROWS).fill(null)
}

function packHandLayout(entries, columns) {
  const nextCells = emptyHandLayout(columns)
  const start = columns === HAND_COLUMNS ? BOTTOM_ROW_START : 0
  entries.forEach((entry, index) => {
    if (start + index < nextCells.length) nextCells[start + index] = entry
  })
  return nextCells
}

export function insertHandTile(cells, source, destination, columns = HAND_COLUMNS) {
  if (!Number.isInteger(source) || !Number.isInteger(destination) || source === destination) return cells

  const limit = Math.min(cells.length, columns * HAND_ROWS)
  if (source < 0 || source >= limit || destination < 0 || destination >= limit || !cells[source]) return cells

  if (columns === COMPACT_HAND_COLUMNS) {
    const entries = cells.filter(Boolean)
    const index = Math.min(destination, entries.length - 1)
    if (index === source) return cells
    entries.splice(index, 0, entries.splice(source, 1)[0])
    return packHandLayout(entries, columns)
  }

  let opening = destination
  if (cells[destination]) {
    const rowStart = Math.floor(destination / columns) * columns
    const rowEnd = Math.min(rowStart + columns, limit)
    for (let distance = 1; distance < columns; distance += 1) {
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

function firstOpenCell(cells, columns) {
  for (let index = columns === HAND_COLUMNS ? BOTTOM_ROW_START : 0; index < cells.length; index += 1) {
    if (!cells[index]) return index
  }
  return cells.indexOf(null)
}

// Snapshots contain face counts. Give each visible copy its own local identity so
// repeated snapshots and other players' turns leave manually grouped tiles in place.
export function reconcileHandLayout(cells, tiles, drawnTile, previousDrawnId, selectedIds, createId, columns = HAND_COLUMNS) {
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

  const retained = cells.map((entry) => removedIds.has(entry?.id) ? null : entry)
  const nextCells = retained.length === columns * HAND_ROWS
    ? retained
    : packHandLayout(retained.filter(Boolean), columns)
  const additions = []

  for (const { tile, count } of inventory.values()) {
    for (let copy = 0; copy < count; copy += 1) {
      additions.push({ id: createId(), tile })
    }
  }

  const newDrawn = drawnFace && additions.find((entry) => tileFace(entry.tile) === drawnFace)

  const drawnIndex = nextCells.lastIndexOf(null)
  if (newDrawn && drawnIndex >= 0) nextCells[drawnIndex] = newDrawn

  for (const entry of additions) {
    if (entry === newDrawn) continue
    const index = firstOpenCell(nextCells, columns)
    if (index >= 0) nextCells[index] = entry
  }

  let drawnId = null
  if (drawnFace) {
    const matches = nextCells.filter((entry) => tileFace(entry?.tile) === drawnFace)
    drawnId = newDrawn?.id ?? matches.find((entry) => entry.id === previousDrawnId)?.id ?? matches.at(-1)?.id ?? null
  }

  return { cells: columns === COMPACT_HAND_COLUMNS ? packHandLayout(nextCells.filter(Boolean), columns) : nextCells, drawnId }
}

export function sortHandLayout(cells, columns = HAND_COLUMNS) {
  const entries = cells.filter(Boolean).sort((left, right) => (
    left.tile.suit - right.tile.suit || left.tile.rank - right.tile.rank
  ))
  return packHandLayout(entries, columns)
}
