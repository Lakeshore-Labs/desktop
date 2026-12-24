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
  extra: Partial<Extract<Action, { type: 'open' }>> = {},
): Action => ({ type: 'open', item, viewport, ...extra })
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
  assert.equal(ws.windows.length, 2)
  assert.equal(ws.windows.at(-1)!.item.address, goals.address)
  assert.equal(front(ws)!.item.address, goals.address)
})

test('focus moves to the end; minimise then focus restores', () => {
  let ws = run(open(books), open(site))
  ws = reduce(ws, { type: 'focus', id: ws.windows[0].id })
  assert.equal(ws.windows.at(-1)!.item, books)
  ws = reduce(ws, { type: 'minimise', id: ws.windows.at(-1)!.id })
  assert.equal(front(ws)!.item, site)
  ws = reduce(ws, { type: 'focus', id: ws.windows.at(-1)!.id })
  assert.equal(ws.windows.at(-1)!.minimised, false)
})

test('a zoomed window sized is out of its zoom at the box given', () => {
  const zoomed = reduce(run(open(books)), { type: 'zoom', id: 'window:1' })
  assert.equal(zoomed.windows[0].zoomed, true)
  const box = { x: 30, y: 40, w: 500, h: 400 }
  const sized = reduce(zoomed, { type: 'size', id: 'window:1', box })
  assert.equal(sized.windows[0].zoomed, false)
  assert.deepEqual(sized.windows[0].box, box)
})

test('navigated changes the address and nothing else; the same address returns the same object', () => {
  const ws = run(open(books))
  const same = reduce(ws, { type: 'navigated', id: ws.windows[0].id, address: 'http://127.0.0.1:8311/books/' })
  assert.equal(same, ws)
  const moved = reduce(ws, { type: 'navigated', id: ws.windows[0].id, address: goals.address })
  assert.equal(moved.windows[0].item.address, goals.address)
  assert.equal(moved.windows[0].box, ws.windows[0].box)
})

test('an action that changes nothing returns the same workspace', () => {
  const ws = run(open(books))
  const id = ws.windows[0].id
  assert.equal(reduce(ws, { type: 'focus', id }), ws)
  assert.equal(reduce(ws, open(books)), ws)
  assert.equal(reduce(ws, { type: 'size', id, box: ws.windows[0].box! }), ws)
  assert.equal(reduce(ws, { type: 'close', id: 'nothing' }), ws)
})

test('float takes a window out of the arrangement at its own box or the one given, and back; the same float changes nothing', () => {
  let w = run(open(books), open(site))
  const id = w.windows[0].id
  w = reduce(w, { type: 'float', id, floating: true })
  assert.equal(w.windows[0].floating, true)
  assert.equal(reduce(w, { type: 'float', id, floating: true }), w)
  const box = { x: 40, y: 50, w: 600, h: 400 }
  w = reduce(w, { type: 'float', id, floating: true, box })
  assert.deepEqual(w.windows[0].box, box)
  w = reduce(reduce(w, { type: 'zoom', id }), { type: 'float', id, floating: false })
  assert.equal(w.windows[0].floating, undefined)
  assert.equal(w.windows[0].zoomed, false)
})

// Six windows of six origins opened on a screen of the size given, as boxes.
const six = (w: number, h: number) =>
  Array.from({ length: 6 }, (_, i) =>
    open({ address: `https://${i}.example` }, { viewport: { w, h } }),
  )
    .reduce((ws, a) => reduce(ws, a), emptyWorkspace('w0'))
    .windows.map((o) => o.box!)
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
  assert.deepEqual(holds(run(open(books, { viewport: { w: 0, h: 0 } }))), [])
})

// Whether the document may hold the workspace: what the store's every write is checked by.
const holdable = (ws: Workspace) => roundTrips({ skin: {}, workspaces: [ws] }, 0)

test('a box the document may not hold is no write; one given to open is left out, the window placed', () => {
  const ws = run(open(books), open(site)),
    [a] = ws.windows.map((o) => o.id),
    box = ws.windows[0].box!
  for (const bad of [
    { ...box, h: 0 },
    { ...box, w: -5 },
    { ...box, x: NaN },
    { ...box, y: Infinity },
  ]) {
    assert.equal(holdable(reduce(ws, { type: 'size', id: a, box: bad })), false, JSON.stringify(bad))
    assert.equal(holdable(reduce(ws, { type: 'float', id: a, floating: true, box: bad })), false, JSON.stringify(bad))
  }
  const placed = reduce(ws, open(goals, { box: { w: 0, h: 600 } }))
  assert.deepEqual(placed.windows.at(-1)!.box, box)
  assert.deepEqual(
    run(open(site), open(books, { box: { x: 5, y: 5, w: 600, h: -1 } })).windows[1].box,
    run(open(site), open(books)).windows[1].box,
  )
})

