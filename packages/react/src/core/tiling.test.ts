import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyWorkspace, WINDOW_MIN, type WindowColumn, type Workspace } from './document.ts'
import { columnBoxes } from './columns.ts'
import { reduce } from './workspace.ts'
import { dropTarget, placeInColumns, placeOf, presetColumns, resolveColumns, resizeColumns, windowBox } from './tiling.ts'

const area = { top: 32, bottom: 80, left: 0, width: 1512, height: 833 },
  gap = 8
const ws: Workspace = {
  ...emptyWorkspace('w0'),
  windows: ['a', 'b', 'c'].map((id, i) => ({
    id,
    item: { address: id },
    minimised: false,
    box: { x: 60 + i * 30, y: 80, w: 600, h: 400 },
  })),
  order: ['a', 'b', 'c'],
}
// New place ids, one after another.
const counter = () => {
  let n = 0
  return () => `new:${++n}`
}
// Columns of places, each place named `p` and its window's id, or `p` and its index where it is empty.
const cols = (...windows: (string | undefined)[][]): WindowColumn[] =>
  windows.map((c, i) => ({ rows: c.map((w, j) => ({ id: `p${i}${j}`, ...(w && { window: w }) })) }))
const windowsOf = (cs: WindowColumn[]) => cs.map((c) => c.rows.map((r) => r.window))

test('a preset keeps its shape whatever is open, each place with an id of its own', () => {
  const thirds = placeInColumns(presetColumns('thirds', counter()), 'a', 'new:3', undefined, counter())
  const boxes = columnBoxes(thirds, area, gap)
  assert.equal(boxes.length, 3)
  assert.ok(boxes.every((b) => Math.abs(b.w - boxes[0].w) <= 1))
  assert.deepEqual(windowBox({ ...ws, arrangement: thirds }, ws.windows[0], area, gap, false), boxes[2])
  const quarters = presetColumns('quarters', counter()).flatMap((c) => c.rows.map((r) => r.id))
  assert.deepEqual(quarters, ['new:1', 'new:2', 'new:3', 'new:4'])
})

test('a window put beside a place gets a new place; one put in a place exchanges with what is there, or takes it', () => {
  const cs = cols(['a'], ['b'])
  const thirds = placeInColumns(cs, 'c', 'p10', 'right', counter())
  assert.deepEqual(windowsOf(thirds), [['a'], ['b'], ['c']])
  assert.equal(thirds[2].rows[0].id, 'new:1')
  const split = placeInColumns(cs, 'c', 'p10', 'bottom', counter())
  assert.deepEqual(windowsOf(split), [['a'], ['b', 'c']])
  assert.deepEqual(
    split[1].rows.map((r) => [r.id, r.h]),
    [
      ['p10', 0.5],
      ['new:1', 0.5],
    ],
  )
  // Exchanged, by place: the places keep their ids, the windows move.
  const swapped = placeInColumns(split, 'a', 'new:1', undefined, counter())
  assert.deepEqual(windowsOf(swapped), [['c'], ['b', 'a']])
  assert.equal(swapped[0].rows[0].id, 'p00')
  // One not in any takes the place; what was there is out of it.
  assert.deepEqual(windowsOf(placeInColumns(split, 'd', 'new:1', undefined, counter())), [['a'], ['b', 'd']])
  assert.equal(placeInColumns(cs, 'a', 'missing', undefined, counter()), cs)
  assert.equal(placeInColumns(cs, 'a', 'p00', undefined, counter()), cs)
})

