// Window columns: a chosen arrangement's places, each with an id of its own, and the automatic one worked out from the
// windows; their boxes, a line between them moved, and what a pointer is over. What a command does with them is
// `arrange.ts`'s.
import { WINDOW_MIN, type Open, type Place, type WindowColumn, type Workspace } from './document.ts'
import { columnBoxes, moved, ROW_MIN, weighed } from './columns.ts'
import { arranged, automaticColumns, fit, SIDE, SPLIT, type Area } from './layout.ts'

export type SnapLayout = 'halves' | 'thirds' | 'main' | 'quarters'
export type Side = 'left' | 'right' | 'top' | 'bottom'
export const presets: Record<SnapLayout, number[]> = {
  halves: [1, 1],
  thirds: [1, 1, 1],
  main: [1, 2],
  quarters: [2, 2],
}
/** A preset's columns, every place empty, each with an id `newId` gives. */
export const presetColumns = (name: SnapLayout, newId: () => string): WindowColumn[] =>
  presets[name].map((n) => ({ rows: Array.from({ length: n }, () => ({ id: newId() })) }))
/** Where the window is in the columns, or the place with that id: its column and row. */
export const placeOf = (cs: WindowColumn[], by: { window: string } | { place: string }) => {
  for (let col = 0; col < cs.length; col++) {
    const row = cs[col].rows.findIndex((r) => ('window' in by ? r.window === by.window : r.id === by.place))
    if (row >= 0) return { col, row, place: cs[col].rows[row] }
  }
}
/** Where Ctrl+Alt with Left or Right (`dx`) puts a window in a chosen layout, as Windows' Win+Arrow does: one placed
 * moves to the column beside it, in its own row or that column's last; a floating one takes the first place of the
 * column on that side. None past the last column. */
export const placeBeside = (cs: WindowColumn[], window: string, dx: number): Place | undefined => {
  const at = placeOf(cs, { window })
  if (!at) return (dx < 0 ? cs[0] : cs[cs.length - 1]).rows[0]
  const col = cs[at.col + Math.sign(dx)]
  return col?.rows[Math.min(at.row, col.rows.length - 1)]
}
/** The columns a workspace's windows are drawn in: its chosen arrangement, else, where the shell arranges them, the
 * automatic one, each place named by its window; none, floating windows. A chosen arrangement on a screen too small for
 * it is drawn all the same, each place narrower than a window's least size, as i3 and Windows shrink tiles. */
export function resolveColumns(ws: Workspace, area: Area, gap: number, automatic: boolean): WindowColumn[] | undefined {
  if (ws.arrangement) return ws.arrangement
  if (automatic) return automaticColumns(arranged(ws), area, gap)
}
/** The least height of a place: a chosen arrangement's, or the automatic one's, which keeps a title and some page. */
export const placeMin = (ws: Workspace) => (ws.arrangement ? WINDOW_MIN.h : ROW_MIN)

const PIP = { w: 380, h: 260 }
/** Where a window is drawn: zoomed, the whole area within the gap, whether it floats or is arranged; in picture-in-picture,
 * PIP's size in the area's bottom right corner; in its columns, its place; else its own box, fitted. */
export function windowBox(ws: Workspace, o: Open, area: Area, gap: number, automatic: boolean) {
  if (o.zoomed) return columnBoxes([{ rows: [{}] }], area, gap)[0]
  if (o.pip) return { x: area.left + area.width - PIP.w - gap, y: area.top + area.height - PIP.h - gap, ...PIP }
  const cs = resolveColumns(ws, area, gap, automatic)
  if (!cs) return fit(o, area)
  const at = cs.flatMap((c) => c.rows).findIndex((r) => r.window === o.id)
  return at < 0 ? fit(o, area) : columnBoxes(cs, area, gap, placeMin(ws))[at]
}

/** The workspace with the window out of its place, the place kept empty; minimise and zoom keep it there. */
export function withoutWindow(ws: Workspace, id: string): Workspace {
  if (!ws.arrangement || !placeOf(ws.arrangement, { window: id })) return ws
  return {
    ...ws,
    arrangement: ws.arrangement.map((c) => ({
      ...c,
      rows: c.rows.map((r) => (r.window === id ? withoutOccupant(r) : r)),
    })),
  }
}
const withoutOccupant = ({ window: _, ...place }: Place): Place => place

/** The window put in the place `at`: one in a place exchanges with what is there, one not in any takes it, what was there
 * going back to its own box. With `side`, a new place beside `at` (a new column left or right, or a new row over or
 * under, halving `at`), with the id `newId` gives. The columns themselves where `at` is not there or already holds it. */
