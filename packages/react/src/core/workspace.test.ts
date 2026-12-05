import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseDocument,
  roundTrips,
  emptyWorkspace,
  normalize,
  originOf,
  WINDOW_MIN,
  type Box,
  type Item,
  type Workspace,
} from './document.ts'
import { front, validAction, type WorkspaceAction as Action } from './workspace.ts'
import { reduce } from './test-ids.ts'

const books: Item = { address: 'http://127.0.0.1:8311/books' }
const goals: Item = { address: 'http://127.0.0.1:8311/goals' }
const site: Item = { address: 'https://example.com/' }
const viewport = { w: 1512, h: 945 }
const open = (
  item: Item,
  mode: 'window' | 'card' = 'window',
  extra: Partial<Extract<Action, { type: 'open' }>> = {},
): Action => ({ type: 'open', item, mode, viewport, ...extra })
const run = (...actions: Action[]) => actions.reduce((ws, a) => reduce(ws, a), emptyWorkspace('w0'))

test('addresses differing by a closing slash and query order normalise equal', () => {
  assert.equal(normalize('http://A.example/x/?b=1&a=2'), normalize('http://a.example/x?a=2&b=1'))
  assert.equal(normalize('appearance/'), 'appearance')
  assert.notEqual(normalize('ui://get-time/mcp-app.html'), normalize('ui://budget/mcp-app.html'))
})

test('a non-URL address is its own origin, as it is', () => {
  assert.equal(originOf('appearance/'), 'appearance/')
  assert.equal(originOf('pane:one'), 'pane:one')
  assert.notEqual(originOf('pane:one'), originOf('pane:two'))
  assert.equal(normalize('http://a.example/x#p1') === normalize('http://a.example/x#p2'), false)
  assert.equal(originOf('http://127.0.0.1:8311/books'), 'http://127.0.0.1:8311')
})

test('opening the same origin twice gives one window, moved to the front at the new address', () => {
  const ws = run(open(books), open(site), open(goals))
  assert.equal(ws.open.length, 2)
  assert.equal(ws.open.at(-1)!.item.address, goals.address)
  assert.equal(front(ws)!.item.address, goals.address)
})

test('one card per address; another address of the same origin is a second card', () => {
  const ws = run(open(books, 'card'), open(books, 'card'), open(goals, 'card'))
  assert.equal(ws.open.length, 2)
  assert.deepEqual(ws.open[0].cells, { desktop: { w: 4, h: 3 } })
  assert.notEqual(ws.open[0].id, ws.open[1].id)
})

test('a card that navigated to another address is found there, and its id stays', () => {
  let ws = run(open(books, 'card'))
  const id = ws.open[0].id
  ws = reduce(ws, { type: 'navigated', id, address: goals.address })
  ws = reduce(ws, { type: 'open', item: goals, mode: 'card', viewport })
  assert.equal(ws.open.length, 1)
  assert.equal(ws.open[0].id, id)
})

test('cards stay under every window in depth order', () => {
  let ws = run(open(books), open(site, 'card'))
  assert.deepEqual(
    ws.open.map((o) => o.mode),
    ['card', 'window'],
  )
  ws = reduce(ws, { type: 'focus', id: ws.open[0].id })
  assert.deepEqual(
    ws.open.map((o) => o.mode),
    ['card', 'window'],
  )
  assert.equal(front(ws)!.item, books)
})

test('focus moves to the end; minimise then focus restores', () => {
  let ws = run(open(books), open(site))
  ws = reduce(ws, { type: 'focus', id: ws.open[0].id })
  assert.equal(ws.open.at(-1)!.item, books)
  ws = reduce(ws, { type: 'minimise', id: ws.open.at(-1)!.id })
  assert.equal(front(ws)!.item, site)
  ws = reduce(ws, { type: 'focus', id: ws.open.at(-1)!.id })
  assert.equal(ws.open.at(-1)!.minimised, false)
})

test('a zoomed window sized is out of its zoom at the box given', () => {
  const zoomed = reduce(run(open(books)), { type: 'zoom', id: 'window:1' })
  assert.equal(zoomed.open[0].zoomed, true)
  const box = { x: 30, y: 40, w: 500, h: 400 }
  const sized = reduce(zoomed, { type: 'size', id: 'window:1', box })
  assert.equal(sized.open[0].zoomed, false)
  assert.deepEqual(sized.open[0].box, box)
})

