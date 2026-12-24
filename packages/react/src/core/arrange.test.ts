// The layout commands, as `evaluate` works them out on a saved workspace of which only some entries are shown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyWorkspace, WINDOW_MIN, type Open, type WindowColumn, type Workspace } from './document.ts'
import { evaluate, type Action } from './workspace.ts'
import { columnBoxes } from './columns.ts'
import type { Geometry } from './arrange.ts'

// Wide enough for four columns of the least width a window may be.
const area = { top: 32, bottom: 80, left: 0, width: 2000, height: 833 }
const chosen: Geometry = { area, gap: 8, automatic: false },
  automatic: Geometry = { area, gap: 8, automatic: true }
const win = (id: string, entry: string, more: Partial<Open> = {}): Open => ({
  id,
  entry,
  item: { address: `https://${entry}.example/` },
  minimised: false,
  box: { x: 60, y: 80, w: 600, h: 400 },
  ...more,
})
// Notes is listed; Terminal is not, so its windows are hidden.
const listed = (entry: string) => entry !== 'terminal'
const all = () => true
const counter = () => {
  let n = 0
  return () => `new:${++n}`
}
const run = (ws: Workspace, a: Action, shown = listed) => evaluate(ws, shown, a, counter())?.ws ?? ws
const order = (ws: Workspace) => ws.order
// A workspace of these windows, tiled in the order given.
const tiles = (open: Open[]): Workspace => ({ ...emptyWorkspace('w'), windows: open, order: open.map((o) => o.id) })
const windowsOf = (cs?: WindowColumn[]) => cs?.map((c) => c.rows.map((r) => r.window))
const of = (ws: Workspace, id: string) => ws.windows.find((o) => o.id === id)!

test('join puts a window into the automatic order before another, out of floating and zoom, as one change', () => {
  const ws = tiles([win('a', 'notes', { floating: true }), win('h', 'terminal'), win('m', 'notes', { minimised: true }), win('b', 'notes')])
  const joined = run(ws, { type: 'join', id: 'a', before: 'b', geometry: automatic })
  assert.equal(of(joined, 'a').floating, undefined)
  assert.deepEqual(order(joined), ['h', 'm', 'a', 'b'])
  // One that leaves the order as drawn changes nothing, though the saved numbers would move: no hidden window moves.
  assert.equal(evaluate(joined, listed, { type: 'join', id: 'a', before: 'b', geometry: automatic }, counter()), undefined)
  // To the end: after every window saved, the hidden one too.
  assert.deepEqual(order(run(joined, { type: 'join', id: 'a', geometry: automatic })), ['h', 'm', 'b', 'a'])
  // Not before a window not drawn in the order (hidden or minimised), and not where a chosen arrangement is.
  assert.equal(run(ws, { type: 'join', id: 'a', before: 'h', geometry: automatic }), ws)
  assert.equal(run(ws, { type: 'join', id: 'a', before: 'm', geometry: automatic }), ws)
  const tiled = { ...ws, arrangement: [{ rows: [{ id: 'p' }] }] }
  assert.equal(run(tiled, { type: 'join', id: 'a', geometry: automatic }), tiled)
})

test('swap exchanges two windows of the automatic order; swapped back, every window is where it was, a hidden one between them too', () => {
  const ws = tiles([win('a', 'notes', { zoomed: true }), win('h', 'terminal'), win('b', 'notes')])
  const once = run(ws, { type: 'swap', id: 'a', with: 'b', geometry: automatic })
  assert.deepEqual(order(once), ['b', 'h', 'a'])
  assert.equal(of(once, 'a').zoomed, false)
  assert.deepEqual(order(run(once, { type: 'swap', id: 'b', with: 'a', geometry: automatic })), ['a', 'h', 'b'])
  assert.equal(run(ws, { type: 'swap', id: 'a', with: 'h', geometry: automatic }), ws)
})

const tiled = (): Workspace => ({
  ...tiles([win('l', 'notes'), win('h', 'terminal', { zoomed: true }), win('f', 'notes'), win('g', 'notes')]),
  arrangement: [{ rows: [{ id: 'pl', window: 'l' }] }, { rows: [{ id: 'ph', window: 'h' }] }, { rows: [{ id: 'pe' }] }],
})

