// The actions on one workspace, as a reducer (WorkspaceAction lists them); and, by `evaluate`, the layout commands
// (arrange.ts). An action that changes nothing returns the workspace it was given, so a store can skip the save. A box
// the document may not hold is refused where every write is checked (`roundTrips`), but open's, which places the window
// itself.
import {
  CARD,
  MAX_CLOSED,
  normalize,
  entryKey,
  toFront,
  update,
  visibleWorkspace,
  WINDOW_MIN,
  type Box,
  type Bp,
  type Cell,
  type Item,
  type Open,
  type Size,
  type Workspace,
} from './document.ts'
import { placeOf, withoutWindow } from './tiling.ts'
import { hasCell, sameCell } from './layout.ts'
import { arrange, layoutActions, type LayoutAction } from './arrange.ts'

/** What a workspace's reducer does; `Action` adds the layout commands, which `evaluate` works out. */
export type WorkspaceAction =
  | {
      type: 'open'
      /** The id of the host's entry that opens it, which the new window keeps. */
      entry?: string
      /** The new window's or card's id: the store gives each one unique in the document. With none, nothing is made. */
      id?: string
      newWindow?: boolean
      activate?: boolean
      item: Item
      mode: 'window' | 'card'
      box?: Partial<Box>
      cell?: Size
      viewport: { w: number; h: number }
      /** The renderer's saved state of the new window, or of the card opened: an MCP app's tool arguments and result. */
      state?: Record<string, unknown>
    }
  | { type: 'close'; id: string }
  | { type: 'restore'; item: Item; entry?: string; id?: string }
  | { type: 'quit'; item: Item; entry?: string }
  /** The app's previous windows, those closed last, back in the workspace. */
  | { type: 'resume'; item: Item; entry?: string }
  | { type: 'state'; id: string; state?: Record<string, unknown>; title?: string; detail?: string }
  | { type: 'focus'; id: string }
  | { type: 'minimise'; id: string }
  | { type: 'size'; id: string; box: Box }
  /** Zoomed or not, as `zoomed` says, else the other way. */
  | { type: 'zoom'; id: string; zoomed?: boolean }
  | { type: 'pip'; id: string; pip: boolean }
  /** Out of the arrangement at its own box, or the box given; or back into it. */
  | { type: 'float'; id: string; floating: boolean; box?: Box }
  | { type: 'placeCard'; id: string; bp: Bp; cell: Cell }
  | { type: 'placeIcon'; id: string; bp: Bp; cell: Cell }
  /** An icon for the item, as the entry given, unless the workspace has one of the same entry and address. The store
   * gives it its id and its entry where the caller gives none. */
  | { type: 'addIcon'; item: Item; entry?: string; id?: string }
  | { type: 'removeIcon'; id: string }
  | { type: 'navigated'; id: string; address: string }
export type Action = WorkspaceAction | LayoutAction
const isLayout = (a: Action): a is LayoutAction => layoutActions.has(a.type)

// Every window, card and icon has its own identity: its id, unique in the document. Opening a card of an entry and
// address already there brings that one forward, and adding an icon of one adds none; a move may leave two together,
// each its own.
/** An item and the entry it is opened as. */
export type Of = { entry?: string; item: Item }
/** Whether an icon is of the same entry and address: adding one where such an icon is adds none. */
export const sameIcon = (i: Of, of: Of) => i.entry === of.entry && normalize(i.item.address) === normalize(of.item.address)
export const previousWindows = (ws: Workspace, of: Of) => (ws.previous ?? []).filter((o) => entryKey(o) === entryKey(of))
export const sameGroup = (o: Open, of: Of, mode: Open['mode']) =>
  o.mode === mode &&
  (mode === 'window'
    ? entryKey(o) === entryKey(of)
    : o.entry === of.entry && normalize(o.item.address) === normalize(of.item.address))

/** The front item: the last window not minimised, else the last card. */
export const front = (ws: Workspace): Open | undefined =>
  ws.open.findLast((o) => o.mode === 'window' && !o.minimised) ?? ws.open.findLast((o) => o.mode === 'card')