test('navigated changes the address and nothing else; the same address returns the same object', () => {
  const ws = run(open(books))
  const same = reduce(ws, { type: 'navigated', id: ws.open[0].id, address: 'http://127.0.0.1:8311/books/' })
  assert.equal(same, ws)
  const moved = reduce(ws, { type: 'navigated', id: ws.open[0].id, address: goals.address })
  assert.equal(moved.open[0].item.address, goals.address)
  assert.equal(moved.open[0].box, ws.open[0].box)
})

test('an action that changes nothing returns the same workspace', () => {
  const ws = run(open(books))
  const id = ws.open[0].id
  assert.equal(reduce(ws, { type: 'focus', id }), ws)
  assert.equal(reduce(ws, open(books)), ws)
  assert.equal(reduce(ws, { type: 'size', id, box: ws.open[0].box! }), ws)
  const card = reduce(ws, open(site, 'card'))
  assert.equal(reduce(card, open(site, 'card')), card)
  const place: Action = { type: 'placeCard', id: card.open[0].id, bp: 'desktop', cell: { x: 0, y: 0, w: 4, h: 3 } }
  const placed = reduce(card, place)
  assert.notEqual(placed, card)
  assert.equal(reduce(placed, place), placed)
  assert.equal(reduce(ws, { type: 'close', id: 'nothing' }), ws)
  assert.equal(reduce(ws, { type: 'removeIcon', id: 'x' }), ws)
})

test('icons: one per entry and address, each with its id, placed per screen size and removed by it', () => {
  let ws = run(
    { type: 'addIcon', item: books, id: 'a' },
    { type: 'addIcon', item: { ...books, address: 'http://127.0.0.1:8311/books/' }, id: 'b' },
    { type: 'addIcon', item: books, entry: 'shelf', id: 'c' },
  )
  assert.deepEqual(ws.icons.map((i) => i.id), ['a', 'c'])
  assert.equal(reduce(ws, { type: 'addIcon', item: goals, id: 'a' }), ws) // an id here already: no second icon of it
  ws = reduce(ws, { type: 'placeIcon', id: 'a', bp: 'phone', cell: { x: 1, y: 2, w: 1, h: 1 } })
  assert.deepEqual(ws.icons[0].cells, { phone: { x: 1, y: 2, w: 1, h: 1 } })
  assert.deepEqual(reduce(ws, { type: 'removeIcon', id: 'a' }).icons.map((i) => i.id), ['c'])
})

test('float takes a window out of the arrangement at its own box or the one given, and back; the same float changes nothing', () => {
  let w = run(open(books), open(site))
  const id = w.open[0].id
  w = reduce(w, { type: 'float', id, floating: true })
  assert.equal(w.open[0].floating, true)
  assert.equal(reduce(w, { type: 'float', id, floating: true }), w)
  const box = { x: 40, y: 50, w: 600, h: 400 }
  w = reduce(w, { type: 'float', id, floating: true, box })
  assert.deepEqual(w.open[0].box, box)
  w = reduce(reduce(w, { type: 'zoom', id }), { type: 'float', id, floating: false })
  assert.equal(w.open[0].floating, undefined)
  assert.equal(w.open[0].zoomed, false)
})

// Six windows of six origins opened on a screen of the size given, as boxes.
const six = (w: number, h: number) =>
  Array.from({ length: 6 }, (_, i) =>
    open({ address: `https://${i}.example` }, 'window', { viewport: { w, h } }),
  )
    .reduce((ws, a) => reduce(ws, a), emptyWorkspace('w0'))
    .open.map((o) => o.box!)
const holds = (ws: Workspace) => parseDocument({ skin: {}, workspaces: [ws] }).dropped.map((f) => f.says)

test('new windows step down and right clear of the dock, as they did, where the screen has room', () => {
  const boxes = six(1512, 945)
  assert.deepEqual(
    boxes.map((b) => b.y),
    [48, 74, 100, 126, 152, 178],
  )
  assert.deepEqual(
    boxes.map((b) => b.x - boxes[0].x),
    [0, 30, 60, 90, 120, 150],
  )
  assert.deepEqual(boxes[0], { x: 152, y: 48, w: 1089, h: 743 })
  assert.ok(boxes.every((b) => b.y + b.h <= 945 - 100))
})

