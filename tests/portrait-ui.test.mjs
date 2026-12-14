import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { COMMAND } from '../src/game.js'
import { fixtureScenes, installMahjongFixture } from './portrait-fixtures.mjs'
import { replayScenes, installReplayFixture } from './portrait-replay-fixtures.mjs'
import { browsers, launchBrowser, serveProduction } from './support/portrait-browser.mjs'

const defaultViewports = ['390x844', '402x874', '440x956', '440x640', '360x640']
const browserNames = (process.env.PORTRAIT_BROWSERS || 'chromium').split(',').map(value => value.trim())
const sizeNames = process.env.PORTRAIT_VIEWPORTS?.split(',').map(value => value.trim()) || defaultViewports
const sceneNames = process.env.PORTRAIT_SCENES?.split(',').map(value => value.trim())
const availableScenes = [
  ...fixtureScenes.map(({ name, stage }) => ({ name, stage, install: installMahjongFixture, fixture: name })),
  ...replayScenes.map(scene => ({ name: scene.name, stage: scene.stage, install: installReplayFixture, fixture: scene })),
]
const scenes = sceneNames ? availableScenes.filter(scene => sceneNames.includes(scene.name)) : availableScenes
const viewports = sizeNames.map(size => {
  assert.match(size, /^[1-9]\d*x[1-9]\d*$/, `Invalid viewport ${size}. Use CSS widthxheight.`)
  const [width, height] = size.split('x').map(Number)
  return { width, height }
})
for (const name of browserNames) assert.ok(Object.hasOwn(browsers, name), `Unsupported browser: ${name}`)
assert.equal(new Set(availableScenes.map(scene => scene.name)).size, availableScenes.length, 'Duplicate portrait fixture name')
assert.ok(scenes.length, 'No portrait fixtures selected')
if (sceneNames) assert.equal(scenes.length, sceneNames.length, 'Unknown or duplicate fixture name')

async function alignTable(page) {
  await page.evaluate(() => {
    const board = document.querySelector('.arena')
    window.scrollTo(0, Math.round(board.getBoundingClientRect().top + window.scrollY))
  })
}

async function loadScene(browser, origin, viewport, scene, configureContext) {
  const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, locale: 'zh-CN' })
  try {
    // Calls supplied by the fixture never reach the Vite API proxy.
    await context.route('**/api/**', route => route.abort())
    await configureContext?.(context)
    const page = await context.newPage()
    page.setDefaultTimeout(5_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(scene.install, scene.fixture)
    await page.goto(origin)
    const fixture = await page.evaluate(() => {
      const { expectation, snapshot } = window.__mahjongFixture
      return { expectation, snapshot }
    })
    if (fixture.expectation.table !== false) {
      await page.locator('.room-entry').first().click()
      await page.locator('.arena').waitFor()
      if (fixture.snapshot.table_ended) {
        await page.locator('.action-dock').getByRole('heading', { name: fixture.expectation.status, exact: true }).waitFor()
      }
      await alignTable(page)
    }
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.allSettled([...document.querySelectorAll('.mahjong-tile img, .arena .seat-portrait img')].map(image => image.decode()))
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    return { context, page, fixture, errors }
  } catch (error) {
    await context.close()
    throw error
  }
}