test("place puts a window in a place by its id, or a new place beside it; a hidden window is out of the layout, its place empty", () => {
  const ws = tiled()
  const into = run(ws, { type: 'place', id: 'f', at: 'pe', geometry: chosen })
  // Written without the hidden window, as one closed.
  assert.deepEqual(windowsOf(into.arrangement), [['l'], [undefined], ['f']])
  assert.equal(into.windows.at(-1)!.id, 'f')
  assert.equal(of(into, 'h').zoomed, true)
  // Exchanged with a shown window.
  assert.deepEqual(windowsOf(run(into, { type: 'place', id: 'l', at: 'pe', geometry: chosen }).arrangement), [['f'], [undefined], ['l']])
  // Into the hidden window's place, empty as drawn.
  assert.deepEqual(windowsOf(run(ws, { type: 'place', id: 'f', at: 'ph', geometry: chosen }).arrangement), [['l'], ['f'], [undefined]])
  // Beside: a new column with a new place.
  const beside = run(ws, { type: 'place', id: 'f', at: 'pl', side: 'left', geometry: chosen })
  assert.deepEqual(windowsOf(beside.arrangement), [['f'], ['l'], [undefined], [undefined]])
  // The hidden window itself, or a place that is not there: none.
  assert.equal(evaluate(ws, listed, { type: 'place', id: 'h', at: 'pe', geometry: chosen }, counter()), undefined)
  assert.equal(evaluate(ws, listed, { type: 'place', id: 'f', at: 'gone', geometry: chosen }, counter()), undefined)
  // A screen too small for another column still takes it, its places narrower, as i3 and Windows shrink tiles.
  assert.ok(evaluate(ws, listed, { type: 'place', id: 'f', at: 'pl', side: 'left', geometry: { ...chosen, area: { ...area, width: 1600 } } }, counter()))
})
test('edge begins a chosen arrangement: halves or quarters, the others in it as the shell arranges them, none hidden', () => {
  const ws: Workspace = {
    ...tiles([win('a', 'notes'), win('h', 'terminal'), win('s', 'notes'), win('b', 'notes')]),
  }
  // Where the shell does not arrange windows, the other half is left for the next one put there.
  const halves = run(ws, { type: 'edge', id: 'a', side: 'left', geometry: chosen })
  assert.deepEqual(windowsOf(halves.arrangement), [['a'], [undefined]])
  const quarters = run(ws, { type: 'edge', id: 'b', side: 'right', end: 'bottom', geometry: automatic })
  assert.deepEqual(windowsOf(quarters.arrangement), [['a', 's'], [undefined, 'b']])
  assert.ok(quarters.arrangement!.flatMap((c) => c.rows).every((r) => r.id.startsWith('new:')))
  assert.equal(run(halves, { type: 'edge', id: 'b', side: 'left', geometry: chosen }), halves, 'one is chosen already')
})

test('a preset fills its places with the windows shown; a hidden window, not named, goes with the layout it was in', () => {
  const ws = tiled()
  const two = run(ws, { type: 'preset', layout: 'halves', id: 'f', col: 1, row: 0, geometry: chosen })
  assert.deepEqual(windowsOf(two.arrangement), [['l'], ['f']])
  assert.equal(of(two, 'h').zoomed, true)
  assert.equal(two.windows.at(-1)!.id, 'f')
  assert.equal(evaluate(ws, listed, { type: 'preset', layout: 'halves', id: 'h', col: 0, row: 0, geometry: chosen }, counter()), undefined)
  assert.equal(evaluate(two, listed, { type: 'preset', layout: 'halves', id: 'f', col: 1, row: 0, geometry: chosen }, counter()), undefined, 'the same layout again changes nothing drawn')
  assert.equal(run(two, { type: 'release' }).arrangement, undefined)
})

