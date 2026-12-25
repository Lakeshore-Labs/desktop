// The layout math: where a window shows in the area, the windows arranged side by side, the grid's
// first free cell, and its push-aside.
import { columnBoxes } from './columns.ts'
import {
  CARD,
  COLS,
  WINDOW_MIN,
  type Box,
  type Cell,
  type Open,
  type Weight,
  type Size,
  type WindowColumn,
  type Workspace,
} from './document.ts'

/** The screen minus the bar and the dock: what windows may use. */
export type Area = { top: number; bottom: number; left: number; width: number; height: number }
export type Placed = Cell & { i: string }

export const GRID = { gap: 8, padding: 16, minWidth: 96 }
/** Fewer drawn columns in a narrow desktop; saved cells keep their original coordinates. */
export const desktopColumns = (width: number) =>
  Math.max(
    CARD.min,
    Math.min(COLS.desktop, Math.floor((width - 2 * GRID.padding + GRID.gap) / (GRID.minWidth + GRID.gap))),
  )

/** A window's own box, drawn wholly inside the area: the area's edge is the screen's or a sidebar's, and a window is under
 * neither. The saved box is kept, so a window shrunk or moved in when the area shrank is back where it was when the area
 * grows again. A zoomed or arranged window is placed by windowBox (tiling.ts). */
export function fit(o: Pick<Open, 'box'>, area: Area): Box {
  const full = { x: area.left, y: area.top, w: area.width, h: area.height }
  const box = o.box ?? full
  const w = Math.min(box.w, area.width),
    h = Math.min(box.h, area.height)
  const x = Math.min(Math.max(box.x, area.left), area.left + area.width - w)
  const y = Math.min(Math.max(box.y, area.top), area.top + area.height - h)
  return { x, y, w, h }
}

/** A window in an arrangement's order: its id and its weight. */
export type Arranged = { id: string; weight?: Weight }

/** The windows an arrangement places, in the workspace's tiling order: shown, not floating and not in picture-in-picture. */
export const arranged = (ws: Workspace): Open[] =>
  (ws.order ?? []).flatMap((id) => ws.windows.filter((o) => o.id === id && !o.minimised && !o.floating && !o.pip))

/** How many windows each column holds, first to last: as many columns as the square root of n, no
 * more than fit WINDOW_MIN.w each, never fewer than one; the first column has the fewest windows, so
 * the first window is the biggest. */
export function shape(n: number, area: Area, gap: number): number[] {
  if (n < 1) return []
  const c = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n)), Math.floor((area.width - gap) / (WINDOW_MIN.w + gap))))
  const base = Math.floor(n / c),
    extra = n % c
  return Array.from({ length: c }, (_, i) => base + (i >= c - extra ? 1 : 0))
}

/** The automatic arrangement's columns for an order: `shape`'s, each as wide as the mean of its windows' w weights, a
 * window as tall as its h weight among its column's, each place named by its window. */
export function automaticColumns(order: Arranged[], area: Area, gap: number): WindowColumn[] {
  let at = 0
  return shape(order.length, area, gap).map((n) => {
    const own = order.slice(at, (at += n))
    return { w: own.reduce((a, o) => a + (o.weight?.w ?? 1), 0) / own.length, rows: own.map((o) => ({ id: o.id, window: o.id, h: o.weight?.h })) }
  })
}

/** How near the area's side, or the screen's top, counts as at it, in px: where a held window tiles to that side. */
export const SIDE = 32
/** How far inside a place's edge, in px, a window let go there takes a new place beside it rather than this one. */
export const SPLIT = 56

/** The edge of the area the pointer is at: within SIDE px of the screen's top and no lower than the
 * area's top, or within SIDE px of a side. */
export function edgeAt(x: number, y: number, area: Area): 'top' | 'left' | 'right' | undefined {
  if (y <= Math.min(SIDE, area.top + 2)) return 'top'
  if (x <= area.left + SIDE) return 'left'
  if (x >= area.left + area.width - SIDE) return 'right'
}

