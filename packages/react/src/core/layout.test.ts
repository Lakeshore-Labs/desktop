import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WINDOW_MIN, type Box, type Open, type Weight, type Workspace } from './document.ts'
import {
  arranged,
  automaticColumns,
  desktopColumns,
  GRID,
  edgeAt,
  firstFree,
  fit,
  placementChanges,
  joinAt,
  settle,
  fitsRows,
  spread,
  type Area,
  type Arranged,
} from './layout.ts'
import { arrange, type Line } from './arrange.ts'
import { columnBoxes } from './columns.ts'

// `n` windows' boxes in the automatic arrangement, with their weights.
const columns = (n: number, area: Area, gap: number, weights: (Weight | undefined)[] = []) =>
  columnBoxes(
    automaticColumns(
      Array.from({ length: n }, (_, i) => ({ id: `w${i}`, weight: weights[i] })),
      area,
      gap,
    ),
    area,
    gap,
  )
// The automatic order once the line on window `id`'s `edge` is moved `by` px, or evened with none, gap 10.
const moveLine = (order: Arranged[], area: Area, id: string, edge: Line, by?: number): Arranged[] => {
  const ws: Workspace = {
    id: 'a',
    icons: [],
    order: order.map((o) => o.id),
    open: order.map((o) => ({ id: o.id, item: { address: 'x' }, mode: 'window', minimised: false, weight: o.weight })),
  }
  const geometry = { area, gap: 10, automatic: true }
  const next = arrange(ws, ws, by === undefined ? { type: 'even', id, edge, geometry } : { type: 'resize', id, edge, by, geometry }, () => 'p')
  return next === ws ? order : next.open.map((o) => ({ id: o.id, weight: o.weight }))
}

const area: Area = { top: 32, bottom: 80, left: 0, width: 1512, height: 833 }
const win = (box: Open['box'], extra: Partial<Open> = {}): Open => ({
  id: 'w',
  item: { address: 'http://a.example' },
  mode: 'window',
  minimised: false,
  box,
  ...extra,
})

test('desktop columns keep icons readable while a narrower layout leaves saved positions intact', () => {
  for (const width of [768, 936, 1280, 1920]) {
    const cols = desktopColumns(width)
    assert.ok(cols <= 12)
    assert.ok((width - GRID.padding * 2 - GRID.gap * (cols - 1)) / cols >= GRID.minWidth)
  }
  const saved = [
    { i: 'books', x: 10, y: 0, w: 1, h: 1 },
    { i: 'tasks', x: 11, y: 0, w: 1, h: 1 },
  ]
  const before = structuredClone(saved),
    fitted = settle(saved, undefined, desktopColumns(936))
  assert.ok(fitted.every((cell) => cell.x + cell.w <= desktopColumns(936)))
  assert.deepEqual(
    placementChanges(
      saved.map((cell) => ({ i: cell.i, cell })),
      fitted,
      fitted,
    ),
    [],
  )
  assert.deepEqual(saved, before)
  assert.deepEqual(settle(saved, undefined, desktopColumns(1440)), before)
})

test('a box off the area is drawn wholly inside it, as a screen edge or a sidebar keeps it', () => {
  const b = fit(win({ x: -900, y: 5000, w: 800, h: 600 }), area)
  assert.equal(b.x, 0)
  assert.equal(b.y, 32 + 833 - 600)
  // An area shrunk under a window, as a sidebar opened or widened does: the window moves in, its saved box kept.
  const c = fit(win({ x: 1000, y: 40, w: 800, h: 600 }), { ...area, width: 1200 })
  assert.equal(c.x + c.w, 1200)
})

test('an area smaller than the window takes the whole of it', () => {
  const small: Area = { top: 0, bottom: 0, left: 0, width: 300, height: 200 }
  assert.deepEqual(fit(win({ x: 5000, y: 5000, w: 800, h: 600 }), small), { x: 0, y: 0, w: 300, h: 200 })
})