test("resize moves the line on a window's edge in the saved arrangement, its weights alone", () => {
  const ws = tiled()
  const wider = run(ws, { type: 'resize', id: 'l', edge: 'e', by: 100, geometry: chosen })
  const before = columnBoxes(ws.arrangement!, area, 8, WINDOW_MIN.h),
    after = columnBoxes(wider.arrangement!, area, 8, WINDOW_MIN.h)
  assert.equal(after[0].w, before[0].w + 100)
  assert.deepEqual(windowsOf(wider.arrangement), [['l'], [undefined], [undefined]])
  // The line on its left, from the next window: the same line.
  const f = run(ws, { type: 'place', id: 'f', at: 'pe', geometry: chosen }, all)
  assert.deepEqual(
    run(f, { type: 'resize', id: 'f', edge: 'w', by: -50, geometry: chosen }, all).arrangement!.map((c) => c.w),
    run(f, { type: 'resize', id: 'h', edge: 'e', by: -50, geometry: chosen }, all).arrangement!.map((c) => c.w),
  )
  // No line there, none moved, or a window not shown: nothing.
  assert.equal(evaluate(ws, listed, { type: 'resize', id: 'l', edge: 'w', by: 40, geometry: chosen }, counter()), undefined)
  assert.equal(evaluate(ws, listed, { type: 'resize', id: 'l', edge: 'e', by: 0, geometry: chosen }, counter()), undefined)
  assert.equal(evaluate(ws, listed, { type: 'resize', id: 'h', edge: 'e', by: 40, geometry: chosen }, counter()), undefined)
})
test('a line held by the least sizes, as on a short screen, moved any way changes nothing: no weight is made again from pixels', () => {
  const rows = tiles(['a', 'b', 'c', 'd'].map((id) => win(id, 'notes')))
  const squeezed = { ...rows, windows: rows.windows.map((o, i) => (i === 3 ? { ...o, weight: { h: 1.35 } } : i === 2 ? { ...o, weight: { h: 0.65 } } : o)) }
  const short = { ...automatic, area: { ...area, height: 245 } }
  for (const by of [0, 16, -16])
    assert.equal(evaluate(squeezed, all, { type: 'resize', id: 'c', edge: 's', by, geometry: short }, counter()), undefined, `${by}`)
  const chosenShort = { ...chosen, area: { ...area, height: 245 } }
  const cs = { ...rows, arrangement: [{ rows: [{ id: 'p1', window: 'a', h: 0.65 }, { id: 'p2', window: 'b', h: 1.35 }] }] }
  for (const by of [0, 16, -16])
    assert.equal(evaluate(cs, all, { type: 'resize', id: 'a', edge: 's', by, geometry: chosenShort }, counter()), undefined, `${by}`)
})

test('resize and even in the automatic arrangement change the weights of the windows shown alone', () => {
  const ws = tiles([win('a', 'notes'), win('h', 'terminal', { weight: { w: 3 } }), win('b', 'notes')])
  const wider = run(ws, { type: 'resize', id: 'a', edge: 'e', by: 120, geometry: automatic })
  assert.ok(of(wider, 'a').weight!.w! > 1)
  assert.deepEqual(of(wider, 'h').weight, { w: 3 })
  const even = run(wider, { type: 'even', id: 'a', edge: 'e', geometry: automatic })
  assert.equal(Math.round(of(even, 'a').weight!.w! * 100), Math.round(of(even, 'b').weight!.w! * 100))
})

test('a command naming a hidden window, or that changes nothing drawn, is no change', () => {
  const ws = tiled()
  for (const a of [
    { type: 'resize', id: 'h', edge: 'w', by: 20, geometry: chosen },
    { type: 'even', id: 'h', edge: 'w', geometry: chosen },
    { type: 'swap', id: 'h', with: 'l', geometry: automatic },
    { type: 'release' },
  ] as Action[]) {
    const without = { ...ws, arrangement: a.type === 'release' ? undefined : ws.arrangement }
    assert.equal(evaluate(without, listed, a, counter()), undefined, a.type)
  }
})

test('the same preset chosen again keeps its places, so a closed window still comes back to its own', () => {
  const ws = tiles([win('a', 'notes'), win('b', 'notes')])
  const halves = run(ws, { type: 'preset', layout: 'halves', id: 'a', col: 0, row: 0, geometry: chosen }, all)
  const ids = halves.arrangement!.flatMap((c) => c.rows.map((r) => r.id))
  const closed = evaluate(halves, all, { type: 'close', id: 'b' }, counter())!.ws
  const zoomed = evaluate(closed, all, { type: 'zoom', id: 'a' }, counter())!.ws
  // Chosen again for the zoomed window: it is out of its zoom, the places are those there.
  const again = evaluate(zoomed, all, { type: 'preset', layout: 'halves', id: 'a', col: 0, row: 0, geometry: chosen }, () => 'other')!.ws
  assert.equal(of(again, 'a').zoomed, false)
  assert.deepEqual(again.arrangement!.flatMap((c) => c.rows.map((r) => r.id)), ids)
  const back = evaluate(again, all, { type: 'restore', item: win('b', 'notes').item, entry: 'notes' }, counter())!.ws
  assert.deepEqual(windowsOf(back.arrangement), [['a'], ['b']])
})

test('a new layout fills its places with the windows the automatic arrangement draws: a floating one stays floating', () => {
  const ws = tiles([win('a', 'notes'), win('f', 'notes', { floating: true }), win('b', 'notes')])
  const halves = run(ws, { type: 'preset', layout: 'quarters', id: 'a', col: 0, row: 0, geometry: automatic }, all)
  assert.deepEqual(windowsOf(halves.arrangement), [['a', 'b'], [undefined, undefined]])
  assert.equal(of(halves, 'f').floating, true)
})

