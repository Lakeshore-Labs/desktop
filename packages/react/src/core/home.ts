// What stands on Home and in the dock, and the actions that change it, as a reducer over the document: a move goes
// between any two containers, so no one workspace holds it. A thing is an icon or a card, by its id, unique in the
// document. An action that may not be done, or changes nothing, gives none.
import { normalize, type Bp, type Card, type Cell, type Document, type HomeThing, type Icon, type Item } from './document.ts'
import { hasCell, overlaps, sameCell } from './layout.ts'

/** Where a thing stands: the dock, or the workspace of an id. */
export type Container = { dock: true } | { workspace: string }
/** Where in it: a cell of a workspace's grid at one screen size; or, in the dock, before the icon of an id, else last. */
export type Position = { bp: Bp; cell: Cell } | { before?: string }
type New<T> = Omit<T, 'id'> & { id?: string }
export type HomeAction =
  /** A new icon or card; where the container has one of the same entry and address, that one is answered instead, and a
   * card there takes the state given. The store gives it its id where the caller gives none. */
  | { type: 'add'; to: Container; at?: Position; thing: New<Icon> | New<Card> }
  | { type: 'move'; id: string; to: Container; at?: Position }
  | { type: 'remove'; id: string }
  /** Moved or sized on its own workspace's grid. */
  | { type: 'place'; id: string; bp: Bp; cell: Cell }
  /** What a card's renderer reports of it. */
  | { type: 'card'; id: string; state?: Record<string, unknown>; title?: string; detail?: string; address?: string }

type Of = { kind: HomeThing['kind']; entry?: string; item?: Item }
/** Whether two are the same thing to add twice: the same kind, entry and address. */
export const sameThing = (a: Of, b: Of) =>
  a.kind === b.kind && a.entry === b.entry && (a.item && normalize(a.item.address)) === (b.item && normalize(b.item.address))

/** The thing of an id and the container it stands in. */
export function findThing(d: Document, id: string): { thing: HomeThing; in: Container } | undefined {
  const icon = d.dock?.find((t) => t.id === id)
  if (icon) return { thing: icon, in: { dock: true } }
  for (const ws of d.workspaces) {
    const thing = ws.home?.find((t) => t.id === id)
    if (thing) return { thing, in: { workspace: ws.id } }
  }
}
/** What a container holds, in order; none where there is no such workspace. */
export const thingsIn = (d: Document, c: Container): HomeThing[] | undefined =>
  'dock' in c ? (d.dock ?? []) : d.workspaces.find((w) => w.id === c.workspace)?.home

const holding = (d: Document, c: Container, things: HomeThing[]): Document =>
  'dock' in c
    ? { ...d, dock: things as Icon[] }
    : { ...d, workspaces: d.workspaces.map((w) => (w.id === c.workspace ? { ...w, home: things } : w)) }

const same = (a: Container, b: Container) => ('dock' in a ? 'dock' in b : 'workspace' in b && a.workspace === b.workspace)

// The thing as it stands on a grid beside `others`: at the cell given; elsewhere it keeps no place that covers one there.
function onGrid<T extends HomeThing>(thing: T, others: HomeThing[], at?: Position): T {
  const kept = Object.entries(thing.cells ?? {}).map(([bp, c]) => {
    const covers = hasCell(c) && others.some((o) => { const t = o.cells?.[bp as Bp]; return hasCell(t) && overlaps(c, t) })
    return [bp, covers ? { w: c.w, h: c.h } : c]
  })
  const cells = { ...Object.fromEntries(kept), ...(at && 'cell' in at && { [at.bp]: at.cell }) }
  return Object.keys(cells).length ? { ...thing, cells } : thing
}

// The thing put in a container's list. In the dock, before the icon shown there of the id given, else after every icon,
// hidden ones too, so one of an entry not listed never moves under it.
function put(d: Document, to: Container, thing: HomeThing, at: Position | undefined, shown: (t: HomeThing) => boolean): Document | undefined {
  const there = thingsIn(d, to)
  if (!there) return
  if (!('dock' in to)) return holding(d, to, [...there, onGrid(thing, there, at)])
  if (thing.kind !== 'icon') return
  const before = at && 'before' in at ? there.findIndex((t) => t.id === at.before && shown(t)) : -1
  const { cells: _, ...icon } = thing
  return holding(d, to, there.toSpliced(before < 0 ? there.length : before, 0, icon))
}

/** The document after the action and the id of what it acted on, of the entries `listed`; none where it names what is
 * not shown, may not be done, or changes nothing (but `add`, which answers the one already there). */
export function reduceHome(
  d: Document,
  a: HomeAction,
  listed: (entry: string) => boolean,
): { doc: Document; id: string } | undefined {
  const shown = (t: { entry?: string }) => t.entry === undefined || listed(t.entry)
  if (a.type === 'add') {
    const { thing } = a,
      there = thingsIn(d, a.to)
    if (!there || !thing.id || !shown(thing) || ('dock' in a.to && thing.kind !== 'icon')) return
    const had = there.find((t) => sameThing(t, thing))
    if (had) {
      if (had.kind !== 'card' || thing.kind !== 'card' || !thing.state) return { doc: d, id: had.id }
      return { doc: holding(d, a.to, there.map((t) => (t === had ? { ...had, state: thing.state } : t))), id: had.id }
    }
    if (findThing(d, thing.id)) return
    const doc = put(d, a.to, thing as HomeThing, a.at, shown)
    return doc && { doc, id: thing.id }
  }
  const found = findThing(d, a.id)
  if (!found || !shown(found.thing)) return
  const { thing } = found,
    here = thingsIn(d, found.in)!
  const changed = (next: HomeThing) => ({ doc: holding(d, found.in, here.map((t) => (t === thing ? next : t))), id: a.id })
  const without = () => holding(d, found.in, here.filter((t) => t !== thing))
  switch (a.type) {
    case 'remove':
      return { doc: without(), id: a.id }
    case 'place':
      if ('dock' in found.in || sameCell(thing.cells?.[a.bp], a.cell)) return
      return changed({ ...thing, cells: { ...thing.cells, [a.bp]: a.cell } })
    case 'card': {
      if (thing.kind !== 'card') return
      const next: Card = {
        ...thing,
        ...(a.state && { state: a.state }),
        ...(a.title !== undefined && { title: a.title }),
        ...(a.detail !== undefined && { detail: a.detail }),
        ...(a.address !== undefined && { item: { ...thing.item, address: a.address } }),
      }
      return JSON.stringify(next) === JSON.stringify(thing) ? undefined : changed(next)
    }
    case 'move': {
      if (same(found.in, a.to) && !('dock' in a.to))
        return a.at && 'cell' in a.at ? reduceHome(d, { type: 'place', id: a.id, ...a.at }, listed) : undefined
      // Before itself is where it is.
      if (a.at && 'before' in a.at && a.at.before === a.id) return
      const doc = put(without(), a.to, thing, a.at, shown)
      if (!doc) return
      // A move that leaves the dock as it is shown changes nothing.
      const order = (x: Document) => JSON.stringify((x.dock ?? []).filter(shown).map((t) => t.id))
      return same(found.in, a.to) && order(doc) === order(d) ? undefined : { doc, id: a.id }
    }
  }
}
