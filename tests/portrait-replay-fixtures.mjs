import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CLAIM_LABELS, COMMAND, EXCHANGE_DIRECTIONS, PHASE, REASONS, SUITS, fanName, playerName, tileName } from '../src/game.js'

const corpus = ['engine-portrait-cases.json', 'engine-portrait-special-cases.json'].flatMap(filename =>
  JSON.parse(readFileSync(new URL(`./data/${filename}`, import.meta.url), 'utf8')))
const seats = [0, 1, 2, 3]
const tileKey = ({ suit, rank }) => `${suit}:${rank}`
const allTiles = groups => (groups ?? []).flat()

function validateProjection({ name, source, view }) {
  const { hand } = view
  const recordedOpening = source?.kind === 'ordered-wall' ? Boolean(source.scenario) : Number.isInteger(source?.seed)
  assert.ok(recordedOpening && Number.isInteger(source.actions) && source.actions > 0, `${name}: replay provenance`)
  assert.equal(source.physicalTiles, 108, `${name}: engine verified all physical tiles`)
  assert.equal(source.maxCopies, 4, `${name}: engine verified limits per tile face`)
  assert.ok(hand && Number.isFinite(view.server_time), `${name}: projected hand and server clock`)
  assert.deepEqual(hand.players.map(player => player.seat_index), seats, `${name}: four projected hand seats`)
  assert.deepEqual(view.seats.map(seat => seat.seat_index), seats, `${name}: four projected table seats`)

  const discarded = allTiles(hand.discards)
  const melds = hand.players.flatMap(player => player.melds ?? [])
  const meldTiles = melds.flatMap(meld => meld.tiles)
  const known = [...discarded, ...meldTiles]
  const wins = hand.wins ?? []
  const externalWins = wins.filter(win => !win.self_draw)
  const hiddenAndWinningCount = hand.players.reduce((count, player) => count + player.tile_count, 0)
  const separatelyKept = 108 - hand.wall_remaining - discarded.length - meldTiles.length - hiddenAndWinningCount
  // Several players can win on the same physical tile.
  assert.ok(separatelyKept >= 0 && separatelyKept <= externalWins.length &&
    Boolean(separatelyKept) === Boolean(externalWins.length), `${name}: physical tile conservation`)
  assert.equal(separatelyKept, source.winTiles, `${name}: physical tiles kept for non-self-drawn wins`)

  for (const player of hand.players) {
    const won = wins.some(win => win.seat === player.seat_index)
    assert.equal(player.is_won, won, `${name}: winner at seat ${player.seat_index}`)
    assert.ok((player.melds ?? []).length <= 4, `${name}: no more than four melds per player`)
    if (player.has_dingque) {
      assert.ok((player.melds ?? []).every(meld => meld.tiles[0].suit !== player.dingque_suit),
        `${name}: no meld from the missing suit at seat ${player.seat_index}`)
    }
    const revealed = player.revealed_tiles ?? []
    if (hand.phase === PHASE.ENDED) {
      const externalWin = externalWins.find(win => win.seat === player.seat_index)
      assert.equal(revealed.length, player.tile_count + Number(Boolean(externalWin)),
        `${name}: count of revealed faces for seat ${player.seat_index}`)
      if (externalWin) {
        assert.equal(tileKey(revealed.at(-1)), tileKey(externalWin.tile), `${name}: appended winning face`)
      }
      known.push(...revealed.slice(0, player.tile_count))
    } else {
      assert.equal(revealed.length, 0, `${name}: unrevealed concealed hand at seat ${player.seat_index}`)
    }
  }

  const viewerSeat = view.my_seat >= 0 ? view.my_seat : view.spectator_seat_index
  const privateTiles = hand.my_tiles ?? []
  assert.equal(privateTiles.length, viewerSeat == null ? 0 : hand.players[viewerSeat].tile_count,
    `${name}: private hand belongs to viewpoint`)
  if (hand.phase !== PHASE.ENDED) known.push(...privateTiles)
  const publicCopies = new Map()
  for (const tile of known) {
    assert.ok(Number.isInteger(tile.suit) && tile.suit >= 1 && tile.suit <= 3 &&
      Number.isInteger(tile.rank) && tile.rank >= 1 && tile.rank <= 9, `${name}: valid tile face`)
    const key = tileKey(tile)
    publicCopies.set(key, (publicCopies.get(key) ?? 0) + 1)
    assert.ok(publicCopies.get(key) <= 4, `${name}: at most four copies in projected physical tiles`)
  }

  for (const meld of melds) {
    assert.ok(meld.kind >= 1 && meld.kind <= 4, `${name}: recognized meld action`)
    assert.equal(meld.tiles.length, meld.kind === 1 ? 3 : 4, `${name}: physical size of meld`)
    assert.ok(meld.tiles.every(tile => tileKey(tile) === tileKey(meld.tiles[0])), `${name}: matching meld faces`)
  }
  if (view.my_seat < 0) {
    assert.equal((hand.claim_window?.options ?? []).length, 0, `${name}: spectator cannot claim`)
    assert.equal((hand.turn_options ?? []).length, 0, `${name}: spectator cannot act on a turn`)
  }
  if (hand.phase === PHASE.PLAYING) {
    const acting = hand.players[hand.acting_seat]
    assert.ok(acting?.is_acting && !acting.is_won, `${name}: turn belongs to a player who has not won`)
    if (hand.turn_options?.length) assert.equal(view.my_seat, hand.acting_seat, `${name}: private turn options`)
  }
  if (hand.claim_window?.options?.length) {
    assert.notEqual(view.my_seat, hand.claim_window.from_seat, `${name}: a player cannot claim their own tile`)
  }
  if (hand.phase === PHASE.ENDED) {
    assert.ok(hand.settlement, `${name}: final settlement`)
    assert.equal(hand.settlement.entries.reduce((sum, entry) => sum + entry.delta_coins, 0), 0,
      `${name}: balanced settlement`)
  }
}

