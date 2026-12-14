export const fixtureScenes = [
  { name: 'waiting-for-fourth', stage: '等候入座' },
  { name: 'last-ready-player', stage: '准备开局' },
  { name: 'dealer-dice-tie', stage: '掷骰定庄' },
  { name: 'direction-reroll', stage: '掷骰定方向' },
  { name: 'direction-animation', stage: '骰子结果动画' },
  { name: 'dealing-handoff', stage: '准备发牌' },
  { name: 'exchange-available', stage: '换三张' },
  { name: 'exchange-waiting', stage: '换牌已确认' },
  { name: 'dingque-received', stage: '换入牌与定缺' },
  { name: 'dingque-waiting', stage: '缺门已选' },
  { name: 'dual-clock-turn', stage: '自摸与多组暗杠' },
  { name: 'last-wall-turn', stage: '最后一张摸打' },
  { name: 'claim-all-options', stage: '碰杠胡等待响应' },
  { name: 'rob-kong', stage: '抢杠胡' },
  { name: 'claim-answered', stage: '已响应等待其他玩家' },
  { name: 'one-early-winner', stage: '一家先胡' },
  { name: 'early-winners-heavy', stage: '两家早胡' },
  { name: 'early-winners-extreme', stage: '两家早胡', layoutStress: true },
  { name: 'observer-after-two-wins', stage: '观战切换视角' },
  { name: 'settlement-heavy-fans', stage: '全桌亮牌', layoutStress: true },
  { name: 'settlement-three-wins', stage: '三家胡牌结算' },
  { name: 'next-hand-waiting', stage: '下一手已准备' },
  { name: 'closing-table', stage: '等待结算保存' },
  { name: 'closed-table', stage: '收桌后结算' },
]