// Each new window a step down and right of the last, none under the dock, as a desktop stacks them;
// never smaller than WINDOW_MIN, raised to stay clear of the dock where the screen is too short for
// the step, and past it where the screen is shorter still. A screen whose size is not a number has none.
function placeNew(ws: Workspace, viewport: { w: number; h: number }, given?: Partial<Box>): Box {
  const n = ws.open.filter((o) => o.mode === 'window' && !o.minimised).length % 6
  const [vw, vh] = [viewport.w, viewport.h].map((v) => (Number.isFinite(v) ? v : 0))
  const room = vh - 100,
    step = 48 + n * 26
  const w = Math.max(WINDOW_MIN.w, Math.min(1180, Math.round(vw * 0.72)))
  const h = Math.max(WINDOW_MIN.h, Math.min(820, Math.round((vh - 120) * 0.9), room - step))
  return { x: Math.round((vw - w) / 2) - 60 + n * 30, y: Math.max(48, Math.min(step, room - h)), w, h, ...given }
}
// A box an open may place its window at: each of x, y, w and h it gives a finite number, a size more than none.
const isValidBox = (b: Partial<Box>) =>
  (['x', 'y', 'w', 'h'] as const).every((k) => !(k in b) || Number.isFinite(b[k])) && (b.w ?? 1) > 0 && (b.h ?? 1) > 0

const isFront = (open: Open[], o: Open) => toFront(open, o).every((x, i) => x === open[i])

// Closed, it remembers the place it held, by the place's id.
const archived = (ws: Workspace, o: Open): Open => {
  const held = ws.arrangement && placeOf(ws.arrangement, { window: o.id })
  return held ? { ...o, place: held.place.id } : o
}
function recovered(ws: Workspace, saved: Open): Workspace {
  // Its own id again, last in the tiling order as one opened now; none where a window here has that id (a document that broke it).
  if (ws.open.some((o) => o.id === saved.id)) return ws
  // Back in the place it held where that place is still there and empty, however the columns moved since.
  const { place, ...content } = saved,
    id = saved.id,
    held = place !== undefined && ws.arrangement ? placeOf(ws.arrangement, { place }) : undefined
  const arrangement =
    held && !held.place.window
      ? ws.arrangement!.map((c) => ({ ...c, rows: c.rows.map((r) => (r.id === place ? { ...r, window: id } : r)) }))
      : ws.arrangement
  return { ...ws, arrangement, order: [...(ws.order ?? []), id], open: [...ws.open, { ...content, id }] }
}
/** The app's previous windows back in the workspace, none kept; the last of them is shown even if the set was all minimised. */
function resumed(ws: Workspace, of: Of): Workspace {
  const previous = previousWindows(ws, of)
  if (!previous.length) return ws
  let next: Workspace = {
    ...ws,
    previous: (ws.previous ?? []).filter((o) => !previous.includes(o)),
    closed: (ws.closed ?? []).filter((o) => !previous.some((p) => p.id === o.id)),
  }
  for (const saved of previous) next = recovered(next, saved)
  const last = next.open.at(-1)!
  return { ...next, open: next.open.map((o) => (o === last ? { ...o, minimised: false } : o)) }
}