test('a window sized by a key in its place is out of its zoom, though the line is held where it is', () => {
  const ws = { ...tiles([win('a', 'notes'), win('b', 'notes', { zoomed: true })]), arrangement: [{ rows: [{ id: 'pa', window: 'a' }] }, { rows: [{ id: 'pb', window: 'b' }] }] }
  // Two halves at their least width: the line cannot move.
  const narrow = { ...chosen, area: { ...area, width: 2 * WINDOW_MIN.w + 24 } }
  const sized = run(ws, { type: 'resize', id: 'b', edge: 'w', by: -16, geometry: narrow }, all)
  assert.equal(of(sized, 'b').zoomed, false)
  assert.deepEqual(sized.arrangement, ws.arrangement)
})

test('a preset that draws every shown window where it is changes nothing, so a hidden window keeps its place in it', () => {
  // Halves whose weights a line moved and moved back left unequal in writing, the same as drawn.
  const ws = {
    ...tiles([win('a', 'notes'), win('h', 'terminal')]),
    arrangement: [{ w: 1.0000000001, rows: [{ id: 'pa', window: 'a' }] }, { w: 0.9999999999, rows: [{ id: 'ph', window: 'h' }] }],
  }
  assert.equal(evaluate(ws, listed, { type: 'preset', layout: 'halves', id: 'a', col: 0, row: 0, geometry: chosen }, counter()), undefined)
})

test('a resize by a key where the window has no line on that edge still takes it out of its zoom', () => {
  const ws = { ...tiles([win('a', 'notes', { zoomed: true }), win('b', 'notes')]), arrangement: [{ rows: [{ id: 'pa', window: 'a' }] }, { rows: [{ id: 'pb', window: 'b' }] }] }
  assert.equal(of(run(ws, { type: 'resize', id: 'a', edge: 's', by: 32, geometry: chosen }, all), 'a').zoomed, false)
})

test('a hidden window is out of the layout for every action: restored into its place, floated beside it, or nothing changed', () => {
  // A closed from the left place, which hidden H holds since.
  const ws: Workspace = {
    ...tiles([win('h', 'terminal'), win('b', 'notes')]),
    closed: [win('a', 'notes', { place: 'pl' })],
    arrangement: [{ rows: [{ id: 'pl', window: 'h' }] }, { rows: [{ id: 'pr', window: 'b' }] }],
  }
  const restored = evaluate(ws, listed, { type: 'restore', item: win('a', 'notes').item, entry: 'notes' }, counter())!.ws
  assert.deepEqual(windowsOf(restored.arrangement), [['a'], ['b']])
  // Floating B writes the layout, without H.
  const floated = evaluate(ws, listed, { type: 'float', id: 'b', floating: true }, counter())!.ws
  assert.deepEqual(windowsOf(floated.arrangement), [[undefined], [undefined]])
  // An action that leaves the layout as it is leaves it saved as it is, H's place with it.
  const focused = evaluate(ws, listed, { type: 'minimise', id: 'b' }, counter())!.ws
  assert.equal(focused.arrangement, ws.arrangement)
  // Nothing changed at all: the workspace itself.
  assert.equal(evaluate(ws, listed, { type: 'focus', id: 'b' }, counter())?.ws ?? ws, ws)
})

test('a preset that leaves the one window where it is but makes other places is a change', () => {
  const ws = tiles([win('a', 'notes')])
  const halves = run(ws, { type: 'preset', layout: 'halves', id: 'a', col: 0, row: 0, geometry: chosen }, all)
  const main = run(halves, { type: 'preset', layout: 'main', id: 'a', col: 0, row: 0, geometry: chosen }, all)
  assert.deepEqual(main.arrangement!.map((c) => c.rows.length), [1, 2])
})

test("a key in the automatic arrangement swaps with the window beside it in its own row, else its column's last, as in a chosen one", async () => {
  const { snapAction } = await import('./arrange.ts')
  // Two columns: a and b on the left, c, d and e on the right.
  const two: Geometry = { ...automatic, area: { ...area, width: 1200 } },
    ws = tiles(['a', 'b', 'c', 'd', 'e'].map((id) => win(id, 'notes')))
  const swapsWith = (id: string, dx: number) => {
    const a = snapAction(ws, id, dx, two)
    return a?.type === 'swap' ? a.with : a?.type
  }
  assert.deepEqual([swapsWith('b', 1), swapsWith('d', -1), swapsWith('e', -1), swapsWith('a', -1)], ['d', 'b', 'b', undefined])
})