test('a box a host gives with a field left out or holding undefined is no write; a screen whose size is no number has none', () => {
  const ws = run(open(books)),
    id = ws.windows[0].id,
    { x, y, w } = ws.windows[0].box!
  const partial = { x, y, w } as Box,
    holes = { x, y, w, h: undefined } as unknown as Box
  for (const box of [partial, holes]) {
    assert.equal(holdable(reduce(ws, { type: 'size', id, box })), false)
    assert.equal(holdable(reduce(ws, { type: 'float', id, floating: true, box })), false)
  }
  assert.deepEqual(run(open(site, { box: { w: undefined } })).windows[0].box, run(open(site)).windows[0].box)
  const nan = run(open(site, { viewport: { w: NaN, h: Infinity } }))
  assert.deepEqual(nan.windows[0].box, run(open(site, { viewport: { w: 0, h: 0 } })).windows[0].box)
  assert.deepEqual(holds(nan), [])
})

test('a window with no box is given one by a size', () => {
  const ws: Workspace = {
    ...emptyWorkspace('w0'),
    windows: [{ id: 'window:1', item: books, minimised: false }],
  }
  const sized = reduce(ws, { type: 'size', id: 'window:1', box: { x: 10, y: 20, w: 500, h: 300 } })
  assert.deepEqual(sized.windows[0].box, { x: 10, y: 20, w: 500, h: 300 })
  assert.deepEqual(holds(sized), [])
  const opened = reduce(ws, open(books, { box: { w: 700 } }))
  assert.equal(opened.windows[0].box!.w, 700)
  assert.deepEqual(holds(opened), [])
})

test('explicit new windows stay separate and a closed window restores with its id, state and placement', () => {
  const browser = { address: 'browser' }
  let ws = run(open(browser), open(browser, { newWindow: true }))
  assert.equal(ws.windows.length, 2)
  const first = ws.windows[0].id,
    second = ws.windows[1].id,
    state = { tabs: [{ id: 'a', url: 'https://a.test/', title: 'A' }], active: 'a', closed: [] }
  ws = reduce(ws, { type: 'state', id: second, state })
  const box = ws.windows[1].box
  ws = reduce(ws, { type: 'close', id: second })
  assert.equal(ws.windows[0].id, first)
  ws = reduce(ws, { type: 'restore', item: browser })
  assert.equal(ws.windows.length, 2)
  assert.deepEqual(ws.windows[1].state, state)
  assert.deepEqual(ws.windows[1].box, box)
  assert.equal(ws.windows[1].id, second) // the same window back, its id its own
  assert.equal(ws.closed?.length, 0)
  assert.deepEqual(parseDocument({ skin: {}, workspaces: [ws] }).dropped, [])
})

test('opening an app automatically restores all its previous windows exactly once', () => {
  let ws = run(open(books), open(goals, { newWindow: true }), open(site))
  const ids = ws.windows.slice(0, 2).map((o) => o.id)
  ws = reduce(ws, { type: 'state', id: ids[0], state: { document: 'draft' }, title: 'My draft' })
  ws = reduce(ws, { type: 'quit', item: books })
  assert.deepEqual(
    ws.windows.map((o) => o.item),
    [site],
  )
  assert.equal(ws.previous?.length, 2)
  ws = reduce(ws, open(books, { activate: true }))
  assert.equal(ws.windows.length, 3)
  assert.deepEqual(ws.windows.at(-2)!.state, { document: 'draft' })
  assert.equal(ws.windows.at(-2)!.title, 'My draft')
  assert.equal(ws.windows.at(-1)!.item.address, goals.address)
  assert.equal(new Set(ws.windows.map((o) => o.id)).size, 3)
  assert.equal(reduce(ws, open(books, { activate: true })), ws)
  assert.equal(ws.previous?.length, 0)
  assert.equal(ws.closed?.length, 0)
  assert.equal(parseDocument({ skin: {}, workspaces: [ws] }).dropped.length, 0)
})

test('an explicit new window keeps previous state available for recovery', () => {
  let ws = run(open(books))
  ws = reduce(ws, { type: 'state', id: ws.windows[0].id, state: { tabs: ['saved'] } })
  ws = reduce(ws, { type: 'close', id: ws.windows[0].id })
  const previous = ws.previous
  ws = reduce(ws, open(books, { newWindow: true }))
  assert.deepEqual(ws.previous, previous)
  ws = reduce(ws, { type: 'close', id: ws.windows[0].id })
  assert.deepEqual(ws.previous, previous)
  ws = reduce(ws, open(books, { newWindow: true }))
  ws = reduce(ws, { type: 'resume', item: books })
  assert.deepEqual(ws.windows.at(-1)!.state, { tabs: ['saved'] })
})