test('firstFree fills left to right, then down', () => {
  assert.deepEqual(firstFree([], { w: 4, h: 3 }, 8), { x: 0, y: 0, w: 4, h: 3 })
  assert.deepEqual(firstFree([{ x: 0, y: 0, w: 4, h: 3 }], { w: 4, h: 3 }, 8), { x: 4, y: 0, w: 4, h: 3 })
  assert.deepEqual(
    firstFree(
      [
        { x: 0, y: 0, w: 4, h: 3 },
        { x: 4, y: 0, w: 4, h: 3 },
      ],
      { w: 4, h: 3 },
      8,
    ),
    { x: 0, y: 3, w: 4, h: 3 },
  )
})

test('settle pushes a covered cell down and never moves a cell up', () => {
  const out = settle(
    [
      { i: 'a', x: 0, y: 0, w: 4, h: 3 },
      { i: 'b', x: 2, y: 1, w: 4, h: 3 },
      { i: 'c', x: 0, y: 20, w: 2, h: 2 },
    ],
    'a',
    24,
  )
  assert.deepEqual(
    out.find((p) => p.i === 'a'),
    { i: 'a', x: 0, y: 0, w: 4, h: 3 },
  )
  assert.equal(out.find((p) => p.i === 'b')!.y, 3)
  assert.equal(out.find((p) => p.i === 'c')!.y, 20)
})

test('settle fits a smaller desktop without changing saved cells or overlapping, and never shrinks a card', () => {
  const saved = [
    { i: 'a', x: 0, y: 7, w: 4, h: 3 },
    { i: 'b', x: 4, y: 8, w: 4, h: 3 },
  ]
  const copy = structuredClone(saved)
  assert.deepEqual(settle(saved, undefined, 12, 4), [
    { i: 'a', x: 0, y: 1, w: 4, h: 3 },
    { i: 'b', x: 4, y: 1, w: 4, h: 3 },
  ])
  assert.deepEqual(saved, copy)
  const full = Array.from({ length: 4 }, (_, i) => ({ i: String(i), x: 0, y: i * 2, w: 2, h: 2 }))
  assert.deepEqual(
    settle(full, undefined, 4, 2),
    [
      { i: '0', x: 0, y: 0, w: 2, h: 2 },
      { i: '1', x: 2, y: 0, w: 2, h: 2 },
      { i: '2', x: 0, y: 4, w: 2, h: 2 },
      { i: '3', x: 0, y: 6, w: 2, h: 2 },
    ],
    'what does not fit stays its size, below the rows the screen holds',
  )
  // As a home screen keeps a widget its size (iOS, Android): a card taller than the screen is not made shorter.
  assert.deepEqual(settle([{ i: 'a', x: 0, y: 5, w: 2, h: 4 }], undefined, 4, 1), [{ i: 'a', x: 0, y: 5, w: 2, h: 4 }])
  assert.deepEqual(settle([{ i: 'a', x: 0, y: 7, w: 4, h: 9 }], undefined, 12, 4), [{ i: 'a', x: 0, y: 7, w: 4, h: 9 }])
})

test('a move fits the screen unless it puts something below the rows the screen holds that was not there before', () => {
  const before = [
    { i: 'a', x: 0, y: 0, w: 4, h: 2 },
    { i: 'b', x: 0, y: 2, w: 4, h: 2 },
    { i: 'c', x: 0, y: 6, w: 4, h: 2 },
  ]
  assert.ok(fitsRows(before, before, 4), 'what was already below stays there')
  assert.ok(fitsRows([{ ...before[0], x: 4 }, before[1], before[2]], before, 4))
  assert.ok(!fitsRows([before[0], { ...before[1], y: 3 }, before[2]], before, 4))
  assert.ok(fitsRows(before, before, Infinity))
})

test('settle keeps an overflow drag under the pointer and its place after saving', () => {
  const cells = [
    { i: 'a', x: 0, y: 0, w: 2, h: 2 },
    { i: 'b', x: 2, y: 0, w: 2, h: 2 },
    { i: 'c', x: 2, y: 2, w: 2, h: 2 },
  ]
  assert.deepEqual(settle(cells, 'c', 4, 2), cells)
  assert.deepEqual(settle(cells, undefined, 4, 2), cells)
})

const shape = (boxes: Box[]) => boxes.map((b) => `${b.x},${b.y}`)
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const island: Area = { top: 60, bottom: 0, left: 0, width: 1512, height: 885 }

