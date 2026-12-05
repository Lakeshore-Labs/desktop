// What a layout command does to a saved workspace, given what of it is shown: the one place it is worked out, which a
// gesture's preview and its release both ask, so what is drawn while it lasts is what it saves.
//
// A command says what the person did (put this window in that place, move the line on this window's right 40 px), and
// is worked out on the workspace as it is when it is asked. A window that is not shown is out of the layout, as a closed
// one is: its place is empty to every command, and a command that changes the layout writes it without that window,
// which is placed again, as one opened, when its entry is listed again. A command that changes nothing drawn changes
// nothing, and then the saved workspace is left as it is.
import { toFront, update, type Open, type WindowColumn, type Workspace } from './document.ts'
import { arranged, type Area } from './layout.ts'
import {
  placeBeside,
  placeInColumns,
  placeMin,
  placeOf,
  presetColumns,
  resizeColumns,
  resolveColumns,
  windowBox,
  type Side,
  type SnapLayout,
} from './tiling.ts'
import { columnBoxes } from './columns.ts'

/** The area the windows are laid out in, the gap around them, and whether the shell arranges them itself. */
export type Geometry = { area: Area; gap: number; automatic: boolean }
/** A window's side: the line there is the one it moves. */
export type Line = 'n' | 's' | 'e' | 'w'
export type LayoutAction =
  /** Into the automatic arrangement's order before the window `before`, else last, out of floating and zoom. */
  | { type: 'join'; id: string; before?: string; geometry: Geometry }
  /** Two windows of the automatic arrangement exchange places. */
  | { type: 'swap'; id: string; with: string; geometry: Geometry }
  /** Into the chosen arrangement's place `at`, or a new place on its `side`. */
  | { type: 'place'; id: string; at: string; side?: Side; geometry: Geometry }
  /** A chosen arrangement begun from an edge: the halves, or the quarters at a corner, the window at that one; where the
   * shell arranges windows, the others in their order in the rest, else the rest empty. */
  | { type: 'edge'; id: string; side: 'left' | 'right'; end?: 'top' | 'bottom'; geometry: Geometry }
  /** A preset chosen from the menu: the window in its place `col`, `row`, the others shown in the rest. */
  | { type: 'preset'; layout: SnapLayout; id: string; col: number; row: number; geometry: Geometry }
  /** The chosen arrangement given up: the windows float, or the shell arranges them again. */
  | { type: 'release' }
  /** The line on the window's `edge` moved `by` px, right or down for more. */
  | { type: 'resize'; id: string; edge: Line; by: number; geometry: Geometry }
  /** The line on the window's `edge` put back halfway between its two neighbours. */
  | { type: 'even'; id: string; edge: Line; geometry: Geometry }

/** What Ctrl+Alt with Left or Right (`dx`) does to a window, as Windows' Win+Arrow and Rectangle's halves do: where a
 * layout is chosen, into the place beside it that way; in the automatic arrangement, it swaps with the window beside
 * it; else the halves begin, the window in that one. None where it is at that side already. The keys and the agent's
 * `snap_window` both ask this. */
export function snapAction(ws: Workspace, id: string, dx: number, geometry: Geometry): LayoutAction | undefined {
  if (ws.arrangement) {
    const place = placeBeside(ws.arrangement, id, dx)
    return place && { type: 'place', id, at: place.id, geometry }
  }
  const cs = resolveColumns(ws, geometry.area, geometry.gap, geometry.automatic) ?? []
  if (!placeOf(cs, { window: id })) return { type: 'edge', id, side: dx < 0 ? 'left' : 'right', geometry }
  const to = placeBeside(cs, id, dx)
  return to && { type: 'swap', id, with: to.window!, geometry }
}

// Every layout command's type, a key each: one the union above names and this leaves out, or the other way, fails to
// compile.
const layoutTypes: Record<LayoutAction['type'], true> = {
  join: true,
  swap: true,
  place: true,
  edge: true,
  preset: true,
  release: true,
  resize: true,
  even: true,
}
export const layoutActions: ReadonlySet<string> = new Set(Object.keys(layoutTypes))