test('a new window is never smaller than a window may be made: risen clear of the dock on a short screen, past it on a shorter one', () => {
  const short = six(1512, 500)
  assert.ok(
    short.every((b) => b.h >= WINDOW_MIN.h && b.y >= 48 && b.y + b.h <= 400),
    JSON.stringify(short),
  )
  for (const [w, h] of [
    [1512, 300],
    [390, 140],
    [0, 0],
  ]) {
    const boxes = six(w, h)
    assert.ok(
      boxes.every((b) => b.w >= WINDOW_MIN.w && b.h >= WINDOW_MIN.h && b.y === 48),
      `${w}x${h}: ${JSON.stringify(boxes)}`,
    )
  }
  assert.deepEqual(holds(run(open(books, 'window', { viewport: { w: 0, h: 0 } }))), [])
})

// Whether the document may hold the workspace: what the store's every write is checked by.
const holdable = (ws: Workspace) => roundTrips({ skin: {}, workspaces: [ws] }, 0)

test('a box the document may not hold is no write; one given to open is left out, the window placed', () => {
  const ws = run(open(books), open(site)),
    [a] = ws.open.map((o) => o.id),
    box = ws.open[0].box!
  for (const bad of [
    { ...box, h: 0 },
    { ...box, w: -5 },
    { ...box, x: NaN },
    { ...box, y: Infinity },
  ]) {
    assert.equal(holdable(reduce(ws, { type: 'size', id: a, box: bad })), false, JSON.stringify(bad))
    assert.equal(holdable(reduce(ws, { type: 'float', id: a, floating: true, box: bad })), false, JSON.stringify(bad))
  }
  const placed = reduce(ws, open(goals, 'window', { box: { w: 0, h: 600 } }))
  assert.deepEqual(placed.open.at(-1)!.box, box)
  assert.deepEqual(
    run(open(site), open(books, 'window', { box: { x: 5, y: 5, w: 600, h: -1 } })).open[1].box,
    run(open(site), open(books)).open[1].box,
  )
})

test('a box a host gives with a field left out or holding undefined is no write; a screen whose size is no number has none', () => {
  const ws = run(open(books)),
    id = ws.open[0].id,
    { x, y, w } = ws.open[0].box!
  const partial = { x, y, w } as Box,
    holes = { x, y, w, h: undefined } as unknown as Box
  for (const box of [partial, holes]) {
    assert.equal(holdable(reduce(ws, { type: 'size', id, box })), false)
    assert.equal(holdable(reduce(ws, { type: 'float', id, floating: true, box })), false)
  }
  assert.deepEqual(run(open(site, 'window', { box: { w: undefined } })).open[0].box, run(open(site)).open[0].box)
  const nan = run(open(site, 'window', { viewport: { w: NaN, h: Infinity } }))
  assert.deepEqual(nan.open[0].box, run(open(site, 'window', { viewport: { w: 0, h: 0 } })).open[0].box)
  assert.deepEqual(holds(nan), [])
})

test('a window with no box is given one by a size', () => {
  const ws: Workspace = {
    ...emptyWorkspace('w0'),
    open: [{ id: 'window:1', item: books, mode: 'window', minimised: false }],
  }
  const sized = reduce(ws, { type: 'size', id: 'window:1', box: { x: 10, y: 20, w: 500, h: 300 } })
  assert.deepEqual(sized.open[0].box, { x: 10, y: 20, w: 500, h: 300 })
  assert.deepEqual(holds(sized), [])
  const opened = reduce(ws, open(books, 'window', { box: { w: 700 } }))
  assert.equal(opened.open[0].box!.w, 700)
  assert.deepEqual(holds(opened), [])
})

test('placing an icon in its saved cell preserves the workspace and the other layout', () => {
  const cell = { x: 1, y: 2, w: 1, h: 1 }
  const ws = run({ type: 'addIcon', item: books, id: 'a' }, { type: 'placeIcon', id: 'a', bp: 'desktop', cell })
  assert.equal(reduce(ws, { type: 'placeIcon', id: 'a', bp: 'desktop', cell: { ...cell } }), ws)
  const phone = reduce(ws, { type: 'placeIcon', id: 'a', bp: 'phone', cell })
  assert.deepEqual(phone.icons[0].cells, { desktop: cell, phone: cell })
})

test('explicit new windows stay separate and a closed window restores with its id, state and placement', () => {
  const browser = { address: 'browser' }
  let ws = run(open(browser), open(browser, 'window', { newWindow: true }))
  assert.equal(ws.open.length, 2)
  const first = ws.open[0].id,
    second = ws.open[1].id,
    state = { tabs: [{ id: 'a', url: 'https://a.test/', title: 'A' }], active: 'a', closed: [] }
  ws = reduce(ws, { type: 'state', id: second, state })
  const box = ws.open[1].box
  ws = reduce(ws, { type: 'close', id: second })
  assert.equal(ws.open[0].id, first)
  ws = reduce(ws, { type: 'restore', item: browser })
  assert.equal(ws.open.length, 2)
  assert.deepEqual(ws.open[1].state, state)
  assert.deepEqual(ws.open[1].box, box)
  assert.equal(ws.open[1].id, second) // the same window back, its id its own
  assert.equal(ws.closed?.length, 0)
  assert.deepEqual(parseDocument({ skin: {}, workspaces: [ws] }).dropped, [])
})