/** The place `self` takes among `rest` with the pointer at x, y: `current` while `self`'s box there
 * still holds the pointer at least `inset` px inside; else, of the orders with `self` put k-th, the
 * one where its own box holds the pointer deepest, at least `inset` px inside; else -1. The same
 * pointer gives the same place whatever is shown, as each order is laid out with its weights. */
export function joinAt(
  rest: Arranged[],
  self: Arranged,
  area: Area,
  gap: number,
  x: number,
  y: number,
  inset = 0,
  current = -1,
): number {
  const depth = (k: number) => {
    const order = rest.toSpliced(k, 0, self),
      b = columnBoxes(automaticColumns(order, area, gap), area, gap)[k]
    return Math.min(x - b.x, b.x + b.w - x, y - b.y, b.y + b.h - y)
  }
  if (current >= 0 && current <= rest.length && depth(current) >= inset) return current
  let place = -1,
    deepest = -Infinity
  for (let k = 0; k <= rest.length; k++) {
    const d = depth(k)
    if (d >= inset && d > deepest) {
      place = k
      deepest = d
    }
  }
  return place
}

// The order split into r rows, each a run of it, the widest row as narrow as a split can make it.
const rowsOf = (ws: number[], r: number): number[][] => {
  const n = ws.length,
    upTo = ws.reduce((a, w) => [...a, a.at(-1)! + w], [0]),
    sum = (a: number, b: number) => upTo[b] - upTo[a]
  // widest[k][i]: the narrowest widest row of the first i split into k rows; cut[k][i] where its last row starts.
  const widest = Array.from({ length: r + 1 }, () => Array<number>(n + 1).fill(Infinity)),
    cut = widest.map((row) => row.map(() => 0))
  widest[0][0] = 0
  for (let k = 1; k <= r; k++)
    for (let i = k; i <= n; i++)
      for (let j = k - 1; j < i; j++) {
        const w = Math.max(widest[k - 1][j], sum(j, i))
        if (w < widest[k][i]) {
          widest[k][i] = w
          cut[k][i] = j
        }
      }
  const rows: number[][] = []
  for (let k = r, i = n; k > 0; i = cut[k][i], k--)
    rows.unshift(Array.from({ length: i - cut[k][i] }, (_, x) => cut[k][i] + x))
  return rows
}

/** Every window spread out in the area at once, none over another: in rows, in the order given,
 * each at its own proportions at one scale no more than 1, `gap` between, `label` px kept under each
 * for its name. Of the splits into 1 to n rows, each the one whose widest row is narrowest, the one
 * whose scale is largest, fewer rows on a tie; each row centred, the rows centred in the area, each
 * window centred in its row's height. Whole px. */
export function spread(sizes: { w: number; h: number }[], area: Area, gap: number, label: number): Box[] {
  let best: { s: number; rows: number[][] } | undefined
  for (let r = 1; r <= sizes.length; r++) {
    const rows = rowsOf(
      sizes.map((z) => z.w),
      r,
    )
    const across = Math.min(
      ...rows.map((row) => (area.width - gap * (row.length - 1)) / row.reduce((a, i) => a + sizes[i].w, 0)),
    )
    const down =
      (area.height - gap * (r - 1) - label * r) /
      rows.reduce((a, row) => a + Math.max(...row.map((i) => sizes[i].h)), 0)
    const s = Math.max(0.02, Math.min(1, across, down))
    if (!best || s > best.s + 1e-9) best = { s, rows }
  }
  if (!best) return []
  const { s, rows } = best,
    boxes: Box[] = []
  const tall = rows.map((row) => s * Math.max(...row.map((i) => sizes[i].h)))
  let y = area.top + (area.height - tall.reduce((a, h) => a + h + label, 0) - gap * (rows.length - 1)) / 2
  rows.forEach((row, k) => {
    let x = area.left + (area.width - row.reduce((a, i) => a + s * sizes[i].w, 0) - gap * (row.length - 1)) / 2
    for (const i of row) {
      const w = s * sizes[i].w,
        h = s * sizes[i].h
      boxes[i] = { x: Math.round(x), y: Math.round(y + (tall[k] - h) / 2), w: Math.round(w), h: Math.round(h) }
      x += w + gap
    }
    y += tall[k] + label + gap
  })
  return boxes
}