function readLayout() {
  const select = selector => document.querySelector(selector)
  const text = element => element?.innerText.trim().replace(/\s+/g, ' ') || ''
  const visible = element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden'
  const all = (scope, selector) => Array.from(scope?.querySelectorAll(selector) || []).filter(visible)
  const bounds = element => {
    if (!element) return null
    const { x, y, width, height, right, bottom } = element.getBoundingClientRect()
    return { x, y, width, height, right, bottom }
  }
  const face = tile => tile.dataset.tileFace || `${tile.dataset.suit}:${tile.dataset.rank}`
  const identify = element => element.getAttribute('aria-label') || text(element) || String(element.className)
  const limits = (element, bottomLimit = innerHeight) => {
    const rectangle = bounds(element)
    return rectangle.x < -1 || rectangle.y < -1 ||
      rectangle.right > innerWidth + 1 || rectangle.bottom > bottomLimit + 1
  }
  const blocked = element => {
    const { x, y, width, height } = bounds(element)
    const hit = document.elementFromPoint(x + width / 2, y + height / 2)
    return hit !== element && !element.contains(hit)
  }
  const labels = (scope, selector) => all(scope, selector).map(text)
  const arena = select('.arena')
  const dock = select('.action-dock')
  const hand = select('.hand-area')
  const compactHand = hand?.querySelector('.hand-matrix-compact')
  const actors = all(dock, '.dock-actions button')
  const targets = [
    ...all(arena, 'button.mahjong-tile, button.seat-portrait'),
    ...all(hand, 'button.hand-cell.has-tile, button.mahjong-tile, button.hand-tool, button.hand-turn-action'),
    ...all(dock, '.dock-actions button, button.mahjong-tile'),
  ]
  const visibleContent = [
    ...all(arena, '.discard-tiles .mahjong-tile, .seat-open-hand .mahjong-tile, .seat-melds .mahjong-tile, .seat-waits .mahjong-tile, .seat-win-tile .mahjong-tile'),
    ...all(arena, '.seat-name, .seat-ready, .seat-win-label, .seat-result-names > span, .seat-result-fan, .result-heading'),
    ...all(arena, '.table-readout, .dice-caption, .dice-scores li, .dice-scores li span'),
    ...all(hand, '.hand-cell.has-tile, .hand-turn-action, .spectator-tiles .mahjong-tile, .exchange-received strong, .exchange-received .mahjong-tile'),
    ...all(dock, '.dock-actions button, .portrait-dock-copy h3, .portrait-dock-copy p, .dock-copy h3, .dock-copy p, .countdown, .dock-notice'),
  ]
  const gameBottom = Math.max(...[arena, dock, hand].map(element => bounds(element)?.bottom ?? 0))
  const extendedTable = gameBottom > innerHeight + 1 && all(arena, '.discard-tiles').some(river =>
    new Set(all(river, '.mahjong-tile').map(tile => tile.offsetTop)).size > 1)
  const bottomLimit = extendedTable ? document.scrollingElement.scrollHeight - window.scrollY : innerHeight
  const outside = visibleContent.filter(element => limits(element, bottomLimit))
  const covered = targets.filter(element => !limits(element) && blocked(element))
  if (extendedTable) {
    const startScroll = window.scrollY
    const belowFold = [...new Set([...visibleContent, ...targets])].filter(element => bounds(element).bottom > innerHeight + 1)
    for (const element of belowFold) {
      if (limits(element)) element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      if (limits(element)) outside.push(element)
      else if (targets.includes(element) && blocked(element)) covered.push(element)
    }
    window.scrollTo({ top: startScroll, behavior: 'instant' })
  }
  const scrollAreas = [...new Set([arena, hand, dock].flatMap(region => all(region, '*')))].filter(element => {
    const style = getComputedStyle(element)
    return (/(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1)
      || (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1)
  })
  const clippedText = visibleContent.filter(element =>
    !element.matches('button.mahjong-tile, .mahjong-tile, .hand-cell') &&
    (element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1 ||
      element.clientHeight > 0 && element.scrollHeight > element.clientHeight + 1))
  const badArt = all(document, '.mahjong-tile img').flatMap(image => {
    const tile = image.closest('.mahjong-tile')
    const art = bounds(image)
    const frame = bounds(tile)
    const tolerance = 0.75
    const fits = art.x >= frame.x - tolerance && art.y >= frame.y - tolerance &&
      art.right <= frame.right + tolerance && art.bottom <= frame.bottom + tolerance &&
      art.width >= frame.width * 0.72 && art.height >= frame.height * 0.72
    return image.naturalWidth > 0 && fits ? [] : [{ tile: identify(tile), art, frame }]
  })
  const positions = ['south', 'east', 'north', 'west']
  const seats = positions.map(position => {
    const player = select(`.seat-panel.seat-${position}`)
    const lane = select(`.discard-lane[data-position="${position}"]`)
    const exposed = all(player, '.seat-melds .mahjong-tile')
    const overlap = exposed.flatMap((first, index) => exposed.slice(index + 1).filter(second => {
      const a = first.getBoundingClientRect()
      const b = second.getBoundingClientRect()
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
    }).map(second => [identify(first), identify(second)]))
    return {
      name: text(player?.querySelector('.seat-name')),
      avatar: Boolean(player?.querySelector('.seat-portrait img')?.naturalWidth),
      acting: player?.classList.contains('is-acting') ?? false,
      won: player?.classList.contains('is-won') ?? false,
      winLabel: text(player?.querySelector('.seat-win-label')),
      winTitle: player?.querySelector('.seat-win-label')?.title,
      winFace: all(player, '.seat-win-tile .mahjong-tile').map(face)[0] ?? null,
      waitingFaces: all(player, '.seat-waits .mahjong-tile').map(face),
      river: all(lane, '.discard-tiles > .mahjong-tile').map(face),
      reveal: all(player, '.seat-open-hand .mahjong-tile:not(.tile-back)').map(face),
      revealBox: bounds(player?.querySelector('.seat-open-hand')),
      melds: all(player, '.seat-melds > .mahjong-meld').map(meld => all(meld, '.mahjong-tile').map(face)),
      overlap,
      fans: labels(player, '.seat-result-names > span'),
    }
  })

  return {
    width: innerWidth,
    height: innerHeight,
    bottomLimit,
    pageWidth: document.documentElement.scrollWidth,
    arena: bounds(arena),
    dock: bounds(dock),
    hand: bounds(hand),
    dice: bounds(select('.dice-tray')),
    diceScores: labels(arena, '.dice-scores li'),
    boardReadout: text(arena?.querySelector('.table-readout')),
    wallRemaining: text(arena?.querySelector('.discard-header .table-readout strong')),
    settlementReason: text(arena?.querySelector('.result-heading p')),
    tableGroups: select('.arena-content') && getComputedStyle(select('.arena-content')).gridTemplateAreas,
    handFaces: all(hand, '.hand-cell.has-tile .mahjong-tile, .spectator-tiles .mahjong-tile').map(face),
    handRows: compactHand ? {
      rendered: all(compactHand, '.hand-row').length,
      announced: Number(compactHand.querySelector('[aria-rowcount]')?.getAttribute('aria-rowcount')),
    } : null,
    received: all(hand, '.exchange-received .mahjong-tile').map(face),
    controls: actors.map(text),
    status: text(dock?.querySelector('h3')),
    hint: text(dock?.querySelector('.portrait-hint, .hint-copy strong')),
    clocks: all(dock, '[role="timer"]').map(element => element.getAttribute('aria-label')),
    seats,
    outside: [...new Set(outside)].map(identify),
    blocked: covered.map(identify),
    scrollAreas: scrollAreas.map(identify),
    clippedText: clippedText.map(identify),
    badArt,
  }
}

function replayRelativeToServer(view) {
  const copy = structuredClone(view)
  const { server_time: serverTime, hand, prehand } = copy
  delete copy.server_time
  for (const [record, fields] of [
    [prehand, ['deadline']],
    [hand, ['deadline', 'dingque_deadline', 'exchange_deadline', 'turn_options_deadline']],
    [hand?.claim_window, ['deadline']],
  ]) {
    for (const field of fields) {
      if (record?.[field] > 0) record[field] -= serverTime
    }
  }
  return copy
}

function assertLayout(layout, { expectation, snapshot }) {
  assert.ok(layout.pageWidth <= layout.width + 1, `Horizontal overflow: ${layout.pageWidth}px > ${layout.width}px`)
  assert.deepEqual(layout.badArt, [], 'Each loaded face image must fit its own tile')
  if (expectation.table === false) {
    assert.equal(layout.arena, null)
    return
  }

  assert.ok(layout.arena, 'The room needs a visible tabletop')
  assert.ok(layout.dock, 'The current action or status needs to be visible')
  const boardBottom = Math.round(layout.arena.bottom)
  const dockBottom = Math.round(layout.dock.bottom)
  const handBottom = Math.round(layout.hand?.bottom ?? 0)
  assert.deepEqual(layout.outside, [],
    `Unreachable from a ${layout.height}px viewport (board ${boardBottom}px, actions ${dockBottom}px, hand ${handBottom}px)`)
  assert.deepEqual(layout.blocked, [], 'Tile or button center covered by another element')
  assert.deepEqual(layout.scrollAreas, [], 'Content requires internal scrolling')
  assert.deepEqual(layout.clippedText, [], 'Visible control or table text is clipped')
  assert.ok(Math.max(layout.arena.bottom, layout.dock.bottom, layout.hand?.bottom ?? 0) <= layout.bottomLimit + 1,
    `Board, actions or hand extend beyond ${layout.bottomLimit}px after aligning the table`)
  if (snapshot.prehand && (snapshot.prehand.hand_id !== snapshot.hand?.hand_id || snapshot.hand?.phase === 5)) {
    assert.ok(layout.dice && layout.dice.bottom <= layout.height + 1, 'Dice tray should fit in the viewport')
    const scores = new Map()
    for (const roll of snapshot.prehand.rolls || []) {
      if (roll.stage === 1) scores.set(roll.seat_index, roll.dice.reduce((sum, die) => sum + die, 0))
    }
    assert.deepEqual(layout.diceScores, [...scores].map(([seat, total]) => `${snapshot.seats[seat].nickname} ${total}`),
      'Latest dealer dice scores')
  } else if (!snapshot.hand) {
    assert.match(layout.boardReadout, /已入座|已准备/, 'Waiting-room count')
  }

  for (const [expectationKey, actual] of [
    ['handCount', layout.handFaces.length], ['status', layout.status], ['hint', layout.hint],
  ]) {
    if (expectation[expectationKey] !== undefined) {
      assert.deepEqual(actual, expectation[expectationKey], expectationKey)
    }
  }
  if (expectation.controls) {
    assert.equal(layout.controls.length, expectation.controls.length, 'Action count')
    for (const [index, label] of expectation.controls.entries()) {
      assert.ok(layout.controls[index].startsWith(label), `Expected action "${label}", got "${layout.controls[index]}"`)
    }
  }
  if (expectation.clocks) {
    assert.equal(layout.clocks.length, expectation.clocks.length, 'Countdown count')
    for (const [index, prefix] of expectation.clocks.entries()) {
      assert.ok(layout.clocks[index].startsWith(prefix), `Expected countdown prefix "${prefix}", got "${layout.clocks[index]}"`)
    }
  }

  const viewer = Math.max(0, expectation.viewerSeat ?? snapshot.my_seat ?? 0)
  const ended = Boolean(expectation.result)
  const tileKey = tile => `${tile.suit}:${tile.rank}`
  if (expectation.settlementReason !== undefined) {
    assert.equal(layout.settlementReason, expectation.settlementReason, 'Settlement reason')
  }
  if (!ended && expectation.rivers) {
    assert.equal(layout.wallRemaining, String(snapshot.hand.wall_remaining), 'Wall remaining in the current hand')
  }
  if (layout.handFaces.length) {
    assert.deepEqual([...layout.handFaces].sort(), snapshot.hand.my_tiles.map(tileKey).sort(), 'Private hand faces')
  }
  if (layout.handRows) {
    const expectedRows = Math.max(1, Math.ceil(layout.handFaces.length / 7))
    assert.deepEqual(layout.handRows, { rendered: expectedRows, announced: expectedRows }, 'Only occupied portrait hand rows')
  }
  if (snapshot.hand?.phase === 1 && layout.handFaces.length) {
    assert.deepEqual(layout.received, (snapshot.hand.my_received_tiles || []).map(tileKey), 'Received faces')
  }
  for (const [offset, actual] of layout.seats.entries()) {
    const seat = (viewer + offset) % 4
    const dto = snapshot.hand?.players?.find(player => player.seat_index === seat)
    const roomSeat = snapshot.seats?.find(player => player.seat_index === seat)
    const label = [actual.name, ['south', 'east', 'north', 'west'][offset]].filter(Boolean).join(' ')
    if (roomSeat?.status === 1) {
      assert.equal(actual.name, roomSeat.nickname, `${label}: seat name`)
      assert.equal(actual.avatar, true, `${label}: missing avatar image`)
    }
    assert.deepEqual(actual.overlap, [], `${label}: overlapping meld tiles`)
    if (expectation.rivers) {
      const expectedCount = ended ? 0 : expectation.rivers[seat]
      assert.equal(actual.river.length, expectedCount, `${label}: river count`)
      if (expectedCount) {
        assert.deepEqual(actual.river, snapshot.hand.discards[seat].map(tileKey), `${label}: river faces in order`)
      }
    }
    if (expectation.reveals) {
      assert.equal(actual.reveal.length, expectation.reveals[seat], `${label}: revealed count`)
      if (actual.reveal.length) {
        assert.deepEqual(actual.reveal, (dto?.revealed_tiles || []).map(tileKey), `${label}: revealed faces`)
      }
    }
    if (expectation.melds) {
      assert.equal(actual.melds.length, expectation.melds[seat], `${label}: meld count`)
      if (actual.melds.length) {
        assert.deepEqual(actual.melds, (dto?.melds || []).map(group => group.tiles.map(tileKey)), `${label}: complete meld faces`)
      }
    }
    if (expectation.fans) assert.deepEqual(actual.fans, expectation.fans[seat], `${label}: every fan label`)
    if (expectation.actingSeat !== undefined) {
      assert.equal(actual.acting, seat === expectation.actingSeat, `${label}: current acting seat`)
    }
    if (expectation.winFaces) assert.equal(actual.winFace, expectation.winFaces[seat], `${label}: winning face`)
    if (expectation.waitingFaces) {
      assert.deepEqual(actual.waitingFaces, expectation.waitingFaces[seat], `${label}: waiting faces at settlement`)
    }
    if (expectation.wins) {
      assert.equal(actual.won, expectation.wins.includes(seat), `${label}: winner state`)
      if (actual.won) assert.ok(actual.winLabel, `${label}: winner label missing`)
    }
    const rob = snapshot.hand?.wins?.find(win => win.seat === seat && win.rob_kong)
    if (rob) {
      assert.equal(actual.winLabel, '抢杠胡', `${label}: distinct robbed-kong win label`)
      const source = snapshot.hand.players.find(player => player.seat_index === rob.from_seat)?.nickname
      if (source) assert.equal(actual.winTitle, `抢杠胡（${source}补杠）`, `${label}: robbed-kong source`)
    }
    if (!ended) assert.equal(actual.revealBox, null, `${label}: concealed hand publicly revealed before settlement`)
  }
  if (ended) {
    assert.equal(layout.tableGroups, '"center center" "north west" "east south"', 'Settlement seating grid')
    assert.equal(layout.seats.filter(seat => seat.revealBox).length, 4, 'Every seat has a full reveal')
  }
}

async function verifyActions(page, actions) {
  for (const action of actions || []) {
    const scope = page.locator(action.scope ?? '.action-dock')
    const target = scope.getByRole('button', { name: action.label })
    const previous = await page.evaluate(() => window.__mahjongFixture.commands.length)
    if (action.holdMs) {
      await target.hover()
      await page.mouse.down()
      await new Promise(resolve => setTimeout(resolve, action.holdMs))
      await page.mouse.up()
    } else {
      await target.tap()
    }
    await page.waitForFunction(count => window.__mahjongFixture.commands.length > count, previous)
    const command = await page.evaluate(index => window.__mahjongFixture.commands[index], previous)
    assert.equal(command.kind, action.command, action.label)
    if (action.payload) {
      for (const [key, value] of Object.entries(action.payload)) {
        assert.deepEqual(command[key], value, `${action.label}: ${key}`)
      }
    }
  }
}

async function verifyDisabledTileMatching(browser, origin) {
  const scene = availableScenes.find(({ name }) => name === 'last-wall-turn')
  const { page, context, errors } = await loadScene(browser, origin, { width: 390, height: 844 }, scene)
  try {
    const latest = page.locator('.discard-river .discard-latest-tile')
    assert.equal(await page.locator('.arena button.mahjong-tile').count(), 0, 'Table tiles are display-only')
    await latest.tap()
    assert.equal(await latest.count(), 1, 'Latest discard marker stays visible')
    assert.equal(await page.locator('[data-tile-match]').count(), 0, 'Tapping a discard does not mark equal tiles')

    const hand = page.locator('.hand-matrix-compact')
    assert.equal(await hand.getByRole('grid').getAttribute('aria-colcount'), '7')
    const cells = hand.locator('.hand-cell.has-tile')
    const first = cells.first()
    await first.tap()
    assert.equal(await first.getAttribute('aria-pressed'), 'true', 'Tapping a hand tile still selects it')
    assert.equal(await page.locator('[data-tile-match]').count(), 0, 'Selecting a hand tile does not mark equal tiles')
    assert.deepEqual(await page.evaluate(() => window.__mahjongFixture.commands), [])

    const second = cells.nth(1)
    const face = await second.locator('.mahjong-tile').getAttribute('data-tile-face')
    await second.tap()
    await second.tap()
    await page.waitForFunction(() => window.__mahjongFixture.commands.length > 0)
    const commands = await page.evaluate(() => window.__mahjongFixture.commands)
    assert.equal(commands.length, 1, 'A double tap sends one command')
    assert.equal(commands[0].kind, 5, 'A double tap still discards')
    assert.equal(`${commands[0].tile.suit}:${commands[0].tile.rank}`, face)
    assert.deepEqual(errors, [], 'Browser errors after tile taps')
  } finally {
    await context.close()
  }
}

async function verifyHandTurnActions(browser, origin) {
  const scene = availableScenes.find(({ name }) => name === 'last-wall-turn')
  const { page, context, fixture, errors } = await loadScene(browser, origin, { width: 390, height: 844 }, scene)
  try {
    const { hand: snapshot } = fixture.snapshot
    const hint = snapshot.action_hint.tile
    const hand = page.locator('.hand-area')
    const sort = hand.getByRole('button', { name: '一键理牌', exact: true })
    const adopt = hand.getByRole('button', { name: '采纳', exact: true })
    const discard = hand.getByRole('button', { name: '打出', exact: true })
    const tile = hand.locator('.hand-cell.has-tile').filter({
      hasNot: page.locator(`.mahjong-tile[data-tile-face="${hint.suit}:${hint.rank}"]`),
    }).first()
    const discardWith = (label, payload) => verifyActions(page, [{
      label, scope: '.hand-area', command: COMMAND.DISCARD, payload: { hand_id: snapshot.hand_id, tile: payload },
    }])

    await adopt.waitFor()
    const sortBox = await sort.boundingBox()
    const adoptBox = await adopt.boundingBox()
    assert.ok(adoptBox.y >= sortBox.y + sortBox.height, 'The turn action is below the sort button')
    await tile.tap()
    await discard.waitFor()
    assert.equal(await tile.getAttribute('aria-pressed'), 'true', 'Selecting a tile takes precedence over the hint')
    await sort.tap()
    await adopt.waitFor()
    await discardWith('采纳', hint)
    await page.waitForFunction(() => !document.querySelector('button.hand-tool').disabled)

    await page.getByRole('button', { name: '打法提示', exact: true }).tap()
    assert.ok(await adopt.isDisabled(), 'Turning hints off disables adoption')
    const face = await tile.locator('.mahjong-tile').getAttribute('data-tile-face')
    const [suit, rank] = face.split(':').map(Number)
    await tile.tap()
    await discard.waitFor()
    await discardWith('打出', { suit, rank })
    assert.equal(await page.evaluate(() => window.__mahjongFixture.commands.length), 2, 'Each button tap sends one command')
    assert.deepEqual(errors, [], 'Browser errors after hand-turn actions')
  } finally {
    await context.close()
  }
}

async function verifyRobKongDetails(page, { expectation, snapshot }) {
  const robbedKongs = snapshot.hand?.wins?.filter(win => win.rob_kong) ?? []
  if (!expectation.result || !robbedKongs.length) return

  await page.locator('.round-panel').getByRole('button', { name: '最近结算', exact: true }).tap()
  const dialog = page.getByRole('dialog', { name: '本手结算', exact: true })
  for (const win of robbedKongs) {
    const source = snapshot.hand.players.find(player => player.seat_index === win.from_seat)?.nickname
    await dialog.getByText(source ? `抢杠胡（${source}补杠）` : '抢杠胡').first().waitFor()
  }
  await dialog.getByRole('button', { name: '关闭弹窗', exact: true }).tap()
  await dialog.waitFor({ state: 'hidden' })
  await alignTable(page)
}

async function verifySpectatorChange(page, expectation) {
  const nextSeat = (expectation.viewerSeat + 1) % 4
  await page.locator('.seat-east button.seat-portrait').tap()
  await page.waitForFunction(seat => {
    const view = window.__mahjongFixture.getView(true)
    return view.spectator_seat_index === seat &&
      document.querySelector('.seat-south .seat-name')?.textContent.trim() === view.seats[seat].nickname
  }, nextSeat)
  const snapshot = await page.evaluate(() => window.__mahjongFixture.getView(true))
  await alignTable(page)
  assertLayout(await page.evaluate(readLayout), {
    snapshot, expectation: { ...expectation, viewerSeat: nextSeat, handCount: expectation.result ? 0 : snapshot.hand.my_tiles.length },
  })
  assert.deepEqual(await page.evaluate(() => window.__mahjongFixture.commands), [], 'A spectator view switch sends no game command')
}

async function verifyRiverGrowth(browser, origin) {
  const opening = availableScenes.find(({ name }) => name === 'engine-ordered-double-hu-pending')
  const dense = availableScenes.find(({ name }) => name === 'engine-ordered-early-double-hu-wall-empty')
  const { context, page, errors } = await loadScene(browser, origin, { width: 390, height: 844 }, opening)
  const readRivers = () => page.evaluate(() => {
    const bounds = element => element.getBoundingClientRect().toJSON()
    const lanes = [...document.querySelectorAll('.discard-lane')].map(lane => ({
      position: lane.dataset.position,
      box: bounds(lane),
      owner: bounds(lane.querySelector('.discard-owner')),
      tiles: [...lane.querySelectorAll('.discard-tiles > .mahjong-tile')].map(tile => ({
        row: tile.offsetTop,
        width: tile.getBoundingClientRect().width,
      })),
    })).sort((first, second) => first.box.top - second.box.top)
    return {
      arena: bounds(document.querySelector('.arena')),
      readout: bounds(document.querySelector('.discard-header')),
      controls: bounds(document.querySelector('.table-controls')),
      lanes,
    }
  })
  try {
    const initial = await readRivers()
    assert.ok(initial.arena.height >= 330, 'Opening tabletop has room before the rivers fill')

    const { view } = dense.fixture
    await page.evaluate(next => Object.assign(window.__mahjongFixture.snapshot, next), view)
    await page.waitForFunction(count => document.querySelectorAll('.discard-lane[data-position="north"] .mahjong-tile').length === count,
      view.hand.discards[0].length)
    const filled = await readRivers()

    for (const layout of [initial, filled]) {
      assert.deepEqual(layout.lanes.map(lane => lane.position), ['east', 'north', 'west', 'south'])
      let previousBottom = layout.readout.bottom
      for (const lane of layout.lanes) {
        assert.ok(lane.box.top >= previousBottom - 1, 'Each river has a separate row below the readout')
        assert.ok(lane.box.width >= layout.arena.width * 0.9,
          `${lane.position} river should use the full tabletop (${lane.box.width}px of ${layout.arena.width}px)`)
        assert.ok(lane.owner.width > 0 && lane.owner.height > 0, 'Each river has a visible owner label')
        previousBottom = lane.box.bottom
      }
      assert.ok(previousBottom <= layout.arena.bottom + 1, 'Rivers stay inside the tabletop')
      assert.ok(layout.controls.top >= layout.arena.bottom - 1, 'Controls follow the tabletop as it grows')
    }

    const initialTile = initial.lanes.find(lane => lane.position === 'north').tiles[0]
    const filledTiles = filled.lanes.find(lane => lane.position === 'north').tiles
    assert.ok(new Set(filledTiles.map(tile => tile.row)).size > 1, 'The longer river wraps')
    assert.ok(filled.arena.height >= initial.arena.height + initialTile.width, 'The wrapped rivers grow the tabletop')
    assert.ok(filledTiles.every(tile => Math.abs(tile.width - initialTile.width) < 1), 'River tiles retain their width')
    assert.deepEqual(errors, [], 'Browser errors while the rivers grow')
  } finally {
    await context.close()
  }
}

async function verifyImageRecovery(browser, origin) {
  const scene = availableScenes.find(({ name }) => name === 'observer-after-two-wins')
  const { page, context, errors } = await loadScene(browser, origin, { width: 390, height: 844 }, scene, async context => {
    await context.route(/\/(?:assets\/3-[27]-[\w-]+\.webp|portraits\/[06]\.png)(?:\?.*)?$/, route => {
      const url = new URL(route.request().url())
      const permanentlyUnavailable = url.pathname.includes('/3-7-') || url.pathname.endsWith('/0.png')
      if (permanentlyUnavailable) return route.abort('connectionreset')
      if (url.searchParams.has('asset-retry')) return route.continue()
      return route.fulfill({ status: 429, headers: { 'Cache-Control': 'no-store' } })
    })
  })
  try {
    const tile = '.arena .mahjong-tile[data-tile-face="3:2"] img[src*="asset-retry"]'
    const avatar = '.arena .seat-portrait img[src*="/portraits/6.png"][src*="asset-retry"]'
    await page.waitForFunction(selectors => selectors.every(selector => {
      const images = [...document.querySelectorAll(selector)]
      return images.length && images.every(image => image.complete && image.naturalWidth > 0)
    }), [tile, avatar])
    const unavailableTile = page.locator('.arena .mahjong-tile[data-tile-face="3:7"]').first()
    await unavailableTile.locator('.tile-face-fallback').waitFor()
    await unavailableTile.locator('img').waitFor({ state: 'detached' })
    assert.equal((await unavailableTile.locator('.tile-face-fallback').textContent()).trim(), '七筒')
    const portrait = page.getByRole('button', { name: /^从小北的视角观战/ })
    await portrait.locator('.seat-portrait-fallback').waitFor()
    await portrait.locator('img').waitFor({ state: 'detached' })
    assert.equal((await portrait.locator('.seat-portrait-fallback').textContent()).trim(), '小')
    await portrait.tap()
    await page.locator('.seat-south').getByText('小北', { exact: true }).waitFor()
    assert.deepEqual(errors, [], 'Browser errors after image recovery')
  } finally {
    await context.close()
  }
}

test('phone portrait gameplay', { concurrency: 3 }, async t => {
  const origin = await serveProduction(t)
  const artifacts = process.env.PORTRAIT_ARTIFACTS
  if (artifacts) await mkdir(artifacts, { recursive: true })
  for (const engine of browserNames) {
    const browser = await launchBrowser(engine)
    try {
      await t.test(`${engine} tile matching is off and hand taps still work`, { timeout: 15_000 }, () => verifyDisabledTileMatching(browser, origin))
      await t.test(`${engine} hand turn actions adopt the hint or discard the selection`, { timeout: 15_000 }, () => verifyHandTurnActions(browser, origin))
      await t.test(`${engine} tile and avatar image recovery`, { timeout: 15_000 }, () => verifyImageRecovery(browser, origin))
      await t.test(`${engine} stable and growing discard rivers`, { timeout: 15_000 }, () => verifyRiverGrowth(browser, origin))
      await Promise.all(viewports.flatMap((viewport, index) => scenes.map(scene =>
        t.test(`${engine} ${viewport.width}×${viewport.height} ${scene.name} (${scene.stage})`, { timeout: 15_000 }, async () => {
          const { context, page, fixture, errors } = await loadScene(browser, origin, viewport, scene)
          try {
            if (scene.install === installReplayFixture) {
              assert.deepEqual(replayRelativeToServer(fixture.snapshot), replayRelativeToServer(scene.fixture.view),
                'Replay preserves the backend DTO and its relative deadlines')
            }
            const layout = await page.evaluate(readLayout)
            if (artifacts) await page.screenshot({
              path: join(artifacts, `${engine}-${viewport.width}x${viewport.height}-${scene.name}.png`),
            })
            assertLayout(layout, fixture)
            if (scene.name === 'one-early-winner' || fixture.expectation.observer) {
              assert.equal(await page.locator('.hand-turn-action').count(), 0, 'Waiting players and spectators have no hand action')
            }
            assert.deepEqual(errors, [], 'Browser errors')
            if (index === 0) {
              await verifyRobKongDetails(page, fixture)
              if (['exchange-available', 'dingque-received', 'claim-all-options', 'dual-clock-turn'].includes(scene.name)) {
                const [suggested] = fixture.expectation.checks
                await verifyActions(page, [{ ...suggested, label: '采纳', scope: '.hand-area' }])
              }
              await verifyActions(page, fixture.expectation.checks)
              if (fixture.expectation.observer) await verifySpectatorChange(page, fixture.expectation)
            }
            assert.deepEqual(errors, [], 'Browser errors after interaction')
          } finally {
            await context.close()
          }
        })
      )))
    } finally {
      await browser.close()
    }
  }
})