export function reduce(ws: Workspace, a: WorkspaceAction): Workspace {
  switch (a.type) {
    case 'open': {
      // A new window or card takes the id it is given (the store gives each one unique in the document): none, none.
      if (!a.id) return ws
      const existing =
        a.newWindow && a.mode === 'window' ? undefined : ws.open.findLast((o) => sameGroup(o, a, a.mode))
      if (a.mode === 'card') {
        const cell = a.cell
          ? {
              w: a.cell.w ?? CARD.w,
              h: a.cell.h ?? CARD.h,
              ...(hasCell(a.cell) && { x: a.cell.x, y: a.cell.y }),
            }
          : { w: CARD.w, h: CARD.h }
        if (!existing)
          return {
            ...ws,
            open: toFront(ws.open, {
              id: a.id,
              item: a.item,
              ...(a.entry !== undefined && { entry: a.entry }),
              mode: 'card',
              minimised: false,
              cells: { desktop: cell },
              ...(a.state && { state: a.state }),
            }),
          }
        // A card is one per app and address: the one there shows what it is opened with now.
        const placed =
          a.cell && !sameCell(existing.cells?.desktop, { ...existing.cells?.desktop, ...cell })
            ? { ...existing, cells: { ...existing.cells, desktop: { ...existing.cells?.desktop, ...cell } } }
            : existing
        const next = a.state ? { ...placed, state: a.state } : placed
        return next === existing && isFront(ws.open, existing) ? ws : { ...ws, open: toFront(ws.open, next) }
      }
      if (existing && a.activate) return reduce(ws, { type: 'focus', id: existing.id })
      const given = a.box && isValidBox(a.box) ? a.box : undefined
      if (!existing) {
        if (!a.newWindow && previousWindows(ws, a).length) return reduce(resumed(ws, a), a) // its previous windows back, then activated
        return {
          ...ws,
          order: [...(ws.order ?? []), a.id],
          open: [
            ...ws.open,
            {
              id: a.id,
              item: a.item,
              ...(a.entry !== undefined && { entry: a.entry }),
              mode: 'window',
              minimised: false,
              box: placeNew(ws, a.viewport, given),
              ...(a.state && { state: a.state }),
            },
          ],
        }
      }
      const unchanged =
        !existing.minimised &&
        normalize(existing.item.address) === normalize(a.item.address) &&
        (!given || (sameCell(existing.box, { ...existing.box, ...given }) && !existing.zoomed))
      const placed = given ? withoutWindow(ws, existing.id) : ws
      if (unchanged && isFront(ws.open, existing)) return placed
      return {
        ...placed,
        open: toFront(ws.open, {
          ...existing,
          item: a.item,
          minimised: false,
          ...(given && {
            box: { ...(existing.box ?? placeNew(ws, a.viewport)), ...given },
            zoomed: false,
          }),
        }),
      }
    }
    case 'close': {
      const removed = ws.open.find((o) => o.id === a.id)
      if (!removed) return ws
      return {
        ...withoutWindow(ws, removed.id),
        open: ws.open.filter((o) => o !== removed),
        ...(removed.mode === 'window' && {
          order: ws.order?.filter((id) => id !== removed.id),
          closed: [...(ws.closed ?? []), archived(ws, removed)].slice(-MAX_CLOSED),
          ...(!ws.open.some((o) => o !== removed && sameGroup(o, removed, 'window')) &&
            !previousWindows(ws, removed).length && { previous: [...(ws.previous ?? []), archived(ws, removed)] }),
        }),
      }
    }
    case 'restore': {
      const index = ws.closed?.findLastIndex((o) => entryKey(o) === entryKey(a) && (!a.id || o.id === a.id)) ?? -1
      if (index < 0) return ws
      const saved = ws.closed![index]
      const restored = recovered(ws, { ...saved, minimised: false })
      // One that could not come back (its id taken) stays in the history.
      if (restored === ws) return ws
      return {
        ...restored,
        closed: ws.closed!.filter((_, i) => i !== index),
        previous: (ws.previous ?? []).filter((o) => o.id !== saved.id),
      }
    }
    case 'quit': {
      const windows = ws.open.filter((o) => sameGroup(o, a, 'window'))
      if (!windows.length) return ws
      const saved = windows.map((o) => archived(ws, o))
      const placed = windows.reduce((w, o) => withoutWindow(w, o.id), ws)
      return {
        ...placed,
        open: ws.open.filter((o) => !windows.includes(o)),
        order: ws.order?.filter((id) => !windows.some((o) => o.id === id)),
        closed: [...(ws.closed ?? []), ...saved].slice(-MAX_CLOSED),
        ...(saved.length && {
          previous: [...(ws.previous ?? []).filter((o) => entryKey(o) !== entryKey(a)), ...saved],
        }),
      }
    }
    case 'resume':
      return resumed(ws, a)
    case 'state':
      return update(ws, a.id, (o) => {
        const next = {
          ...o,
          ...(a.state !== undefined && { state: a.state }),
          ...(a.title !== undefined && { title: a.title }),
          ...(a.detail !== undefined && { detail: a.detail }),
        }
        return JSON.stringify(o) === JSON.stringify(next) ? o : next
      })
    case 'focus': {
      const o = ws.open.find((o) => o.id === a.id)
      if (!o || (isFront(ws.open, o) && !o.minimised)) return ws
      return { ...ws, open: toFront(ws.open, o.minimised ? { ...o, minimised: false } : o) }
    }
    case 'minimise':
      return update(ws, a.id, (o) => (o.minimised ? o : { ...o, minimised: true }))
    case 'size':
      return withoutWindow(
        update(ws, a.id, (o) => (sameCell(o.box, a.box) && !o.zoomed && !o.pip ? o : { ...o, box: a.box, zoomed: false, pip: false })),
        a.id,
      )
    case 'zoom':
      return update(ws, a.id, (o) => {
        const zoomed = a.zoomed ?? !o.zoomed
        return !!o.zoomed === zoomed ? o : { ...o, zoomed }
      })
    case 'pip': {
      // In the corner it holds no place of a chosen arrangement, as a window floated out of one holds none.
      const next = update(ws, a.id, (o) => (!!o.pip === a.pip ? o : { ...o, pip: a.pip }))
      return a.pip ? withoutWindow(next, a.id) : next
    }
    case 'float':
      return update(a.floating ? withoutWindow(ws, a.id) : ws, a.id, (o) =>
        !!o.floating === a.floating && !o.zoomed && (!a.box || sameCell(o.box, a.box))
          ? o
          : { ...o, floating: a.floating || undefined, zoomed: false, ...(a.box && { box: a.box }) },
      )
    case 'placeCard':
      return update(ws, a.id, (o) =>
        sameCell(o.cells?.[a.bp], a.cell) ? o : { ...o, cells: { ...o.cells, [a.bp]: a.cell } },
      )
    case 'placeIcon':
      return ws.icons.some((i) => i.id === a.id && !sameCell(i.cells?.[a.bp], a.cell))
        ? { ...ws, icons: ws.icons.map((i) => (i.id === a.id ? { ...i, cells: { ...i.cells, [a.bp]: a.cell } } : i)) }
        : ws
    case 'addIcon':
      // One whose id an icon here has, shown or hidden, is not a new icon.
      return !a.id || ws.icons.some((i) => i.id === a.id || sameIcon(i, a))
        ? ws
        : { ...ws, icons: [...ws.icons, { id: a.id, item: a.item, ...(a.entry !== undefined && { entry: a.entry }) }] }
    case 'removeIcon': {
      const icons = ws.icons.filter((i) => i.id !== a.id)
      return icons.length === ws.icons.length ? ws : { ...ws, icons }
    }
    case 'navigated':
      return update(ws, a.id, (o) =>
        normalize(o.item.address) === normalize(a.address) ? o : { ...o, item: { ...o.item, address: a.address } },
      )
  }
}