// Playwright serializes this function into the browser before the app boots.
export function installMahjongFixture(scene) {
  const name = typeof scene === 'string' ? scene : scene.name
  const observer = name === 'observer-after-two-wins'
  const now = Math.floor(Date.now() / 1000)
  const tableId = 'QA-PORTRAIT'
  const handId = 'H-PORTRAIT'
  const tile = (suit, rank) => ({ suit, rank })
  const keyOf = face => face.suit * 10 + face.rank
  const copyOf = (face, count) => Array.from({ length: count }, () => ({ ...face }))
  const run = (suit, from, length = 3) => Array.from({ length }, (_, index) => tile(suit, from + index))
  const meld = (kind, suit, rank, from = -1) => ({
    kind, from_seat: from, tiles: copyOf(tile(suit, rank), kind === 1 ? 3 : 4),
  })
  const waiting = name === 'waiting-for-fourth' || name === 'last-ready-player'
  const diceStage = {
    'dealer-dice-tie': 1, 'direction-reroll': 2, 'direction-animation': 2, 'dealing-handoff': 3,
  }[name]
  const exchanging = name === 'exchange-available' || name === 'exchange-waiting'
  const dingqueStage = name === 'dingque-received' || name === 'dingque-waiting'
  const claiming = ['claim-all-options', 'rob-kong', 'claim-answered'].includes(name)
  const manyLabels = name === 'settlement-heavy-fans'
  const settled = manyLabels || ['settlement-three-wins', 'next-hand-waiting', 'closed-table'].includes(name)
  const phase = settled ? 4 : waiting || diceStage ? 0 : exchanging ? 5 : dingqueStage ? 1 : claiming ? 3 : 2
  const countAllRivers = name === 'last-wall-turn'
  const firstWinner = name === 'one-early-winner'
  const twoEarlyWinners = name.startsWith('early-winners-') || observer
  const forceOversizedRivers = name === 'early-winners-extreme'
  const winningSeats = firstWinner ? [2] : twoEarlyWinners ? [0, 3] : manyLabels ? [0, 1] : settled ? [0, 1, 2] : []
  const continuingSeats = [0, 1, 2, 3].filter(seat => !winningSeats.includes(seat))
  const acting = settled || waiting || diceStage ? -1 : twoEarlyWinners || firstWinner ? 1 : claiming ? 3 : 0
  const melds = manyLabels ? [
    [meld(3, 1, 1), meld(2, 1, 9, 1), meld(4, 2, 2, 2), meld(1, 2, 8, 3)],
    [meld(2, 1, 2, 0), meld(3, 3, 9), meld(4, 3, 4, 2)],
    [meld(3, 2, 3), meld(1, 2, 7, 1)],
    [],
  ] : twoEarlyWinners ? [
    [],
    [meld(2, 3, 1, 2), meld(1, 3, 2, 2), meld(4, 3, 3, 2), meld(1, 2, 1, 2)],
    [meld(3, 3, 6), meld(1, 3, 7, 1), meld(4, 3, 8, 1), meld(1, 1, 9, 1)],
    [],
  ] : name === 'rob-kong' ? [[], [], [], [meld(1, 1, 6, 1)]] : [[], [], [], []]
  const concealed = [[], [], [], []]
  const pool = Array.from({ length: 108 }, (_, index) => tile(
    Math.floor(index / 36) + 1,
    Math.floor(index / 4) % 9 + 1,
  ))
  let seed = 0x31b19d
  for (let index = pool.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const other = seed % (index + 1)
    ;[pool[index], pool[other]] = [pool[other], pool[index]]
  }
  function take(face) {
    const index = pool.findIndex(candidate => keyOf(candidate) === keyOf(face))
    if (index === -1) throw new Error(`Too many copies of tile ${keyOf(face)} in ${name}`)
    return pool.splice(index, 1)[0]
  }
  for (const group of melds.flat()) group.tiles.forEach(take)
  const winningCards = manyLabels ? [copyOf(tile(2, 6), 2), [...run(3, 5), tile(3, 8)]]
    : winningSeats.map((_, index) => {
      const suit = firstWinner ? 3 : index + 1
      return [...run(suit, 1, 9), ...run(suit, 2), ...copyOf(tile(suit, 5), 2)]
    })
  winningSeats.forEach((seat, index) => { concealed[seat] = winningCards[index].map(take) })
  const sharedWin = manyLabels ? take(tile(3, 8)) : null
  const dingque = manyLabels ? [3, 2, 1, 3] : [3, 1, 2, 1]
  for (const [index, seat] of winningSeats.entries()) {
    if (!manyLabels) dingque[seat] = winningCards[index][0].suit % 3 + 1
  }
  const contestedFace = claiming ? tile(1, 6) : null
  const isRobKong = name === 'rob-kong'
  const claimedDiscard = claiming && !isRobKong ? take(contestedFace) : null
  const optionTiles = [tile(1, 2), tile(1, 3), tile(1, 4)]
  const exchangeTiles = run(1, 1)
  const receivedTiles = run(2, 4)
  const southScriptedTiles = name === 'dual-clock-turn'
    ? [...optionTiles.flatMap(face => copyOf(face, 4)), ...copyOf(tile(1, 7), 2)]
    : claiming ? [
        ...run(1, 1), ...run(1, 1), ...copyOf(tile(1, 9), 2), tile(1, 5), tile(1, 7),
        ...(isRobKong ? run(1, 2) : copyOf(contestedFace, 3)),
      ] : exchanging || dingqueStage ? [...exchangeTiles, ...receivedTiles] : []
  for (const seat of continuingSeats) {
    if (!phase) break
    const handSize = (seat === acting && !claiming ? 14 : 13) - 3 * melds[seat].length
    if (seat === 0) concealed[seat].push(...southScriptedTiles.map(take))
    if (seat === 3 && isRobKong) concealed[seat].push(take(contestedFace))
    if (pool.filter(face => face.suit !== dingque[seat]).length < handSize - concealed[seat].length) {
      const remaining = [1, 2, 3].map(suit => pool.filter(face => face.suit === suit).length)
      dingque[seat] = remaining.indexOf(Math.min(...remaining)) + 1
    }
    while (concealed[seat].length < handSize) {
      const allowed = pool.findIndex(face => face.suit !== dingque[seat])
      if (allowed === -1) throw new Error(`Fixture ran out of tiles for seat ${seat}`)
      concealed[seat].push(pool.splice(allowed, 1)[0])
    }
  }
  const riverCounts = manyLabels ? [1, 1, Math.floor((pool.length - 2) / 2), Math.ceil((pool.length - 2) / 2)]
    : settled ? [4, 4, 5, 5]
    : twoEarlyWinners ? [1, 23, 24, 1]
    : firstWinner ? [17, 17, 1, 17]
    : countAllRivers ? [14, 14, 14, 13]
    : claiming || name === 'dual-clock-turn' ? [11, 12, 12, 12]
    : [0, 0, 0, 0]
  const discards = riverCounts.map((count, index) => (
    index === 3 && claimedDiscard ? [...pool.splice(0, count - 1), claimedDiscard] : pool.splice(0, count)
  ))
  if (discards.some((river, seat) => river.length !== riverCounts[seat])) {
    throw new Error(`Fixture exceeds the physical wall: ${name}`)
  }
  const physicalTileCount = concealed.flat().length + melds.flat().reduce((sum, group) => sum + group.tiles.length, 0)
    + discards.flat().length + pool.length + Number(Boolean(sharedWin))
  if (physicalTileCount !== 108) throw new Error(`Fixture does not conserve the 108 tiles: ${name}`)

  // The balanced rivers above conserve the deck. Extra copies only exercise layout.
  if (forceOversizedRivers) {
    for (const [seat, extent] of [[1, 29], [2, 28]]) {
      discards[seat].push(...discards[seat].slice(0, extent - discards[seat].length))
    }
  }

  // Repeated and intentionally long labels stress wrapping, not fan calculation.
  const manyFans = [
    { name: '清一色', fan: 3 },
    { name: '碰碰胡', fan: 2 },
    { name: '金钩钓', fan: 1 },
    { name: '杠上花', fan: 1 },
    { name: '海底捞月', fan: 1 },
    { name: '断幺九', fan: 1 },
    { name: '根', fan: 4 },
    { name: '极长番型标签用于验证结算换行展示', fan: 8 },
  ]
  const wins = winningSeats.map((seat, index) => {
    const fans = manyLabels ? (index ? [...manyFans].reverse() : manyFans) : [{ name: '清一色', fan: 3 }]
    return {
      seat, from_seat: manyLabels && index ? 3 : -1, tile: manyLabels && index ? sharedWin : concealed[seat].at(-1),
      self_draw: !manyLabels || !index, after_kong: false, rob_kong: false, last_tile: false,
      fans, fan_total: fans.reduce((sum, fan) => sum + fan.fan, 0), multiplier: 16,
      payers: continuingSeats,
    }
  })

  const seats = ['小雷', '阿哲', '阿青', '小北'].map((nickname, seat_index) => ({
    nickname, seat_index, avatar: String([2, 6, 1, 0][seat_index]), user_id: 100 + seat_index,
    status: 1, is_bot: seat_index !== 0, ready: waiting && seat_index !== 0,
    has_dingque: phase >= 2 && !exchanging || name === 'dingque-waiting' && seat_index === 0,
    dingque_suit: dingque[seat_index],
    session_delta: [-21, 27, -16, 10][seat_index],
  }))
  if (name === 'waiting-for-fourth') seats[3] = { seat_index: 3, status: 0 }
  const players = seats.map((seat, index) => ({
    ...seat, has_exchanged: !exchanging || (name === 'exchange-waiting' ? index !== 3 : index === 1 || index === 2),
    is_dealer: index === 0, is_acting: index === acting,
    is_won: winningSeats.includes(index), tile_count: concealed[index].length, melds: melds[index],
    revealed_tiles: settled ? [...concealed[index], ...(index === 1 && sharedWin ? [sharedWin] : [])] : [],
  }))
  const scoreDelta = [32, 40, -46, -26]
  const settlement = settled ? {
    hand_id: handId,
    reason: manyLabels ? 1 : name === 'closed-table' ? 2 : 3,
    entries: players.map((player, seat) => ({
      seat_index: seat, user_id: player.user_id, delta_coins: scoreDelta[seat],
      won: player.is_won, fan_total: wins.find(win => win.seat === seat)?.fan_total ?? 0,
      fans: wins.find(win => win.seat === seat)?.fans ?? [],
      ting_fan_total: manyLabels && seat === 3 ? 4 : 0,
      tings: manyLabels && seat === 3 ? [tile(1, 4), tile(2, 5), tile(1, 6), tile(1, 7), tile(2, 8), tile(2, 9)] : [],
      hua_zhu: manyLabels && seat === 2,
      items: player.is_won ? [{ kind: 5, amount: scoreDelta[seat], counterparty_seat: 2 }] : [],
    })),
  } : null

  let readyForNext = name === 'next-hand-waiting'
  let perspective = 0
  let roomEntered = false
  let roomClosed = false
  const requests = []
  const commands = []
  const lastSeat = claiming ? 3 : continuingSeats.at(-1)
  const lastFace = discards[lastSeat].at(-1)
  const ownOnTurn = phase === 2 && acting === 0
  const dualClock = name === 'dual-clock-turn'
  const turnOptions = dualClock ? [
    { kind: 3, tile: concealed[0].at(-1), from_seat: 0 },
    ...optionTiles.map(face => ({ kind: 5, tile: face, from_seat: 0 })),
  ] : []
  const claimKinds = isRobKong ? [3] : [1, 2, 3]
  const claim = claiming ? {
    hand_id: handId, window_id: 'C-PORTRAIT', from_seat: 3, tile: contestedFace, turn_seq: 58,
    deadline: now + 48, responded: name === 'claim-answered', rob_kong: isRobKong,
    options: claimKinds.map(kind => ({ kind, tile: contestedFace, from_seat: 3, fan_total: kind === 3 ? 4 : 0 })),
  } : null
  const prehand = exchanging ? { hand_id: handId, stage: 3, exchange_direction: 1, rolls: [] }
    : diceStage ? {
        hand_id: handId, stage: diceStage, dealer_seat: diceStage === 1 ? -1 : 0, rolling_seat: 0,
        round: 4, deadline: now + 68, exchange_direction: diceStage === 3 ? 2 : undefined,
        animation_remaining_ms: name === 'direction-animation' ? 1200 : 0,
        rolls: diceStage === 1 ? seats.map((seat, index) => ({
          seat_index: seat.seat_index, stage: 1, dice: index < 2 ? [6, 6] : [6, 5],
        })) : [{ seat_index: 0, stage: 2, dice: name === 'direction-reroll' ? [4, 5] : [6, 6] }],
      } : null
  const hint = name === 'exchange-available' ? { task: 4, tiles: exchangeTiles }
    : name === 'dingque-received' ? { task: 1, suit: 1 }
    : dualClock ? { task: 2, tile: concealed[0].at(-1), claim_kind: 3 }
    : claim && !claim.responded ? { task: 3, tile: contestedFace, claim_kind: 3, window_id: claim.window_id }
    : ownOnTurn ? { task: 2, tile: concealed[0].at(-1) } : null
  const dingqueLabels = ['万', '条', '筒'].map((suit, index) => {
    const count = concealed[0].filter(face => face.suit === index + 1).length
    return `缺${suit} ${count} 张`
  })

  function getView(inside = !observer, closed = roomClosed) {
    if (!inside) return { seq: 110, table_id: '', my_seat: -1, seats: [], events: [], server_time: now, my_coins: 900 }
    const publicWins = wins.map(win => settled || win.seat === 0 ? win : {
      ...win, fan_total: 0, multiplier: 0, fans: [], payers: [],
    })
    return {
      seq: 110 + commands.length, next_command_seq: 1 + commands.length, server_time: Math.floor(Date.now() / 1000),
      table_id: tableId, status: 1, phase, host_seat: 0, host_user_id: 100,
      my_seat: observer ? -1 : 0, spectator_seat_index: observer ? perspective : undefined,
      table_ended: closed, table_closing: name === 'closing-table',
      config: { enable_bots: true }, my_coins: 900,
      events: [],
      seats: seats.map((seat, index) => index === 0 ? { ...seat, ready: readyForNext } : seat),
      prehand,
      hand: phase ? {
        hand_id: handId, phase, dealer_seat: 0, acting_seat: acting, deadline: ownOnTurn ? now + 85 : 0,
        exchange_deadline: exchanging ? now + 54 : 0, dingque_deadline: dingqueStage ? now + 54 : 0,
        wall_remaining: pool.length, discards,
        last_discard: lastFace ? { seat_index: lastSeat, tile: lastFace, turn_seq: 58 } : null,
        my_tiles: concealed[observer ? perspective : 0], my_drawn_tile: ownOnTurn ? concealed[0].at(-1) : null,
        my_received_tiles: dingqueStage ? receivedTiles : [],
        players, settlement, claim_window: claim, wins: publicWins,
        turn_options: turnOptions, turn_options_deadline: dualClock ? now + 31 : 0, action_hint: hint,
        scoreboard: players.map((player, index) => ({ seat_index: index, delta: settled ? scoreDelta[index] : index - 1 })),
      } : null,
    }
  }
  const stageExpected = {
    'waiting-for-fourth': { status: '准备开局', controls: ['准备'] },
    'last-ready-player': { status: '准备开局', controls: ['准备'], checks: [{ label: '准备', command: 3 }] },
    'dealer-dice-tie': {
      status: '并列重掷 · 第 4 轮', controls: ['按住掷骰'], clocks: ['剩余'],
      checks: [{ label: '掷骰子', command: 11, holdMs: 200, payload: { hand_id: handId } }],
    },
    'direction-reroll': { status: '庄家重掷', controls: ['按住掷骰'], clocks: ['剩余'] },
    'direction-animation': { status: '掷骰定换牌方向', controls: [], clocks: [] },
    'dealing-handoff': { status: '准备发牌', controls: [], clocks: [] },
    'exchange-available': {
      status: '换三张 · 换给右家', controls: ['确认换牌'], clocks: ['剩余'], hint: '建议换出 1万、2万、3万',
      checks: [{ label: '确认换牌', command: 12, payload: { tiles: exchangeTiles } }],
    },
    'exchange-waiting': { status: '已选好换出的牌', controls: [], clocks: [] },
    'dingque-received': {
      status: '暗选缺门', controls: dingqueLabels, clocks: ['剩余'], hint: '建议缺万',
      checks: [{ label: dingqueLabels[0], command: 4, payload: { dingque_suit: 1 } }],
    },
    'dingque-waiting': { status: '缺门已选', controls: [], clocks: [] },
    'dual-clock-turn': {
      status: '轮到你', controls: ['过', '胡 · 自摸', '暗杠 2万', '暗杠 3万', '暗杠 4万'],
      clocks: ['鸣牌剩余', '出牌剩余'], hint: '建议自摸胡',
      checks: [{ label: '胡 · 自摸', command: 9, payload: { claim_kind: 3, tile: turnOptions[0]?.tile } }],
    },
    'last-wall-turn': { status: '轮到你', controls: [], clocks: ['出牌剩余'] },
    'claim-all-options': {
      status: '请选择鸣牌', controls: ['过', '碰 6万', '杠 6万', '胡 6万'], clocks: ['鸣牌剩余'],
      checks: [{ label: '胡 6万', command: 9, payload: { claim_kind: 3, window_id: 'C-PORTRAIT' } }],
    },
    'rob-kong': {
      status: '可以抢杠胡', controls: ['过', '胡 6万'], clocks: ['鸣牌剩余'],
      checks: [{ label: '过', command: 10, payload: { window_id: 'C-PORTRAIT' } }],
    },
    'claim-answered': { status: '对局中', controls: [], clocks: [] },
    'observer-after-two-wins': { status: '正在观战', controls: [], clocks: [] },
    'next-hand-waiting': { status: '已准备', controls: ['查看结算', '已准备'], clocks: [] },
    'closing-table': { status: '正在收桌', controls: [], clocks: [] },
    'closed-table': { status: '牌桌已关闭', controls: [], clocks: [] },
    'settlement-heavy-fans': { checks: [{ label: '开始下一手', command: 3 }] },
  }[name]
  const showingResult = settled && !readyForNext
  const visiblePlayers = phase > 0 && (!settled || showingResult)
  const expectation = {
    table: true, result: showingResult, observer, viewerSeat: 0,
    handCount: visiblePlayers && !settled ? concealed[0].length : 0,
    rivers: phase >= 2 && phase <= 3 ? discards.map(river => river.length) : undefined,
    reveals: visiblePlayers || !settled ? players.map(player => showingResult ? player.revealed_tiles.length : 0) : undefined,
    melds: melds.map(groups => visiblePlayers ? groups.length : 0),
    wins: visiblePlayers ? winningSeats : [], fans: players.map((_, seat) => showingResult
      ? (wins.find(win => win.seat === seat)?.fans ?? []).map(fan => `${fan.name} ${fan.fan} 番`)
      : []),
    controls: showingResult ? ['开始下一手'] : [],
    status: showingResult ? '本手结算' : '等待 阿哲 出牌', clocks: [],
    layoutStress: manyLabels || forceOversizedRivers, ...stageExpected,
  }
  localStorage.setItem('mahjong-session', JSON.stringify({ token: 'qa-token', userId: observer ? 999 : 100, nickname: '小雷', avatar: 2 }))
  window.__mahjongFixture = { name, snapshot: getView(true, name === 'closed-table'), expectation, requests, commands, getView }
  const nativeFetch = window.fetch.bind(window)
  window.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url, document.baseURI)
    if (!url.pathname.startsWith('/api/')) return nativeFetch(input, options)

    requests.push({ path: url.pathname, search: url.search })
    let payload
    switch (url.pathname) {
      case '/api/view':
        if (observer && url.searchParams.has('spectatorSeat') && url.searchParams.get('spectatorSeat') !== 'auto') {
          perspective = Number(url.searchParams.get('spectatorSeat'))
        }
        if (name === 'closed-table' && url.searchParams.has('tableId')) {
          // Enter the open table first, then announce closure on the next poll.
          roomClosed = roomEntered
          roomEntered = true
        }
        payload = { view: getView(!observer || url.searchParams.has('tableId')) }
        break
      case '/api/me/avatar':
        payload = { avatar: 2 }
        break
      case '/api/commands': {
        const command = JSON.parse(options.body)
        commands.push(command)
        if (command.kind === 3) readyForNext = true
        payload = { result: { view: getView() } }
        break
      }
      case '/api/tables':
        payload = { tables: [{
          table_id: tableId, phase, joinable: false,
          seat_count: seats.filter(seat => seat.status === 1).length,
          players: seats.filter(seat => seat.status === 1),
        }] }
        break
      case '/api/leaderboard':
        payload = { entries: [] }
        break
      case '/api/ledger':
        payload = { resource: 900 }
        break
      case '/api/settlements':
        payload = { settlements: [] }
        break
      case '/api/system-bots':
        payload = { bots: [] }
        break
      default:
        return Response.json({ base_resp: { code: 10004, message: url.pathname } }, { status: 404 })
    }
    return Response.json({ base_resp: { code: 0 }, ...payload })
  }
}