test('reopening the last closed window automatically consumes its recovery copy', () => {
  let ws = run(open(books))
  ws = reduce(ws, { type: 'close', id: ws.windows[0].id })
  ws = reduce(ws, open(books))
  assert.equal(ws.closed?.length, 0)
  assert.equal(ws.windows.length, 1)
  assert.equal(ws.previous?.length, 0)
})

test('app activation preserves the latest window page and state; an explicit address still navigates', () => {
  const item = { address: 'https://app.test/' },
    viewport = { w: 1000, h: 800 }
  let ws = reduce(emptyWorkspace('w0'), { type: 'open', item, viewport })
  const id = ws.windows[0].id
  ws = reduce(ws, { type: 'navigated', id, address: 'https://app.test/books/42' })
  ws = reduce(ws, { type: 'state', id, state: { draft: 'unfinished' } })
  ws = reduce(ws, { type: 'minimise', id })
  ws = reduce(ws, { type: 'open', item, activate: true, viewport })
  assert.equal(ws.windows[0].item.address, 'https://app.test/books/42')
  assert.deepEqual(ws.windows[0].state, { draft: 'unfinished' })
  assert.equal(ws.windows[0].minimised, false)
  ws = reduce(ws, { type: 'open', item, viewport })
  assert.equal(ws.windows[0].item.address, item.address)
})

test('an explicit address is honored after automatically restoring a closed app', () => {
  const item = { address: 'https://app.test/books/42' }
  let ws = run(open(item))
  ws = reduce(ws, { type: 'state', id: ws.windows[0].id, state: { draft: 'saved' } })
  ws = reduce(ws, { type: 'close', id: ws.windows[0].id })
  const box = { x: 80, y: 100, w: 800, h: 600 }
  ws = reduce(ws, open({ ...item, address: 'https://app.test/books/99' }, { box }))
  assert.equal(ws.windows.length, 1)
  assert.equal(ws.windows[0].item.address, 'https://app.test/books/99')
  assert.deepEqual(ws.windows[0].box, box)
  assert.equal(ws.previous?.length, 0)
})

test('minimise and zoom keep a window in its place; moved out or closed, its place stays, empty', () => {
  const ws = run(open(books), open(site)),
    [a, b] = ws.windows
  const tiled = { ...ws, arrangement: [{ w: 2, rows: [{ id: 'p1', window: a.id }] }, { rows: [{ id: 'p2', window: b.id, h: 3 }, { id: 'p3' }] }] }
  assert.equal(reduce(tiled, { type: 'minimise', id: a.id }).arrangement, tiled.arrangement)
  assert.equal(reduce(tiled, { type: 'zoom', id: a.id }).arrangement, tiled.arrangement)
  const moved = reduce(tiled, { type: 'size', id: a.id, box: { x: 50, y: 70, w: 600, h: 400 } })
  assert.deepEqual(moved.arrangement?.[0], { w: 2, rows: [{ id: 'p1' }] })
  const closed = reduce(tiled, { type: 'close', id: b.id })
  assert.deepEqual(closed.arrangement?.[1], { rows: [{ id: 'p2', h: 3 }, { id: 'p3' }] })
  assert.equal(closed.windows.length, 1)
  assert.deepEqual(parseDocument({ skin: {}, workspaces: [closed] }).dropped, [])
})

test('a window placed by a box leaves its place; opened again where it is, it keeps it', () => {
  const ws = { ...run(open(books)), arrangement: [{ rows: [{ id: 'p1', window: 'window:1' }] }, { rows: [{ id: 'p2' }] }] }
  assert.equal(reduce(ws, open(books)).arrangement, ws.arrangement)
  const given = reduce(ws, open(books, { box: { x: 100, y: 100, w: 500, h: 350 } }))
  assert.deepEqual(given.arrangement?.[0].rows, [{ id: 'p1' }])
  const same = reduce(ws, open(books, { box: ws.windows[0].box }))
  assert.deepEqual(same.arrangement?.[0].rows, [{ id: 'p1' }], 'even placing at the restore box detaches')
})