test('opening an app automatically restores all its previous windows exactly once', () => {
  let ws = run(open(books), open(goals, 'window', { newWindow: true }), open(site))
  const ids = ws.open.slice(0, 2).map((o) => o.id)
  ws = reduce(ws, { type: 'state', id: ids[0], state: { document: 'draft' }, title: 'My draft' })
  ws = reduce(ws, { type: 'quit', item: books })
  assert.deepEqual(
    ws.open.map((o) => o.item),
    [site],
  )
  assert.equal(ws.previous?.length, 2)
  ws = reduce(ws, open(books, 'window', { activate: true }))
  assert.equal(ws.open.length, 3)
  assert.deepEqual(ws.open.at(-2)!.state, { document: 'draft' })
  assert.equal(ws.open.at(-2)!.title, 'My draft')
  assert.equal(ws.open.at(-1)!.item.address, goals.address)
  assert.equal(new Set(ws.open.map((o) => o.id)).size, 3)
  assert.equal(reduce(ws, open(books, 'window', { activate: true })), ws)
  assert.equal(ws.previous?.length, 0)
  assert.equal(ws.closed?.length, 0)
  assert.equal(parseDocument({ skin: {}, workspaces: [ws] }).dropped.length, 0)
})

test('an explicit new window keeps previous state available for recovery', () => {
  let ws = run(open(books))
  ws = reduce(ws, { type: 'state', id: ws.open[0].id, state: { tabs: ['saved'] } })
  ws = reduce(ws, { type: 'close', id: ws.open[0].id })
  const previous = ws.previous
  ws = reduce(ws, open(books, 'window', { newWindow: true }))
  assert.deepEqual(ws.previous, previous)
  ws = reduce(ws, { type: 'close', id: ws.open[0].id })
  assert.deepEqual(ws.previous, previous)
  ws = reduce(ws, open(books, 'window', { newWindow: true }))
  ws = reduce(ws, { type: 'resume', item: books })
  assert.deepEqual(ws.open.at(-1)!.state, { tabs: ['saved'] })
})

test('reopening the last closed window automatically consumes its recovery copy', () => {
  let ws = run(open(books))
  ws = reduce(ws, { type: 'close', id: ws.open[0].id })
  ws = reduce(ws, open(books))
  assert.equal(ws.closed?.length, 0)
  assert.equal(ws.open.length, 1)
  assert.equal(ws.previous?.length, 0)
})

test('app activation preserves the latest window page and state; an explicit address still navigates', () => {
  const item = { address: 'https://app.test/' },
    viewport = { w: 1000, h: 800 }
  let ws = reduce(emptyWorkspace('w0'), { type: 'open', item, mode: 'window', viewport })
  const id = ws.open[0].id
  ws = reduce(ws, { type: 'navigated', id, address: 'https://app.test/books/42' })
  ws = reduce(ws, { type: 'state', id, state: { draft: 'unfinished' } })
  ws = reduce(ws, { type: 'minimise', id })
  ws = reduce(ws, { type: 'open', item, mode: 'window', activate: true, viewport })
  assert.equal(ws.open[0].item.address, 'https://app.test/books/42')
  assert.deepEqual(ws.open[0].state, { draft: 'unfinished' })
  assert.equal(ws.open[0].minimised, false)
  ws = reduce(ws, { type: 'open', item, mode: 'window', viewport })
  assert.equal(ws.open[0].item.address, item.address)
})

test('an explicit address is honored after automatically restoring a closed app', () => {
  const item = { address: 'https://app.test/books/42' }
  let ws = run(open(item))
  ws = reduce(ws, { type: 'state', id: ws.open[0].id, state: { draft: 'saved' } })
  ws = reduce(ws, { type: 'close', id: ws.open[0].id })
  const box = { x: 80, y: 100, w: 800, h: 600 }
  ws = reduce(ws, open({ ...item, address: 'https://app.test/books/99' }, 'window', { box }))
  assert.equal(ws.open.length, 1)
  assert.equal(ws.open[0].item.address, 'https://app.test/books/99')
  assert.deepEqual(ws.open[0].box, box)
  assert.equal(ws.previous?.length, 0)
})