export const hasCell = (c?: Size): c is Cell => c?.x !== undefined && c?.y !== undefined
export const sameCell = (a?: Partial<Cell>, b?: Partial<Cell>) =>
  a?.x === b?.x && a?.y === b?.y && a?.w === b?.w && a?.h === b?.h

/** Save gesture changes, retaining each saved dimension unless the user resized it. */
export function placementChanges(
  entries: { i: string; cell?: Size }[],
  next: readonly Placed[],
  before: readonly Placed[],
  moved?: string,
): Placed[] {
  const changes: Placed[] = []
  for (const l of next) {
    const was = entries.find((e) => e.i === l.i)?.cell,
      drawn = before.find((p) => p.i === l.i)
    if (hasCell(was) && sameCell(drawn, l)) continue
    // A resize saves the dimension the user changed; the other keeps its own size, not a narrow screen's fit of it. One
    // with no place yet takes the cell it is drawn at, at its own size where it has one.
    const resized = l.i === moved && drawn
    const size = (k: 'w' | 'h') => (resized && drawn[k] !== l[k] ? l[k] : (was?.[k] ?? l[k]))
    const cell = { ...l, w: size('w'), h: size('h') }
    if (!hasCell(was) || !sameCell(was, cell)) changes.push(cell)
  }
  return changes
}

export const overlaps = (a: Cell, b: Cell) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** The first cell of `size` no taken cell covers, left to right then down. */
export function firstFree(taken: Cell[], size: Size, cols: number): Cell {
  const w = Math.min(size.w, cols)
  for (let y = 0; ; y++)
    for (let x = 0; x + w <= cols; x++) {
      const c = { x, y, w, h: size.h }
      if (!taken.some((t) => overlaps(t, c))) return c
    }
}

// The nearest free place in the visible rows; never covers another card or icon.
function nearestFree(taken: Cell[], near: Cell, cols: number, rows: number): Cell | undefined {
  let best: Cell | undefined,
    distance = Infinity
  for (let y = 0; y + near.h <= rows; y++)
    for (let x = 0; x + near.w <= cols; x++) {
      const d = (x - near.x) ** 2 + (y - near.y) ** 2
      if (d >= distance) continue
      const c = { ...near, x, y }
      if (!taken.some((p) => overlaps(p, c))) {
        best = c
        distance = d
      }
    }
  return best
}

/** Whether `next` keeps within the rows the screen holds all that `before` kept there: a move or a drop that would put
 * something below them is refused, as a full home screen page refuses one (iOS, Android). */
export const fitsRows = (next: readonly Placed[], before: readonly Placed[], rows: number) =>
  next.every((p) => p.y + p.h <= rows || before.some((b) => b.i === p.i && b.y + b.h > rows))

/** Push-aside, the cells moved first, each where it was put. Finite rows fit the display where a cell fits there at its size; what does not stays
 * its size below them. */
export function settle(layout: Placed[], moved: string | readonly string[] | undefined, cols: number, rows = Infinity): Placed[] {
  const fixed = layout.filter((p) => (typeof moved === 'string' ? p.i === moved : moved?.includes(p.i)))
  const order = [...fixed, ...layout.filter((p) => !fixed.includes(p)).sort((a, b) => a.y - b.y || a.x - b.x)]
  const placed: Placed[] = []
  for (const p of order) {
    let c = { ...p, w: Math.min(p.w, cols), x: Math.max(0, Math.min(p.x, cols - Math.min(p.w, cols))) }
    if (fixed.includes(p)) {
      placed.push(c)
      continue
    }
    if (Number.isFinite(rows)) {
      // Within the rows the screen holds where it fits there at its size; else below them, its size kept, as a home
      // screen never shrinks a widget to fit (iOS, Android).
      const found = nearestFree(placed, { ...c, y: Math.max(0, Math.min(c.y, rows - c.h)) }, cols, rows)
      c = found ? { ...p, ...found } : { ...c, y: Math.max(0, p.y) }
      if (!found) while (placed.some((q) => overlaps(q, c))) c.y++
    } else while (placed.some((q) => overlaps(q, c))) c.y++
    placed.push(c)
  }
  return layout.map((p) => placed.find((q) => q.i === p.i)!)
}
