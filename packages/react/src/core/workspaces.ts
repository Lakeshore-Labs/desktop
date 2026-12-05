// The row of workspaces: add one, close one, reorder, and move an open item or an icon from one workspace to another,
// beside what is already there; and the dock's pins.
import { emptyWorkspace, MAX_CLOSED, MAX_WORKSPACES, type Bp, type Document, type Open, type WindowColumn, type Workspace } from './document.ts'
import { placeOf, withoutWindow } from './tiling.ts'
import { hasCell, overlaps } from './layout.ts'

/** A workspace of the id given after the last, where there is room. */
export const addWorkspace = (d: Document, id: string): Document =>
  d.workspaces.length >= MAX_WORKSPACES ? d : { ...d, workspaces: [...d.workspaces, emptyWorkspace(id)] }

/** Closing moves what the workspace holds, its windows, cards and icons, to the one before it (after it, for the first),
 * as a Space's windows go to another on closing it; then the later workspaces move down. The only one is not closed. */
export const closeWorkspace = (d: Document, n: number): Document => {
  if (n < 0 || n >= d.workspaces.length || d.workspaces.length < 2) return d
  const to = n === 0 ? 1 : n - 1,
    ws = d.workspaces[n]
  let moved = d
  // To a workspace there already: no id for a new one is needed.
  for (const o of ws.open) moved = moveToWorkspace(moved, n, to, { id: o.id }, '')
  for (const i of ws.icons) moved = moveToWorkspace(moved, n, to, { icon: i.id }, '')
  // What could be restored goes too: its closed and previous windows, each without the place it held here.
  const unplaced = (list?: Open[]) => (list ?? []).map(({ place: _, ...o }) => o)
  const history = (w: Workspace): Workspace => ({
    ...w,
    // Behind the receiving workspace's own, the ones the user lands with: the cap drops the removed one's oldest.
    closed: [...unplaced(ws.closed), ...(w.closed ?? [])].slice(-MAX_CLOSED),
    previous: [...(w.previous ?? []), ...unplaced(ws.previous)],
  })
  const kept = ws.closed?.length || ws.previous?.length
  return {
    ...moved,
    workspaces: moved.workspaces.flatMap((w, i) => (i === n ? [] : i === to && kept ? [history(w)] : [w])),
  }
}

export const reorder = (d: Document, from: number, to: number): Document => {
  const last = d.workspaces.length - 1
  if (from === to || from < 0 || to < 0 || from > last || to > last) return d
  return { ...d, workspaces: d.workspaces.toSpliced(from, 1).toSpliced(to, 0, d.workspaces[from]) }
}

/** Carries an open item or an icon, each by its id, from workspace `from` to `to`; past the last makes a new workspace,
 * of the id given. `shown` is the source's arrangement as drawn, without the windows not shown: a window taken out of its
 * place changes the layout, which is written without them, as every layout change is (`evaluate`). */
export function moveToWorkspace(
  d: Document,
  from: number,
  to: number,
  what: { id: string } | { icon: string },
  id: string,
  shown?: WindowColumn[],
): Document {
  if (from === to || from < 0 || from >= d.workspaces.length || to < 0 || to > d.workspaces.length) return d
  const base = to === d.workspaces.length ? addWorkspace(d, id) : d
  if (base.workspaces.length === d.workspaces.length && to === d.workspaces.length) return d // at the cap
  const src = base.workspaces[from]
  let taken: Workspace, given: (ws: Workspace) => Workspace
  if ('id' in what) {
    const o = src.open.find((o) => o.id === what.id)
    // None where the destination has its id (a document that broke it): no id names two.
    if (!o || base.workspaces[to].open.some((x) => x.id === o.id)) return d
    const held = src.arrangement && placeOf(src.arrangement, { window: o.id }),
      layout = held && shown ? { ...src, arrangement: shown } : src
    taken = { ...withoutWindow(layout, o.id), open: src.open.filter((x) => x !== o), order: src.order?.filter((x) => x !== o.id) }
    // It keeps its contents and its id, unless one there has that id, and replaces nothing there: it comes after
    // what is there, as one opened last.
    given = (ws) => {
      const occupied = [...ws.open.filter((x) => x.mode === 'card'), ...ws.icons]
      // A moved card keeps no place that covers an existing card or icon.
      const cells =
        o.cells &&
        Object.fromEntries(
          Object.entries(o.cells).map(([bp, c]) => [
            bp,
            hasCell(c) &&
            occupied.some((x) => {
              const other = x.cells?.[bp as Bp]
              return hasCell(other) && overlaps(c, other)
            })
              ? { w: c.w, h: c.h }
              : c,
          ]),
        )
      // A moved window is last in the tiling order there.
      return {
        ...ws,
        ...(o.mode === 'window' && { order: [...(ws.order ?? []), o.id] }),
        open: [...ws.open, { ...o, ...(cells && { cells }) }],
      }
    }
  } else {
    const icon = src.icons.find((i) => i.id === what.icon)
    if (!icon) return d
    taken = { ...src, icons: src.icons.filter((i) => i !== icon) }
    given = (ws) => ({ ...ws, icons: [...ws.icons, icon] })
  }
  return { ...base, workspaces: base.workspaces.map((ws, i) => (i === from ? taken : i === to ? given(ws) : ws)) }
}

/** The dock with the entry `id` pinned before the pin `before`, else last; one pinned moves there. As the dock shows it,
 * of the entries `listed`: `before` counts only where it is shown, and a move that leaves the pins shown as they are
 * changes nothing, so a pin of an entry not listed never moves under it. None for an entry not listed. */
export function pin(d: Document, id: string, before: string | undefined, listed: (entry: string) => boolean): Document {
  if (!listed(id)) return d
  const saved = d.pinned ?? [],
    shown = saved.filter(listed),
    at = before !== undefined && shown.includes(before) && before !== id ? before : undefined
  const rest = shown.filter((p) => p !== id),
    k = at === undefined ? rest.length : rest.indexOf(at)
  const next = rest.toSpliced(k, 0, id)
  if (next.length === shown.length && next.every((p, i) => p === shown[i])) return d
  // In the saved list: out of its place, then before `at`, else after every pin, hidden ones too.
  const others = saved.filter((p) => p !== id),
    j = at === undefined ? others.length : others.indexOf(at)
  return { ...d, pinned: others.toSpliced(j, 0, id) }
}

/** The dock without the entry `id`. */
// A hidden pin is not the user's to see, so not theirs to unpin.
export const unpin = (d: Document, id: string, listed: (entry: string) => boolean): Document =>
  listed(id) && d.pinned?.includes(id) ? { ...d, pinned: d.pinned.filter((p) => p !== id) } : d