test('columns: one whole, two halves, three as a half and two quarters, four as quarters', () => {
  const g = 10
  assert.deepEqual(columns(1, island, g), [{ x: 10, y: 70, w: 1492, h: 865 }])
  const [a, b] = columns(2, island, g)
  assert.deepEqual([a.x, a.w, b.x, b.x + b.w], [10, 741, 761, 1502])
  assert.equal(a.h, 865)
  const three = columns(3, island, g)
  assert.deepEqual(
    three.map((b) => [b.x, b.y]),
    [
      [10, 70],
      [761, 70],
      [761, 508],
    ],
  )
  assert.equal(three[0].h, 865)
  assert.equal(three[1].h + three[2].h + g, 865)
  assert.deepEqual(shape(columns(4, island, g)), ['10,70', '10,508', '761,70', '761,508'])
})

test('columns: the first column has the fewest, none narrower than a window may be, nothing overlaps, every gap the same', () => {
  for (const area of [island, { top: 60, bottom: 0, left: 0, width: 1280, height: 740 }])
    for (let n = 1; n <= 9; n++) {
      const boxes = columns(n, area, 10)
      assert.equal(boxes.length, n)
      for (const b of boxes) {
        assert.ok(b.w >= WINDOW_MIN.w, `${n} at ${area.width}: ${b.w} wide`)
        assert.ok(
          b.x >= area.left + 10 &&
            b.x + b.w <= area.left + area.width - 10 &&
            b.y >= area.top + 10 &&
            b.y + b.h <= area.top + area.height - 10,
        )
        assert.ok(boxes.every((c) => c === b || !overlap(b, c)))
      }
      const xs = [...new Set(boxes.map((b) => b.x))],
        perColumn = xs.map((x) => boxes.filter((b) => b.x === x).length)
      assert.deepEqual(
        perColumn,
        perColumn.toSorted((p, q) => p - q),
        `${n}: ${perColumn}`,
      )
      assert.ok(Math.max(...perColumn) - Math.min(...perColumn) <= 1)
      for (let i = 1; i < xs.length; i++) {
        const left = boxes.find((b) => b.x === xs[i - 1])!
        assert.equal(xs[i] - (left.x + left.w), 10)
      }
    }
})

test('columns: a narrow area is one column; nothing for none', () => {
  assert.deepEqual(
    columns(3, { top: 0, bottom: 0, left: 0, width: 600, height: 900 }, 8).map((b) => b.x),
    [8, 8, 8],
  )
  assert.deepEqual(columns(0, island, 10), [])
})

const ws = (...open: Partial<Open>[]): Workspace => ({
  id: 'w1',
  icons: [],
  open: open.map((o, i) => ({
    id: `window:${i + 1}`,
    item: { address: `http://${i}.example` },
    mode: 'window',
    minimised: false,
    ...o,
  })),
})

test('arranged: shown windows not floating, in the tiling order; cards and windows not in it never', () => {
  const w = { ...ws({}, {}, { floating: true }, { minimised: true }, {}, { mode: 'card' }, { id: 'window:10' }), order: ['window:2', 'window:1', 'window:3', 'window:4', 'window:5', 'window:10'] }
  assert.deepEqual(
    arranged(w).map((o) => o.id),
    ['window:2', 'window:1', 'window:5', 'window:10'],
  )
})

test('arranged: a window in picture-in-picture leaves the arrangement, as a floating one does', () => {
  const w = { ...ws({}, { pip: true }, {}), order: ['window:1', 'window:2', 'window:3'] }
  assert.deepEqual(arranged(w).map((o) => o.id), ['window:1', 'window:3'])
})

test('columns: weights widen a column and lengthen a window; left out they are 1, as before', () => {
  assert.deepEqual(columns(3, island, 10, [{}, {}, {}]), columns(3, island, 10))
  const [a, b] = columns(2, island, 10, [{ w: 2 }, { w: 1 }])
  assert.ok(Math.abs(a.w - 2 * b.w) <= 1, `${a.w} against ${b.w}`)
  assert.equal(b.x + b.w, 1502)
  const [, c, d] = columns(3, island, 10, [{}, { h: 3 }, { h: 1 }])
  assert.ok(Math.abs(c.h - 3 * d.h) <= 1)
  assert.equal(d.y + d.h, 935)
})