function turnExpectation(view) {
  const { hand, seats: occupied, my_seat: seat } = view
  const own = occupied.find(player => player.seat_index === seat)
  if (view.table_ended) return { status: '牌桌已关闭', controls: [], clocks: [] }
  if (view.table_closing) return { status: '正在收桌', controls: [], clocks: [] }
  if (hand.phase === PHASE.ENDED) {
    if (own?.ready) return { status: '已准备', controls: ['查看结算', '已准备'], clocks: [] }
    const start = seat >= 0 ? [{ label: '开始下一手', command: COMMAND.READY }] : []
    return { status: '本手结算', controls: start.map(action => action.label), clocks: [], checks: start }
  }
  if (seat < 0) return { status: '正在观战', controls: [], clocks: [] }
  if (own?.pending_leave) return { status: '已申请离座', controls: [], clocks: [] }
  if (hand.phase === PHASE.CLAIMING) {
    const window = hand.claim_window
    const options = window?.responded ? [] : window?.options ?? []
    if (!options.length) return { status: '对局中', controls: [], clocks: [] }
    const claim = options.find(option => option.kind === 3) ?? options[0]
    const actionLabel = option => `${CLAIM_LABELS[option.kind]} ${tileName(option.tile)}`
    return {
      status: window.rob_kong ? '可以抢杠胡' : '请选择鸣牌',
      controls: ['过', ...options.map(actionLabel)],
      clocks: window.deadline ? ['鸣牌剩余'] : [],
      checks: [{
        label: actionLabel(claim),
        command: COMMAND.CLAIM,
        payload: { claim_kind: claim.kind, window_id: window.window_id, tile: claim.tile, from_seat: claim.from_seat },
      }],
    }
  }
  if (hand.phase === PHASE.PLAYING) {
    if (hand.acting_seat !== seat) {
      return { status: `等待 ${playerName(occupied, hand.acting_seat)} 出牌`, controls: [], clocks: [] }
    }
    const options = !hand.turn_options_deadline || hand.turn_options_deadline > view.server_time
      ? hand.turn_options ?? []
      : []
    const actionLabel = option => option.kind === 3 ? '胡 · 自摸' : `${CLAIM_LABELS[option.kind]} ${tileName(option.tile)}`
    const selfClaim = options[0]
    return {
      status: '轮到你',
      controls: options.length ? ['过', ...options.map(actionLabel)] : [],
      clocks: [
        ...(options.length && hand.turn_options_deadline ? ['鸣牌剩余'] : []),
        ...(hand.deadline ? ['出牌剩余'] : []),
      ],
      checks: selfClaim ? [{
        label: actionLabel(selfClaim),
        command: COMMAND.CLAIM,
        payload: { claim_kind: selfClaim.kind, tile: selfClaim.tile, from_seat: selfClaim.from_seat },
      }] : [],
    }
  }
  if (hand.phase === PHASE.DINGQUE) {
    if (hand.players.find(player => player.seat_index === seat)?.has_dingque) {
      return { status: '缺门已选', controls: [], clocks: [] }
    }
    return { status: '暗选缺门', controls: SUITS.map(suit => `缺${suit}`), clocks: hand.dingque_deadline ? ['剩余'] : [] }
  }
  if (hand.phase === PHASE.EXCHANGE) {
    if (hand.players.find(player => player.seat_index === seat)?.has_exchanged) {
      return { status: '已选好换出的牌', controls: [], clocks: [] }
    }
    return {
      status: `换三张 · 换给${EXCHANGE_DIRECTIONS[view.prehand?.exchange_direction] ?? ''}`,
      controls: ['确认换牌'],
      clocks: hand.exchange_deadline ? ['剩余'] : [],
    }
  }
  return {}
}