test('a line moved keeps its neighbours, the gaps and the least sizes', () => {
  const cs = presetColumns('quarters', counter()),
    original = structuredClone(cs)
  const before = columnBoxes(cs, area, gap),
    moved = resizeColumns(cs, area, gap, WINDOW_MIN.h, 0, 0, 'e', 100),
    after = columnBoxes(moved, area, gap)
  assert.equal(after[0].w, before[0].w + 100)
  assert.equal(after[2].w, before[2].w - 100)
  assert.equal(after[2].x - after[0].x - after[0].w, gap)
  const tall = columnBoxes(resizeColumns(cs, area, gap, 280, 1, 0, 's', 9999), area, gap, 280)
  assert.equal(tall[3].h, 280)
  assert.deepEqual(tall.slice(0, 2), before.slice(0, 2))
  assert.deepEqual(cs, original)
})

test('a chosen arrangement too big for the screen is still drawn, each place narrower, as i3 and Windows shrink tiles', () => {
  const saved = { ...ws, arrangement: cols(['a'], [undefined], [undefined]) }
  const narrow = { ...area, width: 900 }
  assert.equal(resolveColumns(saved, narrow, gap, true), saved.arrangement)
  const boxes = columnBoxes(saved.arrangement, narrow, gap, WINDOW_MIN.h)
  // Three places across the area, side by side, each the same width and under the least a window is given otherwise.
  assert.deepEqual(windowBox(saved, saved.windows[0], narrow, gap, true), boxes[0])
  assert.ok(boxes.every((b) => Math.abs(b.w - boxes[0].w) <= 1 && b.w < WINDOW_MIN.w))
  assert.ok(boxes[0].x + boxes[0].w <= boxes[1].x && boxes[1].x + boxes[1].w <= boxes[2].x)
  // A place may be dropped on there as anywhere.
  assert.deepEqual(dropTarget(saved, 'b', narrow, gap, boxes[1].x + boxes[1].w / 2, 400), { at: 'p10' })
})

test('the automatic columns name each place by its window; a chosen one comes first', () => {
  assert.deepEqual(windowsOf(resolveColumns(ws, area, gap, true)!), [['a'], ['b', 'c']])
  const saved = { ...ws, arrangement: cols([undefined], [undefined], [undefined]) }
  assert.equal(resolveColumns(saved, area, gap, true), saved.arrangement)
  assert.equal(resolveColumns(ws, area, gap, false), undefined)
})

test('what a pointer is over: an edge where none is chosen, a place or beside one where one is', () => {
  assert.deepEqual(dropTarget(ws, 'a', area, gap, 2, 400), { edge: 'left' })
  assert.deepEqual(dropTarget(ws, 'a', area, gap, 2, 33), { edge: 'left', end: 'top' })
  assert.equal(dropTarget(ws, 'a', area, gap, 600, 400), undefined)
  const two = { ...ws, arrangement: cols(['a'], ['b']) }
  assert.deepEqual(dropTarget(two, 'c', area, gap, 1510, 400), { at: 'p10', side: 'right' })
  assert.deepEqual(dropTarget(two, 'c', area, gap, 1100, 840), { at: 'p10', side: 'bottom' })
  assert.deepEqual(dropTarget(two, 'c', area, gap, 1100, 400), { at: 'p10' })
  // An arranged window over another exchanges with it, never divides it; over itself, nothing.
  assert.deepEqual(dropTarget(two, 'a', area, gap, 1510, 400), { at: 'p10' })
  assert.equal(dropTarget(two, 'a', area, gap, 400, 400), undefined)
  assert.equal(dropTarget({ ...two, arrangement: cols(['a'], ['b'], ['c'], [undefined], [undefined], [undefined], [undefined]) }, 'a', { ...area, width: 800 }, gap, 2, 400), undefined)
})

test('a drop at the lower edge of a left place goes under it, not into the right column', () => {
  const arrangement = cols(['a', 'b'], ['c', 'd'])
  const extra = { ...ws, windows: [...ws.windows, { ...ws.windows[0], id: 'd' }, { ...ws.windows[0], id: 'e' }] }
  assert.deepEqual(dropTarget({ ...extra, arrangement }, 'e', { ...area, height: 1000 }, gap, 380, 527), { at: 'p00', side: 'bottom' })
})