test("edgeAt: a side within SIDE px of it, the top within SIDE px of the screen's top and above the area", () => {
  assert.deepEqual(
    [
      edgeAt(4, 400, area),
      edgeAt(1500, 400, area),
      edgeAt(700, 30, area),
      edgeAt(700, 33, area),
      edgeAt(700, 400, area),
    ],
    ['left', 'right', 'top', undefined, undefined],
  )
  assert.deepEqual([edgeAt(700, 24, island), edgeAt(700, 40, island)], ['top', undefined])
  const bare = { ...area, top: 0 }
  assert.deepEqual([edgeAt(700, 2, bare), edgeAt(700, 5, bare)], ['top', undefined])
})

test('joinAt: the place whose layout puts the window under the pointer, kept a little inside it', () => {
  const rest = [{ id: 'a' }, { id: 'b' }],
    self = { id: 's' }
  // Put first, it is the left column; second, over the right; third, under it.
  assert.deepEqual(
    [
      [300, 500],
      [1100, 200],
      [1100, 800],
    ].map(([x, y]) => joinAt(rest, self, island, 10, x, y, 12)),
    [0, 1, 2],
  )
  assert.equal(joinAt(rest, self, island, 10, 756, 400, 12), -1) // in the gap
  assert.equal(joinAt(rest, self, island, 10, 765, 400, 12), -1) // inside, but too near the edge
  assert.equal(joinAt([], self, island, 10, 700, 500, 12), 0)
})

test('joinAt lays each order out with its weights: a wide window put first reaches past the middle', () => {
  const rest = [{ id: 'a' }, { id: 'b' }],
    wide = { id: 's', weight: { w: 3 } }
  assert.equal(joinAt(rest, { id: 's' }, island, 10, 800, 300, 12), 1)
  assert.equal(joinAt(rest, wide, island, 10, 800, 300, 12), 0)
  assert.equal(joinAt(rest, wide, island, 10, 1300, 800, 12), 2)
})

test("joinAt keeps the place it has while the window's box there holds the pointer", () => {
  // Notes made long by the line under it: by depth alone the place flips at y 503, deep inside Notes' own box.
  const [c, n, r] = moveLine([{ id: 'c' }, { id: 'n' }, { id: 'r' }], island, 'n', 's', 250)
  assert.deepEqual([joinAt([c, r], n, island, 10, 1100, 502, 12), joinAt([c, r], n, island, 10, 1100, 503, 12)], [1, 2])
  assert.deepEqual(
    [joinAt([c, r], n, island, 10, 1100, 503, 12, 1), joinAt([c, r], n, island, 10, 1100, 700, 12, 1)],
    [1, 1],
  )
  assert.equal(joinAt([c, r], n, island, 10, 1100, 800, 12, 1), 2) // out of its box, the deepest again
})

test('columns keeps every window at least ROW_MIN tall and every column WINDOW_MIN.w wide while the area holds them', () => {
  const [, short, tiny] = columns(3, island, 10, [{}, {}, { h: 0.05 }])
  assert.equal(tiny.h, 120)
  assert.equal(short.h + tiny.h, 855)
  const [wide, narrow] = columns(2, island, 10, [{ w: 3 }, { w: 0.2 }])
  assert.equal(narrow.w, WINDOW_MIN.w)
  assert.equal(wide.w + narrow.w, 1482)
  // Too many for the area at that size: all alike.
  assert.deepEqual(
    columns(3, { ...island, width: 600, height: 300 }, 10, [{}, { h: 3 }, { h: 0.1 }]).map((b) => b.h),
    [87, 86, 87],
  )
})

// The overview's area, as the desktop gives it under a strip of workspaces: 1400 wide, 640 tall.
const room: Area = { top: 160, bottom: 0, left: 40, width: 1400, height: 640 }
const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y

test('spread: nothing, then one window centred at no more than its own size', () => {
  assert.deepEqual(spread([], room, 16, 26), [])
  assert.deepEqual(spread([{ w: 800, h: 500 }], room, 16, 26), [{ x: 340, y: 217, w: 800, h: 500 }])
  const [big] = spread([{ w: 2800, h: 1600 }], room, 16, 26)
  assert.equal(big.h + 26, 640)
  assert.ok(Math.abs(big.w - big.h * 1.75) <= 1)
})