// In its place as the arrangement draws it: not floating, zoomed, in picture-in-picture or minimised.
const settled = (o: Open): Open => {
  const { floating: _, ...rest } = o
  return { ...rest, zoomed: false, pip: false, minimised: false }
}
// Out of its zoom: a window sized against its neighbours, or moved among them by a key, is in its place.
const unzoomed = (o: Open): Open => (o.zoomed ? { ...o, zoomed: false } : o)
// The window in front of every other.
const inFront = (ws: Workspace, id: string): Workspace => ({ ...ws, open: toFront(ws.open, ws.open.find((o) => o.id === id)!) })
// A preset's columns: those of the arrangement there where it has the preset's shape, emptied, so each place keeps its
// id (a closed window still comes back to its own); else new ones.
const presetFor = (ws: Workspace, layout: SnapLayout, newId: () => string): WindowColumn[] => {
  const fresh = presetColumns(layout, newId),
    was = ws.arrangement
  return was && was.length === fresh.length && was.every((c, i) => c.rows.length === fresh[i].rows.length)
    ? was.map((c) => ({ rows: c.rows.map((r) => ({ id: r.id })) }))
    : fresh
}
// The others a new layout takes, in its places after the window it is chosen for: those the automatic arrangement draws,
// in its order (a floating window stays floating, a minimised one minimised).
const fill = (cs: WindowColumn[], shown: Workspace, id: string) => {
  const others = arranged(shown).filter((o) => o.id !== id)
  for (const c of cs) for (const r of c.rows) if (!r.window && others.length) r.window = others.shift()!.id
}
// The chosen arrangement given, each window in it settled, the one named in front.
const chosen = (ws: Workspace, cs: WindowColumn[], id: string): Workspace => {
  const named = new Set(cs.flatMap((c) => c.rows.flatMap((r) => (r.window ? [r.window] : []))))
  return inFront({ ...ws, arrangement: cs, open: ws.open.map((o) => (named.has(o.id) ? settled(o) : o)) }, id)
}

// The line on a window's edge: the one after its column or under its row, as `resize` and `even` move it.
function lineOf(cs: WindowColumn[], at: { col: number; row: number }, edge: Line) {
  const across = edge === 'e' || edge === 'w'
  const col = at.col - (edge === 'w' ? 1 : 0),
    row = across ? 0 : at.row - (edge === 'n' ? 1 : 0)
  if (col < 0 || row < 0 || (across ? col >= cs.length - 1 : row >= cs[col].rows.length - 1)) return
  return { col, row, side: across ? ('e' as const) : ('s' as const) }
}
/** The workspace once the command is done, as `shown` (what of it is drawn) asks; the workspace itself where it may not
 * be done or changes nothing drawn. `ws` is the saved workspace as `evaluate` gives it, its arrangement without the
 * windows not shown. `newId` gives each new place its id. */
export function arrange(ws: Workspace, shown: Workspace, a: LayoutAction, newId: () => string): Workspace {
  const next = arrangedBy(ws, shown, a, newId)
  return next === ws || sameDrawn(shown, next, a.type === 'release' ? undefined : a.geometry) ? ws : next
}