test('a window closed or quit comes back to the place it held, by its id, however the columns moved; never over another', () => {
  const ws = run(open(books), open(site)),
    [a, b] = ws.windows
  const tiled = { ...ws, arrangement: [{ w: 2, rows: [{ id: 'p1', window: a.id }] }, { rows: [{ id: 'p2', window: b.id }] }] }
  const closed = reduce(tiled, { type: 'close', id: a.id })
  assert.equal(closed.closed?.at(-1)?.place, 'p1')
  // A column put before it meanwhile: its place is still p1, now second.
  const shifted = { ...closed, arrangement: [{ rows: [{ id: 'p0' }] }, ...closed.arrangement!] }
  const restored = reduce(shifted, { type: 'restore', item: books })
  assert.equal(restored.arrangement?.[1].rows[0].window, a.id)
  assert.equal(restored.windows.at(-1)!.place, undefined)
  const quit = reduce(tiled, { type: 'quit', item: books })
  assert.deepEqual(quit.arrangement?.[0].rows, [{ id: 'p1' }])
  const resumed = reduce(quit, open(books))
  assert.equal(resumed.arrangement?.[0].rows[0].window, resumed.windows.at(-1)!.id)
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
  let ws = run(open(books, asBooks), open(goals, asGoals))
  assert.deepEqual(
    ws.windows.map((o) => [o.entry, o.item.address]),
    [
      ['books', books.address],
      ['goals', goals.address],
    ],
  )
  // The Books window goes to an address of another site; opening Books again is that window, not a new one.
  ws = reduce(ws, { type: 'navigated', id: ws.windows[0].id, address: site.address })
  ws = reduce(ws, open(books, asBooks))
  assert.equal(ws.windows.length, 2)
  assert.equal(front(ws)?.entry, 'books')
  // What no app opened goes together by origin, apart from any app's windows there.
  ws = reduce(ws, open({ address: 'http://127.0.0.1:8311/other' }, { activate: true }))
  assert.equal(ws.windows.length, 3)
})

test('an action naming what is not shown is not applied, however late it comes', () => {
  const box = { x: 0, y: 0, w: 400, h: 300 }
  const shown = { id: 'window:1', item: books, entry: 'books', minimised: false, box }
  const hidden = { id: 'window:2', item: site, entry: 'site', minimised: false, box }
  const saved: Workspace = {
    id: 'w1',
    home: [{ kind: 'icon', id: 'i1', entry: 'books' }, { kind: 'icon', id: 'i2', entry: 'site' }],
    windows: [shown, hidden],
    closed: [{ ...hidden, id: 'window:3' }],
  }
  const listed = (entry: string) => entry !== 'site'
  const visible: Workspace = { id: 'w2', home: [saved.home[0]], windows: [shown], closed: [] }
  const valid = (a: Action) => validAction(a, visible, listed)
  for (const a of [
    { type: 'close', id: 'window:2' },
    { type: 'focus', id: 'window:2' },
    { type: 'size', id: 'window:2', box: { x: 1, y: 1, w: 600, h: 400 } },
    { type: 'restore', item: site, id: 'window:3' },
    { type: 'open', item: site, entry: 'site', viewport: { w: 800, h: 600 } },
  ] as Action[])
    assert.equal(valid(a), undefined, a.type)
  assert.deepEqual(valid({ type: 'close', id: 'window:1' }), { type: 'close', id: 'window:1' })
})

test('what an action acted on is what it made or the reducer chose, found before it ran; none for a restore of nothing', async () => {
  const { actedOn, reduce: reduced } = await import('./workspace.ts')
  // Two windows of one app: opening it again takes the last to the address, and that is what it says.
  const win = (id: string, item: Item) => ({ id, item, minimised: false })
  const before: Workspace = { id: 'w', home: [], windows: [win('c', site), win('a', books), win('b', books)] }
  const a: Action = { type: 'open', id: 'new', item: goals, viewport }
  const after = reduced(before, a)
  assert.equal(actedOn(before, after, a), after.windows.find((o) => o.item.address === goals.address)!.id)
  // A restore or resume of what has no history leaves the workspace as it was, and acts on nothing.
  const open: Workspace = { id: 'w', home: [], windows: [{ id: 'x', item: books, minimised: false }] }
  for (const r of [{ type: 'restore', item: books }, { type: 'resume', item: books }] as const)
    assert.equal(actedOn(open, reduced(open, r), r), undefined)
})

test('a restore that cannot bring its window back (its id open again) leaves the record, and its draft, in the history', () => {
  const kept = { id: 'x', item: books, minimised: false, state: { draft: 'kept' } }
  const ws: Workspace = { id: 'w', home: [], windows: [{ ...kept, state: undefined }], closed: [kept] }
  const after = reduce(ws, { type: 'restore', item: books, id: 'x' })
  assert.equal(after, ws)
  assert.deepEqual(after.closed, [kept])
})

test('zoom given as on or off sets it, and set as it is changes nothing; given neither, it turns it the other way', () => {
  const ws = run(open(books)),
    id = ws.windows[0].id
  const zoomed = reduce(ws, { type: 'zoom', id, zoomed: true })
  assert.equal(zoomed.windows[0].zoomed, true)
  assert.equal(reduce(zoomed, { type: 'zoom', id, zoomed: true }), zoomed)
  assert.equal(reduce(zoomed, { type: 'zoom', id }).windows[0].zoomed, false)
})