test('spread: side by side in a wide area, in rows in a tall one', () => {
  const two = spread(
    [
      { w: 600, h: 400 },
      { w: 600, h: 400 },
    ],
    room,
    16,
    26,
  )
  assert.deepEqual(
    two.map((b) => [b.x, b.y, b.w, b.h]),
    [
      [132, 267, 600, 400],
      [748, 267, 600, 400],
    ],
  )
  const tall = spread(Array(4).fill({ w: 400, h: 300 }), { ...room, width: 500, height: 2000 }, 16, 26)
  assert.deepEqual(
    tall.map((b) => b.x),
    [90, 90, 90, 90],
  )
  assert.ok(tall.every((b, i) => i === 0 || b.y >= tall[i - 1].y + 300 + 26 + 16))
})

test('spread: every window apart, inside the area with its name under it, its proportions kept, in reading order', () => {
  const sizes = [
    { w: 1180, h: 760 },
    { w: 720, h: 480 },
    { w: 420, h: 900 },
    { w: 900, h: 300 },
    { w: 640, h: 640 },
    { w: 1500, h: 900 },
    { w: 500, h: 380 },
  ]
  const boxes = spread(sizes, room, 16, 26)
  boxes.forEach((b, i) => {
    assert.ok(
      b.x >= room.left &&
        b.x + b.w <= room.left + room.width &&
        b.y >= room.top &&
        b.y + b.h + 26 <= room.top + room.height,
      `${i} inside`,
    )
    assert.ok(Math.abs(b.w * sizes[i].h - b.h * sizes[i].w) <= Math.max(sizes[i].w, sizes[i].h), `${i} proportions`)
    assert.ok(b.w <= sizes[i].w, `${i} no bigger`)
    boxes.slice(i + 1).forEach((c, j) => assert.ok(apart(b, c), `${i} and ${i + 1 + j} apart`))
    if (i) {
      const a = boxes[i - 1],
        next = b.x > a.x && b.y < a.y + a.h,
        below = b.y >= a.y + a.h + 26
      assert.ok(next || below, `${i} after ${i - 1}`)
    }
  })
  // One scale for all.
  const s = boxes[0].w / sizes[0].w
  assert.ok(boxes.every((b, i) => Math.abs(b.w - s * sizes[i].w) <= 1))
})

test('spread: rows balanced, the widest as narrow as it can be', () => {
  const boxes = spread(
    [
      { w: 300, h: 300 },
      { w: 300, h: 300 },
      { w: 900, h: 300 },
      { w: 300, h: 300 },
      { w: 300, h: 300 },
    ],
    { ...room, width: 1000, height: 1400 },
    16,
    26,
  )
  assert.deepEqual(
    boxes.map((b) => b.y),
    [boxes[0].y, boxes[0].y, boxes[2].y, boxes[3].y, boxes[3].y],
  )
  assert.ok(boxes[0].y < boxes[2].y && boxes[2].y < boxes[3].y)
})

// Ali's case: 1500 px, nine windows in three columns, the first column's weight 0.2, so it is held at
// WINDOW_MIN.w: drawn 10+420, 440+520, 970+520.
test('a line beside a column held at its smallest moves as far as it is dragged, and no other line moves', () => {
  const wide: Area = { top: 0, bottom: 0, left: 0, width: 1500, height: 900 }
  const order = Array.from({ length: 9 }, (_, i) => ({ id: `w${i}`, weight: { w: i < 3 ? 0.2 : 1 } }))
  const lines = (o: Arranged[]) => {
    const b = columns(
      9,
      wide,
      10,
      o.map((a) => a.weight),
    )
    return [0, 3, 6].map((i) => [b[i].x, b[i].w])
  }
  assert.deepEqual(lines(order), [
    [10, 420],
    [440, 520],
    [970, 520],
  ])
  for (const dx of [5, 10, 40])
    assert.deepEqual(
      lines(moveLine(order, wide, 'w0', 'e', dx)),
      [
        [10, 420 + dx],
        [440 + dx, 520 - dx],
        [970, 520],
      ],
      `by ${dx}`,
    )
  assert.deepEqual(
    lines(moveLine(order, wide, 'w0', 'e', -50)),
    [
      [10, 420],
      [440, 520],
      [970, 520],
    ],
    'never under the smallest',
  )
  assert.deepEqual(lines(moveLine(order, wide, 'w0', 'e')), [
    [10, 470],
    [490, 470],
    [970, 520],
  ])
  assert.deepEqual(
    lines(moveLine(moveLine(order, wide, 'w3', 'e', 33), wide, 'w3', 'e')).map(([x]) => x),
    [10, 440, 970],
  )
})