export function placeInColumns(
  cs: WindowColumn[],
  id: string,
  at: string,
  side: Side | undefined,
  newId: () => string,
): WindowColumn[] {
  const target = placeOf(cs, { place: at }),
    source = placeOf(cs, { window: id })
  if (!target || target.place.window === id) return cs
  const next = cs.map((c) => ({ ...c, rows: c.rows.map((r) => ({ ...r })) }))
  const { col, row } = target
  if (source) {
    const from = next[source.col].rows[source.row]
    next[source.col].rows[source.row] = !side && target.place.window ? { ...from, window: target.place.window } : withoutOccupant(from)
  }
  if (!side) next[col].rows[row] = { ...next[col].rows[row], window: id }
  else if (side === 'left' || side === 'right')
    next.splice(col + (side === 'right' ? 1 : 0), 0, { w: cs[col].w, rows: [{ id: newId(), window: id }] })
  else {
    const h = (target.place.h ?? 1) / 2
    next[col].rows[row].h = h
    next[col].rows.splice(row + (side === 'bottom' ? 1 : 0), 0, { id: newId(), window: id, h })
  }
  return next
}

/** The line after column `col` (`e`), or under row `row` of it (`s`), moved `delta` px, every other line where it was;
 * `cs` itself where every place is drawn where it was (a line not moved, or held by the least sizes), as weights made
 * again from whole pixels would drift. */
export function resizeColumns(
  cs: WindowColumn[],
  area: Area,
  gap: number,
  min: number,
  col: number,
  row: number,
  side: 'e' | 's',
  delta: number,
): WindowColumn[] {
  // A line not moved changes nothing, however its weights would be written again.
  if (!delta || !Number.isFinite(delta)) return cs
  const boxes = columnBoxes(cs, area, gap, min)
  const alike = (next: WindowColumn[]) =>
    JSON.stringify(columnBoxes(next, area, gap, min)) === JSON.stringify(boxes) ? cs : next
  const first = cs.map((_, i) => cs.slice(0, i).reduce((a, c) => a + c.rows.length, 0))
  if (side === 'e') {
    const sizes = first.map((i) => boxes[i].w)
    ;[sizes[col], sizes[col + 1]] = moved(sizes[col], sizes[col + 1], delta, WINDOW_MIN.w)
    const weights = weighed(
      sizes,
      cs.reduce((a, c) => a + (c.w ?? 1), 0),
    )
    return alike(cs.map((c, i) => ({ ...c, w: weights[i] })))
  }
  const sizes = cs[col].rows.map((_, i) => boxes[first[col] + i].h)
  ;[sizes[row], sizes[row + 1]] = moved(sizes[row], sizes[row + 1], delta, min)
  const weights = weighed(
    sizes,
    cs[col].rows.reduce((a, r) => a + (r.h ?? 1), 0),
  )
  return alike(cs.map((c, i) => (i !== col ? c : { ...c, rows: c.rows.map((r, j) => ({ ...r, h: weights[j] })) })))
}

/** What a window's title let go at x, y over a workspace as shown would do: with a chosen arrangement, go into the place
 * there (`at`), or beside it (`side`, for a window not in the arrangement over one that holds another); with none, at an
 * edge of the area, start one (`edge`, and `end` at a corner). None: it stays where it is put. */
export type DropTarget =
  | { at: string; side?: Side }
  | { edge: 'left' | 'right'; end?: 'top' | 'bottom' }
export function dropTarget(ws: Workspace, id: string, area: Area, gap: number, x: number, y: number): DropTarget | undefined {
  const side = x < area.left + SIDE ? 'left' : x > area.left + area.width - SIDE ? 'right' : undefined
  const end = y < area.top + SIDE ? 'top' : y > area.top + area.height - SIDE ? 'bottom' : undefined
  const cs = ws.arrangement
  if (!cs) return side ? { edge: side, ...(end && { end }) } : undefined
  if (y < area.top && !side) return
  x = Math.max(area.left + gap, Math.min(area.left + area.width - gap, x))
  y = Math.max(area.top + gap, Math.min(area.top + area.height - gap, y))
  const boxes = columnBoxes(cs, area, gap, WINDOW_MIN.h),
    placed = !!placeOf(cs, { window: id }),
    places = cs.flatMap((c) => c.rows)
  // The place the pointer is in, else the one whose gap it is in: one place's edge never reaches into another.
  const within = (pad: number) =>
    places.findIndex((_, i) => {
      const b = boxes[i]
      return x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad
    })
  const at = within(0) >= 0 ? within(0) : within(gap + 1)
  if (at < 0) return
  const place = places[at],
    b = boxes[at]
  if (place.window === id) return
  // Arranged windows exchange places; only one not in the arrangement divides a place another holds.
  const split =
    place.window && !placed
      ? y < b.y + SPLIT
        ? 'top'
        : y > b.y + b.h - SPLIT
          ? 'bottom'
          : x < b.x + SPLIT
            ? 'left'
            : x > b.x + b.w - SPLIT
              ? 'right'
              : undefined
      : undefined
  return { at: place.id, ...(split && { side: split }) }
}