/** The action as it may be applied to a workspace whose shown part is `shown` (`visibleWorkspace`): none where it names
 * a window, a card, an icon or an entry that is not shown, however late it comes (a drag let go, an animation's end, a
 * renderer's callback, a tool). One ranking, sizing or arranging windows names the shown ones alone. */
export function validAction(a: WorkspaceAction, shown: Workspace, listed: (entry: string) => boolean): WorkspaceAction | undefined {
  const entry = (e?: string) => e === undefined || listed(e)
  switch (a.type) {
    case 'open':
    case 'quit':
    case 'resume':
    case 'addIcon':
      return entry(a.entry) ? a : undefined
    case 'restore':
      return entry(a.entry) && (a.id === undefined || !!shown.closed?.some((o) => o.id === a.id)) ? a : undefined
    case 'placeIcon':
    case 'removeIcon':
      return shown.icons.some((i) => i.id === a.id) ? a : undefined
    default:
      return shown.open.some((o) => o.id === a.id) ? a : undefined
  }
}

/** The id of what an action acted on, from the workspace before it and after: the window or card it made, else the one
 * it brought forward (the one the reducer chose); the icon it added, else the one of its entry and address there; the
 * window it restored or brought back; the one it named; none where it made, chose or brought back none. */
export function actedOn(before: Workspace, after: Workspace, a: WorkspaceAction): string | undefined {
  const had = new Set(before.open.map((o) => o.id)),
    came = after.open.filter((o) => !had.has(o.id))
  switch (a.type) {
    case 'open':
      return came.some((o) => o.id === a.id)
        ? a.id
        : a.newWindow && a.mode === 'window'
          ? undefined
          : // One brought back with its app's previous windows, the last of them; else the one already there.
            (came.findLast((o) => sameGroup(o, a, a.mode)) ?? before.open.findLast((o) => sameGroup(o, a, a.mode)))?.id
    case 'addIcon':
      return after.icons.some((i) => i.id === a.id) && !before.icons.some((i) => i.id === a.id)
        ? a.id
        : before.icons.find((i) => sameIcon(i, a))?.id
    case 'restore':
    case 'resume':
      return came.findLast((o) => o.mode === 'window' && (a.type === 'resume' || a.id === undefined || o.id === a.id))?.id
    case 'quit':
      return undefined
    default:
      return a.id
  }
}

/** What an action does to a saved workspace of which only the entries `listed` are shown: the workspace after it and
 * the id of what it acted on; none where it may not be done, or is a layout command that changes nothing drawn. The one
 * place both a gesture's preview and the store's dispatch ask, so what a preview draws is what is saved. `newId` gives
 * each new place in an arrangement its id. */
export function evaluate(
  ws: Workspace,
  listed: (entry: string) => boolean,
  a: Action,
  newId: () => string,
): { ws: Workspace; id?: string } | undefined {
  const shown = visibleWorkspace(ws, listed)
  // A window not shown is out of the layout, as a closed one is: every action reads the arrangement without it, and one
  // that changes the arrangement writes it so. One that leaves the arrangement as it is leaves it saved as it is.
  const base = shown.arrangement === ws.arrangement ? ws : { ...ws, arrangement: shown.arrangement }
  const saved = (next: Workspace) =>
    next === base ? ws : next.arrangement === base.arrangement && base !== ws ? { ...next, arrangement: ws.arrangement } : next
  if (isLayout(a)) {
    const next = saved(arrange(base, shown, a, newId))
    return next === ws ? undefined : { ws: next, ...(a.type !== 'release' && { id: a.id }) }
  }
  const valid = validAction(a, shown, listed)
  if (!valid) return
  const next = saved(reduce(base, valid))
  return { ws: next, id: actedOn(ws, next, valid) }
}