function arrangedBy(ws: Workspace, shown: Workspace, a: LayoutAction, newId: () => string): Workspace {
  if (a.type === 'release') {
    if (!ws.arrangement) return ws
    const { arrangement: _, ...rest } = ws
    return rest
  }
  const g = a.geometry
  if (!shown.open.some((o) => o.id === a.id && o.mode === 'window')) return ws
  switch (a.type) {
    case 'join':
    case 'swap': {
      // The automatic arrangement's order as it is drawn decides; the saved order, hidden windows in it, is what changes.
      if (ws.arrangement || !g.automatic) return ws
      const drawn = arranged(shown).map((o) => o.id),
        saved = [...(ws.order ?? [])]
      if (a.type === 'swap') {
        if (!drawn.includes(a.id) || !drawn.includes(a.with) || a.id === a.with) return ws
        const i = saved.indexOf(a.id),
          j = saved.indexOf(a.with)
        ;[saved[i], saved[j]] = [saved[j], saved[i]]
        return update({ ...ws, order: saved }, a.id, unzoomed)
      }
      if (a.before !== undefined && (!drawn.includes(a.before) || a.before === a.id)) return ws
      const rest = saved.filter((id) => id !== a.id),
        at = a.before === undefined ? rest.length : rest.indexOf(a.before)
      return update({ ...ws, order: rest.toSpliced(at, 0, a.id) }, a.id, settled)
    }
    case 'place': {
      if (!ws.arrangement) return ws
      const cs = placeInColumns(ws.arrangement, a.id, a.at, a.side, newId)
      if (cs === ws.arrangement) return ws
      // The window placed is settled and in front; one it put out of its place keeps its own box.
      return inFront(update({ ...ws, arrangement: cs }, a.id, settled), a.id)
    }
    case 'edge': {
      if (ws.arrangement) return ws
      const cs = presetColumns(a.end ? 'quarters' : 'halves', newId),
        mine = cs[a.side === 'left' ? 0 : 1].rows[a.end === 'bottom' ? 1 : 0]
      mine.window = a.id
      // Where the shell arranges windows, those it arranges fill the rest; else the rest are left empty, for the windows
      // put there next, as Windows' Snap Assist offers them.
      if (g.automatic) fill(cs, shown, a.id)
      return chosen(ws, cs, a.id)
    }
    case 'preset': {
      const cs = presetFor(ws, a.layout, newId),
        mine = cs[a.col]?.rows[a.row]
      if (!mine) return ws
      mine.window = a.id
      fill(cs, shown, a.id)
      return chosen(ws, cs, a.id)
    }
    case 'resize':
    case 'even': {
      // The automatic arrangement is drawn as columns too: its line moves as a chosen one's does, and each window it
      // places takes its place's weights.
      const cs = resolveColumns(shown, g.area, g.gap, g.automatic) ?? [],
        at = placeOf(cs, { window: a.id })
      if (!at) return ws
      const line = lineOf(cs, at, a.edge)
      // Sized in its place, out of its zoom, though there is no line on that edge to move.
      if (!line) return update(ws, a.id, unzoomed)
      let by = a.type === 'resize' ? a.by : 0
      if (a.type === 'even') {
        const boxes = columnBoxes(cs, g.area, g.gap, placeMin(ws)),
          first = cs.slice(0, line.col).reduce((n, c) => n + c.rows.length, 0)
        const one = boxes[first + line.row],
          other = boxes[line.side === 'e' ? first + cs[line.col].rows.length : first + line.row + 1]
        by = line.side === 'e' ? (other.w - one.w) / 2 : (other.h - one.h) / 2
      }
      const next = resizeColumns(cs, g.area, g.gap, placeMin(ws), line.col, line.row, line.side, by)
      // Out of its zoom whether or not the line can move: it is sized in its place.
      if (next === cs) return update(ws, a.id, unzoomed)
      if (ws.arrangement) return update({ ...ws, arrangement: next }, a.id, unzoomed)
      // A column's width is every window's of it; a row's height its window's alone.
      const weights = new Map(
        next.flatMap((c, i) =>
          line.side === 'e' || i === line.col ? c.rows.map((r) => [r.window!, line.side === 'e' ? { w: c.w } : { h: r.h }] as const) : [],
        ),
      )
      const sized = { ...ws, open: ws.open.map((o) => (weights.has(o.id) ? { ...o, weight: { ...o.weight, ...weights.get(o.id) } } : o)) }
      return update(sized, a.id, unzoomed)
    }
  }
}

// What a layout draws, as the windows shown see it: whether an arrangement is chosen and its places, and each shown window's box (where
// the command carries the screen it is drawn on), state and the one in front. Two the same draw the same, however their
// weights or places' ids are written.
const drawnOf = (ws: Workspace, isShown: Set<string>, g?: Geometry) => {
  const view = { ...ws, open: ws.open.filter((o) => isShown.has(o.id)) }
  return JSON.stringify({
    chosen: !!ws.arrangement,
    // The chosen arrangement's places as drawn, empty ones too: a layout of other places is another layout.
    places: g && ws.arrangement ? columnBoxes(ws.arrangement, g.area, g.gap, placeMin(ws)) : null,
    windows: view.open
      .filter((o) => o.mode === 'window')
      .map((o) => [o.id, g && windowBox(view, o, g.area, g.gap, g.automatic), !!o.floating, !!o.zoomed, o.minimised]),
    front: view.open.at(-1)?.id ?? null,
  })
}
// Whether the saved workspace `next` draws as `shown` does.
function sameDrawn(shown: Workspace, next: Workspace, g?: Geometry): boolean {
  const isShown = new Set(shown.open.map((o) => o.id))
  return drawnOf(shown, isShown, g) === drawnOf(next, isShown, g)
}