test('a line beside a window held at ROW_MIN moves as far as it is dragged, and no other line moves', () => {
  // Three columns of three; the first column's middle window held at 120 px between two of 370.
  const wide: Area = { top: 0, bottom: 0, left: 0, width: 1500, height: 900 }
  const order = Array.from({ length: 9 }, (_, i) => ({ id: `w${i}`, weight: { h: i === 1 ? 0.05 : 1 } }))
  const rows = (o: Arranged[]) =>
    columns(
      9,
      wide,
      10,
      o.map((a) => a.weight),
    )
      .slice(0, 4)
      .map((b) => [b.y, b.h])
  const next = rows(order)[3] // the next column's first window, which no move here touches
  assert.deepEqual(rows(order), [[10, 370], [390, 120], [520, 370], next])
  assert.deepEqual(rows(moveLine(order, wide, 'w0', 's', -5)), [[10, 365], [385, 125], [520, 370], next])
  assert.deepEqual(rows(moveLine(order, wide, 'w1', 's', 9)), [[10, 370], [390, 129], [529, 361], next])
  assert.deepEqual(rows(moveLine(order, wide, 'w0', 's')), [[10, 245], [265, 245], [520, 370], next])
})

test("an area too short to draw a column's windows in leaves the order as it is", () => {
  const order = Array.from({ length: 9 }, (_, i) => ({ id: `w${i}` }))
  for (const height of [40, 20, 0, -50]) {
    const flat: Area = { top: 0, bottom: 0, left: 0, width: 1500, height }
    assert.equal(moveLine(order, flat, 'w0', 's', 30), order, `${height}`)
    assert.equal(moveLine(order, flat, 'w1', 's'), order, `${height}`)
  }
})

test('gesture saves distinguish fitting, moving, resizing and first placement', () => {
  const saved = { i: 'card', x: 4, y: 7, w: 4, h: 9 }
  const fitted = { ...saved, y: 0, h: 4 }
  const entries = [{ i: 'card', cell: saved }]
  assert.deepEqual(
    placementChanges(entries, [fitted], [fitted], 'card'),
    [],
    'fitting alone never replaces saved geometry',
  )
  const moved = { ...fitted, x: 5 }
  assert.deepEqual(
    placementChanges(entries, [moved], [fitted], 'card'),
    [{ ...saved, x: 5, y: 0 }],
    'a move keeps saved dimensions',
  )
  assert.deepEqual(
    placementChanges(entries, [moved], [fitted], 'other'),
    [{ ...saved, x: 5, y: 0 }],
    'a pushed cell also keeps saved dimensions',
  )
  const resized = { ...fitted, h: 3 }
  assert.deepEqual(
    placementChanges(entries, [resized], [fitted], 'card'),
    [resized],
    'explicit resizing replaces dimensions',
  )
  assert.deepEqual(
    placementChanges([{ i: 'card', cell: { w: 4, h: 9 } }], [fitted], [fitted]),
    [{ ...fitted, h: 9 }],
    'one with no place saves its first cell at its own size, not the fit drawn',
  )
  const fresh = { i: 'card', x: 0, y: 0, w: 4, h: 3 }
  assert.deepEqual(
    placementChanges([{ i: 'card', cell: { w: 4, h: 3 } }], [{ ...fresh, w: 3 }], [fresh], 'card'),
    [{ ...fresh, w: 3 }],
    'a first resize of one with no place saves the size the user chose',
  )
  assert.deepEqual(
    placementChanges(entries, [saved], [fitted], 'card'),
    [],
    'returning to the saved geometry needs no write',
  )
  const wide = { i: 'card', x: 0, y: 0, w: 6, h: 2 },
    narrowed = { ...wide, w: 4 }
  assert.deepEqual(
    placementChanges([{ i: 'card', cell: wide }], [{ ...narrowed, h: 3 }], [narrowed], 'card'),
    [{ ...wide, h: 3 }],
    'a resize saves only the dimension it changed: the fitted width is not saved',
  )
})