test('minimise and zoom keep a window in its place; moved out or closed, its place stays, empty', () => {
  const ws = run(open(books), open(site)),
    [a, b] = ws.open
  const tiled = { ...ws, arrangement: [{ w: 2, rows: [{ id: 'p1', window: a.id }] }, { rows: [{ id: 'p2', window: b.id, h: 3 }, { id: 'p3' }] }] }
  assert.equal(reduce(tiled, { type: 'minimise', id: a.id }).arrangement, tiled.arrangement)
  assert.equal(reduce(tiled, { type: 'zoom', id: a.id }).arrangement, tiled.arrangement)
  const moved = reduce(tiled, { type: 'size', id: a.id, box: { x: 50, y: 70, w: 600, h: 400 } })
  assert.deepEqual(moved.arrangement?.[0], { w: 2, rows: [{ id: 'p1' }] })
  const closed = reduce(tiled, { type: 'close', id: b.id })
  assert.deepEqual(closed.arrangement?.[1], { rows: [{ id: 'p2', h: 3 }, { id: 'p3' }] })
  assert.equal(closed.open.length, 1)
  assert.deepEqual(parseDocument({ skin: {}, workspaces: [closed] }).dropped, [])
})

test('a window placed by a box leaves its place; opened again where it is, it keeps it', () => {
  const ws = { ...run(open(books)), arrangement: [{ rows: [{ id: 'p1', window: 'window:1' }] }, { rows: [{ id: 'p2' }] }] }
  assert.equal(reduce(ws, open(books)).arrangement, ws.arrangement)
  const given = reduce(ws, open(books, 'window', { box: { x: 100, y: 100, w: 500, h: 350 } }))
  assert.deepEqual(given.arrangement?.[0].rows, [{ id: 'p1' }])
  const same = reduce(ws, open(books, 'window', { box: ws.open[0].box }))
  assert.deepEqual(same.arrangement?.[0].rows, [{ id: 'p1' }], 'even placing at the restore box detaches')
})

test('a window closed or quit comes back to the place it held, by its id, however the columns moved; never over another', () => {
  const ws = run(open(books), open(site)),
    [a, b] = ws.open
  const tiled = { ...ws, arrangement: [{ w: 2, rows: [{ id: 'p1', window: a.id }] }, { rows: [{ id: 'p2', window: b.id }] }] }
  const closed = reduce(tiled, { type: 'close', id: a.id })
  assert.equal(closed.closed?.at(-1)?.place, 'p1')
  // A column put before it meanwhile: its place is still p1, now second.
  const shifted = { ...closed, arrangement: [{ rows: [{ id: 'p0' }] }, ...closed.arrangement!] }
  const restored = reduce(shifted, { type: 'restore', item: books })
  assert.equal(restored.arrangement?.[1].rows[0].window, a.id)
  assert.equal(restored.open.at(-1)!.place, undefined)
  const quit = reduce(tiled, { type: 'quit', item: books })
  assert.deepEqual(quit.arrangement?.[0].rows, [{ id: 'p1' }])
  const resumed = reduce(quit, open(books))
  assert.equal(resumed.arrangement?.[0].rows[0].window, resumed.open.at(-1)!.id)
  assert.equal(parseDocument({ skin: {}, workspaces: [quit] }).dropped.length, 0)
  // Its place taken meanwhile: it comes back floating, the other left where it is.
  const occupied = { ...closed, arrangement: [{ rows: [{ id: 'p1', window: b.id }] }] }
  const recovered = reduce(occupied, { type: 'restore', item: books })
  assert.equal(recovered.arrangement?.[0].rows[0].window, b.id)
  // Its place gone meanwhile: floating too.
  const gone = reduce({ ...closed, arrangement: [{ rows: [{ id: 'p9' }] }] }, { type: 'restore', item: books })
  assert.deepEqual(gone.arrangement, [{ rows: [{ id: 'p9' }] }])
})