function expectationOf(view) {
  const { hand } = view
  const ready = view.seats.find(seat => seat.seat_index === view.my_seat)?.ready
  const diceActive = Boolean(!view.table_ended && view.prehand && view.prehand.hand_id !== hand.hand_id)
  const result = hand.phase === PHASE.ENDED && !diceActive && (view.table_ended || !ready)
  const showHand = !diceActive && (hand.phase !== PHASE.ENDED || result)
  const viewerSeat = view.my_seat >= 0 ? view.my_seat : view.spectator_seat_index ?? 0
  const shownWins = showHand ? hand.wins ?? [] : []
  const settlementAt = seat => hand.settlement?.entries.find(entry => entry.seat_index === seat)

  return {
    viewerSeat,
    table: true,
    result,
    handCount: showHand && !result ? (hand.my_tiles ?? []).length : 0,
    rivers: seats.map(seat => showHand && !result && [PHASE.PLAYING, PHASE.CLAIMING].includes(hand.phase)
      ? hand.discards?.[seat]?.length ?? 0
      : 0),
    melds: seats.map(seat => showHand ? hand.players[seat].melds?.length ?? 0 : 0),
    wins: shownWins.map(win => win.seat),
    winFaces: seats.map(seat => {
      const win = shownWins.find(entry => entry.seat === seat)
      return !result && win ? tileKey(win.tile) : null
    }),
    actingSeat: showHand && hand.phase === PHASE.PLAYING ? hand.acting_seat : undefined,
    settlementReason: result ? REASONS[hand.settlement?.reason] ?? '本手结束' : undefined,
    waitingFaces: seats.map(seat => result && !hand.players[seat].is_won
      ? (settlementAt(seat)?.tings ?? []).map(tileKey)
      : []),
    reveals: seats.map(seat => result ? hand.players[seat].revealed_tiles?.length ?? 0 : 0),
    fans: seats.map(seat => {
      if (!result || !hand.players[seat].is_won) return []
      const fans = settlementAt(seat)?.fans ?? shownWins.find(win => win.seat === seat)?.fans ?? []
      return fans.map(fan => `${fanName(fan.name)} ${fan.fan} 番`)
    }),
    ...turnExpectation(view),
  }
}

assert.ok(corpus.length, 'Replay corpus is nonempty')
assert.equal(new Set(corpus.map(({ name }) => name)).size, corpus.length, 'Replay scene names are unique')
export const replayScenes = corpus.map(scene => {
  validateProjection(scene)
  return { ...scene, expectation: expectationOf(scene.view) }
})

// Playwright serializes the installer into the browser. Keep it self-contained.
export function installReplayFixture({ name, view, expectation }) {
  const snapshot = structuredClone(view)
  const now = Math.floor(Date.now() / 1000)
  const offset = now - snapshot.server_time
  for (const [owner, keys] of [
    [snapshot.prehand, ['deadline']],
    [snapshot.hand, ['deadline', 'dingque_deadline', 'exchange_deadline', 'turn_options_deadline']],
    [snapshot.hand.claim_window, ['deadline']],
  ]) {
    for (const key of keys) {
      if (owner?.[key] > 0) owner[key] += offset
    }
  }
  snapshot.server_time = now
  const seated = snapshot.my_seat >= 0
  const own = snapshot.seats.find(seat => seat.seat_index === snapshot.my_seat)
  localStorage.setItem('mahjong-session', JSON.stringify({
    token: 'qa-replay-token', userId: own?.user_id ?? 999, nickname: own?.nickname ?? '观战者', avatar: own?.avatar ?? '0',
  }))
  const requests = []
  const commands = []
  let entered = false
  const getView = (inside = entered || seated) => inside ? { ...snapshot, server_time: Math.floor(Date.now() / 1000) } : {
    seq: snapshot.seq, table_id: '', my_seat: -1, seats: [], events: [], server_time: Math.floor(Date.now() / 1000),
  }
  window.__mahjongFixture = { name, snapshot, expectation, requests, commands, getView }
  const nativeFetch = window.fetch.bind(window)
  window.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url, document.baseURI)
    if (!url.pathname.startsWith('/api/')) return nativeFetch(input, options)
    requests.push({ path: url.pathname, search: url.search })

    let payload
    switch (url.pathname) {
      case '/api/view':
        if (url.searchParams.has('tableId')) entered = true
        payload = { view: getView() }
        break
      case '/api/me/avatar':
        payload = { avatar: own?.avatar ?? '0' }
        break
      case '/api/commands':
        commands.push(JSON.parse(options.body))
        payload = { result: { view: getView() } }
        break
      case '/api/tables':
        payload = { tables: [{
          table_id: snapshot.table_id, phase: snapshot.phase, joinable: false,
          seat_count: snapshot.seats.filter(seat => seat.status === 1).length,
          players: snapshot.seats.filter(seat => seat.status === 1),
        }] }
        break
      case '/api/leaderboard':
        payload = { entries: [] }
        break
      case '/api/ledger':
        payload = { resource: snapshot.my_coins ?? 0 }
        break
      case '/api/settlements':
        payload = { settlements: [] }
        break
      default:
        return Response.json({ base_resp: { code: 10004, message: url.pathname } }, { status: 404 })
    }
    return Response.json({ base_resp: { code: 0 }, ...payload })
  }
}