test('a line pressed and let go, or moved and back, gives the arrangement itself: weights made again would drift', () => {
  const cs = [{ w: 1.37, rows: [{ id: 'x', window: 'a', h: 0.71 }, { id: 'y', window: 'b', h: 1.29 }] }, { rows: [{ id: 'z', window: 'c' }] }]
  assert.equal(resizeColumns(cs, area, gap, WINDOW_MIN.h, 0, 0, 'e', 0), cs)
  assert.equal(resizeColumns(cs, area, gap, WINDOW_MIN.h, 0, 0, 's', 0), cs)
  assert.notEqual(resizeColumns(cs, area, gap, WINDOW_MIN.h, 0, 0, 'e', 40), cs)
})

test('a line across is the same whichever row of its column names it', () => {
  const cs = presetColumns('main', counter())
  assert.deepEqual(
    resizeColumns(cs, area, gap, WINDOW_MIN.h, 0, 1, 'e', 32),
    resizeColumns(cs, area, gap, WINDOW_MIN.h, 0, 0, 'e', 32),
  )
  assert.deepEqual(placeOf(cs, { place: 'new:3' }), { col: 1, row: 1, place: cs[1].rows[1] })
})

test('weights however small keep their proportion: a line not moved changes nothing, one moved moves as far as asked', () => {
  const cs: WindowColumn[] = [{ w: 0.000001, rows: [{ id: 'x', window: 'a' }] }, { w: 0.0000014, rows: [{ id: 'y', window: 'b' }] }]
  assert.equal(resizeColumns(cs, area, gap, WINDOW_MIN.h, 0, 0, 'e', 0), cs)
  const before = columnBoxes(cs, area, gap),
    after = columnBoxes(resizeColumns(cs, area, gap, WINDOW_MIN.h, 0, 0, 'e', 30), area, gap)
  assert.equal(after[0].w, before[0].w + 30)
})

test("a pointer in a place by its edge is over that place, not in the gap of the one beside it", () => {
  const two = { ...ws, arrangement: cols(['a'], [undefined]) }
  const right = columnBoxes(two.arrangement, area, gap, WINDOW_MIN.h)[1]
  assert.deepEqual(dropTarget(two, 'c', area, gap, right.x + 1, 400), { at: 'p10' })
})


test('a zoomed window has one box, the area within the gap, whether it floats or is arranged', () => {
  const zoomed = { ...ws.windows[0], zoomed: true }
  const floating = windowBox({ ...ws, windows: [zoomed] }, zoomed, area, gap, false)
  const arranged = windowBox({ ...ws, windows: [zoomed], arrangement: cols(['a']) }, zoomed, area, gap, false)
  assert.deepEqual(floating, arranged)
  assert.deepEqual(floating, { x: area.left + gap, y: area.top + gap, w: area.width - 2 * gap, h: area.height - 2 * gap })
})

test('a window in picture-in-picture is drawn small in the corner, its own box kept, and a size takes it out', () => {
  const small = { ...ws.windows[0], box: { x: 10, y: 10, w: 600, h: 400 }, pip: true }
  const b = windowBox({ ...ws, windows: [small] }, small, area, gap, false)
  assert.deepEqual([b.x + b.w, b.y + b.h], [area.left + area.width - gap, area.top + area.height - gap])
  const moved = reduce({ ...ws, windows: [small] }, { type: 'size', id: small.id, box: { ...small.box, x: 20, y: 30 } }).windows[0]
  assert.deepEqual([moved.pip, moved.box], [false, { x: 20, y: 30, w: 600, h: 400 }])
})

test('a window put in picture-in-picture leaves the place it held in a chosen arrangement', () => {
  const two = { ...ws, arrangement: cols(['a'], ['b']) }
  const after = reduce(two, { type: 'pip', id: 'a', pip: true })
  assert.equal(placeOf(after.arrangement!, { window: 'a' }), undefined)
})