test('a window is its app\'s from when it is opened: two apps on one origin have a window each, and one keeps its window wherever that goes', () => {
  const asBooks = { entry: 'books', activate: true },
    asGoals = { entry: 'goals', activate: true }
  let ws = run(open(books, 'window', asBooks), open(goals, 'window', asGoals))
  assert.deepEqual(
    ws.open.map((o) => [o.entry, o.item.address]),
    [
      ['books', books.address],
      ['goals', goals.address],
    ],
  )
  // The Books window goes to an address of another site; opening Books again is that window, not a new one.
  ws = reduce(ws, { type: 'navigated', id: ws.open[0].id, address: site.address })
  ws = reduce(ws, open(books, 'window', asBooks))
  assert.equal(ws.open.length, 2)
  assert.equal(front(ws)?.entry, 'books')
  // What no app opened goes together by origin, apart from any app's windows there.
  ws = reduce(ws, open({ address: 'http://127.0.0.1:8311/other' }, 'window', { activate: true }))
  assert.equal(ws.open.length, 3)
})

test('an action naming what is not shown is not applied, however late it comes', () => {
  const box = { x: 0, y: 0, w: 400, h: 300 }
  const shown = { id: 'window:1', item: books, entry: 'books', mode: 'window' as const, minimised: false, box }
  const hidden = { id: 'window:2', item: site, entry: 'site', mode: 'window' as const, minimised: false, box }
  const saved: Workspace = {
    id: 'w1',
    icons: [{ id: 'i1', item: books, entry: 'books' }, { id: 'i2', item: site, entry: 'site' }],
    open: [shown, hidden],
    closed: [{ ...hidden, id: 'window:3' }],
  }
  const listed = (entry: string) => entry !== 'site'
  const visible: Workspace = { id: 'w2', icons: [saved.icons[0]], open: [shown], closed: [] }
  const valid = (a: Action) => validAction(a, visible, listed)
  for (const a of [
    { type: 'close', id: 'window:2' },
    { type: 'focus', id: 'window:2' },
    { type: 'size', id: 'window:2', box: { x: 1, y: 1, w: 600, h: 400 } },
    { type: 'removeIcon', id: 'i2' },
    { type: 'placeIcon', id: 'i2', bp: 'desktop', cell: { x: 0, y: 0, w: 1, h: 1 } },
    { type: 'restore', item: site, id: 'window:3' },
    { type: 'open', item: site, entry: 'site', mode: 'window', viewport: { w: 800, h: 600 } },
  ] as Action[])
    assert.equal(valid(a), undefined, a.type)
  assert.deepEqual(valid({ type: 'close', id: 'window:1' }), { type: 'close', id: 'window:1' })
})

test('what an action acted on is what it made or the reducer chose, found before it ran; none for a restore of nothing', async () => {
  const { actedOn, reduce: reduced } = await import('./workspace.ts')
  const card = (id: string) => ({ id, item: books, mode: 'card' as const, minimised: false })
  // Two cards of one entry and address: opening it again with a cell changes the last, and that is what it says.
  // As a move leaves them: after a window that was there.
  const before: Workspace = { id: 'w', icons: [], open: [{ ...card('c'), mode: 'window', item: site }, card('a'), card('b')] }
  const a: Action = { type: 'open', id: 'new', item: books, mode: 'card', cell: { w: 6, h: 3 }, viewport }
  const after = reduced(before, a)
  const changed = after.open.find((o) => o.cells?.desktop?.w === 6)!.id
  assert.equal(actedOn(before, after, a), changed)
  // A restore or resume of what has no history leaves the workspace as it was, and acts on nothing.
  const open: Workspace = { id: 'w', icons: [], open: [{ id: 'x', item: books, mode: 'window', minimised: false }] }
  for (const r of [{ type: 'restore', item: books }, { type: 'resume', item: books }] as const)
    assert.equal(actedOn(open, reduced(open, r), r), undefined)
})

test('a restore that cannot bring its window back (its id open again) leaves the record, and its draft, in the history', () => {
  const kept = { id: 'x', item: books, mode: 'window' as const, minimised: false, state: { draft: 'kept' } }
  const ws: Workspace = { id: 'w', icons: [], open: [{ ...kept, state: undefined }], closed: [kept] }
  const after = reduce(ws, { type: 'restore', item: books, id: 'x' })
  assert.equal(after, ws)
  assert.deepEqual(after.closed, [kept])
})

test('zoom given as on or off sets it, and set as it is changes nothing; given neither, it turns it the other way', () => {
  const ws = run(open(books)),
    id = ws.open[0].id
  const zoomed = reduce(ws, { type: 'zoom', id, zoomed: true })
  assert.equal(zoomed.open[0].zoomed, true)
  assert.equal(reduce(zoomed, { type: 'zoom', id, zoomed: true }), zoomed)
  assert.equal(reduce(zoomed, { type: 'zoom', id }).open[0].zoomed, false)
})

