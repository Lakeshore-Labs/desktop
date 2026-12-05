// Shared column geometry for automatic and user-chosen window arrangements.
import { WINDOW_MIN, type Box } from './document.ts'
import type { Area } from './layout.ts'

const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0)
/** The least height of a place the shell arranges: a window side by side keeps its title and some of its page. */
export const ROW_MIN = 120
// The weights as sizes across `room`, none under `min`: those that would fall under it held at it,
// the rest sharing what is left as their weights say. Where the room cannot hold every one at `min`,
// all alike.
const held = (weights: number[], room: number, min: number): number[] => {
  if (min * weights.length > room) return weights.map(() => 1)
  const at = new Set<number>()
  for (;;) {
    const free = weights.reduce((a, w, i) => (at.has(i) ? a : a + w), 0),
      left = room - at.size * min
    const sizes = weights.map((w, i) => (at.has(i) ? min : (left * w) / free))
    const under = sizes.flatMap((s, i) => (!at.has(i) && s < min ? [i] : []))
    if (!under.length) return at.size ? sizes : weights
    for (const i of under) at.add(i)
  }
}

// The start and the end of each span across `span` from `from`, as big as its weight but none under
// `min`, `gap` around and between, on whole pixels.
const spans = (from: number, span: number, weights: number[], gap: number, min: number) => {
  const room = span - gap * (weights.length + 1),
    w = held(weights, room, min),
    total = w.reduce((a, x) => a + x, 0)
  let sum = 0
  return w.map((x, k) => {
    const a = from + gap * (k + 1) + Math.round((room * sum) / total)
    sum += x
    return [a, from + gap * (k + 1) + Math.round((room * sum) / total)] as const
  })
}
// Two neighbours' sizes once the line between them has moved `by` px, each kept at least `min` where there is room.
export const moved = (a: number, b: number, by: number, min: number) => {
  const both = a + b,
    m = Math.min(min, both / 2),
    size = Math.min(Math.max(a + by, m), both - m)
  return [size, both - size] as const
}
// Weights in proportion to `sizes`, the sizes a line of spans is to be drawn at, summing to `total`, the last taking
// what is left: laid out again they give those sizes, none held at its smallest, so no line moves but the one meant
// to. Not rounded, so a weight however small keeps its proportion.
export const weighed = (sizes: number[], total: number) => {
  let left = total
  return sizes.map((s, i) => {
    const w = i === sizes.length - 1 ? left : (total * s) / sum(sizes)
    left -= w
    return w
  })
}

/** Reading order down each column, with the same gaps and minimum sizes; only the weights are read. */
export function columnBoxes(columns: { w?: number; rows: { h?: number }[] }[], area: Area, gap: number, minHeight = ROW_MIN): Box[] {
  const xs = spans(
    area.left,
    area.width,
    columns.map((c) => c.w ?? 1),
    gap,
    WINDOW_MIN.w,
  )
  return columns.flatMap((c, i) =>
    spans(
      area.top,
      area.height,
      c.rows.map((r) => r.h ?? 1),
      gap,
      minHeight,
    ).map(([y0, y1]) => ({ x: xs[i][0], y: y0, w: xs[i][1] - xs[i][0], h: y1 - y0 })),
  )
}
