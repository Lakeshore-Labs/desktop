// What stands on Home and in the dock, and the actions that change it, as a reducer over the document: a move goes
// between any two containers, so no one workspace holds it. A thing is an icon, a folder of icons or a card, by its id,
// unique in the document. An action that may not be done, or changes nothing, gives none.
import {
  normalize,
  refilled,
  shownThings,
  type Bp,
  type Card,
  type Cell,
  type DockThing,
  type Document,
  type Folder,
  type HomeThing,
  type Icon,
  type Item,
  type Listed,
} from './document.ts'
import { hasCell, overlaps, sameCell } from './layout.ts'

/** Where a thing stands: the dock, the workspace of an id, or the folder of one. */
export type Container = { dock: true } | { workspace: string } | { folder: string }
/** Where in it: a cell of a workspace's grid at one screen size; or, in the dock or a folder, before the icon of an id,
 * else last. */
export type Position = { bp: Bp; cell: Cell } | { before?: string }
type New<T> = Omit<T, 'id'> & { id?: string }
export type HomeAction =
  /** A new icon or card; where the container has one of the same entry and address, in a folder of its own too, that one
   * is answered instead, and a card there takes the state given. The store gives it its id where the caller gives none. */
  | { type: 'add'; to: Container; at?: Position; thing: New<Icon> | New<Card> }
  | { type: 'move'; id: string; to: Container; at?: Position }
  /** An icon, one there by its id or a new one, put with the one of `onto`: in a new folder in its place, of the id and
   * name given (the store gives the id); or last in it, where that is a folder. The folder is what is answered. */
  | { type: 'group'; icon: string | New<Icon>; onto: string; folder?: string; name?: string }
  /** The folder's icons in its place: the first where it was, the others beside it in the dock, and on Home where the grid
   * finds them room. */
  | { type: 'ungroup'; id: string }
  | { type: 'rename'; id: string; name: string }
  | { type: 'remove'; id: string }
  /** Moved or sized on its own workspace's grid. */
  | { type: 'place'; id: string; bp: Bp; cell: Cell }
  /** What a card's renderer reports of it. */
  | { type: 'card'; id: string; state?: Record<string, unknown>; title?: string; detail?: string; address?: string }

type Of = { kind: HomeThing['kind']; entry?: string; item?: Item; shortcut?: string }
/** Whether two are the same thing to add twice: the same kind, entry, address and shortcut. A folder is only itself. */
export const sameThing = (a: Of, b: Of) =>
  a.kind !== 'folder' && a.kind === b.kind && a.entry === b.entry && a.shortcut === b.shortcut && (a.item && normalize(a.item.address)) === (b.item && normalize(b.item.address))

/** The things of a list and the icons in its folders, each folder before its own. */
export const flat = (things: HomeThing[]): HomeThing[] => things.flatMap((t): HomeThing[] => (t.kind === 'folder' ? [t, ...t.icons] : [t]))

/** The thing of an id and the container it stands in. */
export function findThing(d: Document, id: string): { thing: HomeThing; in: Container } | undefined {
  const within = (things: HomeThing[], c: Container) => {
    for (const thing of things) {
      if (thing.id === id) return { thing, in: c }
      const inside = thing.kind === 'folder' && thing.icons.find((i) => i.id === id)
      if (inside) return { thing: inside, in: { folder: thing.id } }
    }
  }
  const docked = within(d.dock ?? [], { dock: true })
  if (docked) return docked
  for (const ws of d.workspaces) {
    const found = within(ws.home, { workspace: ws.id })
    if (found) return found
  }
}
/** What a container holds, in order; none where there is no such workspace or folder. */
export function thingsIn(d: Document, c: Container): HomeThing[] | undefined {
  if ('dock' in c) return d.dock ?? []
  if ('workspace' in c) return d.workspaces.find((w) => w.id === c.workspace)?.home
  const folder = findThing(d, c.folder)?.thing
  return folder?.kind === 'folder' ? folder.icons : undefined
}
/** Where a thing stands, the dock or a workspace: its folder's place for an icon in one. */
export function standsIn(d: Document, id: string): Exclude<Container, { folder: string }> | undefined {
  const c = findThing(d, id)?.in
  return c && 'folder' in c ? standsIn(d, c.folder) : c
}

// The document with a container's things as given. A folder left with fewer than two is no folder (`refilled`).
function holding(d: Document, c: Container, things: HomeThing[]): Document {
  if ('dock' in c) return { ...d, dock: things as DockThing[] }
  if ('workspace' in c) return { ...d, workspaces: d.workspaces.map((w) => (w.id === c.workspace ? { ...w, home: things } : w)) }
  const found = findThing(d, c.folder)!
  return replaced(d, c.folder, refilled(found.thing as Folder, things as Icon[]))
}
// The document with the thing of an id replaced, where it stands, by those given.
function replaced(d: Document, id: string, by: HomeThing[]): Document {
  const c = findThing(d, id)!.in
  return holding(d, c, thingsIn(d, c)!.flatMap((t) => (t.id === id ? by : [t])))
}

const sameContainer = (a: Container, b: Container) => JSON.stringify(a) === JSON.stringify(b)
const uncelled = <T extends HomeThing>(t: T): T => {
  const { cells: _, ...rest } = t
  return rest as T
}

// The thing as it stands on a grid beside `others`: at the cell given; elsewhere it keeps no place that covers one there.
function onGrid<T extends HomeThing>(thing: T, others: HomeThing[], at?: Position): T {
  const kept = Object.entries(thing.cells ?? {}).map(([bp, c]) => {
    const covers = hasCell(c) && others.some((o) => { const t = o.cells?.[bp as Bp]; return hasCell(t) && overlaps(c, t) })
    return [bp, covers ? { w: c.w, h: c.h } : c]
  })
  const cells = { ...Object.fromEntries(kept), ...(at && 'cell' in at && { [at.bp]: at.cell }) }
  return Object.keys(cells).length ? { ...thing, cells } : thing
}

// The thing put in a container's list. In the dock and in a folder, before the one shown there of the id given, else after
// every one, hidden ones too, so one of an entry not listed never moves under it. A card stands on a workspace alone, and
// a folder in no folder.
function put(d: Document, to: Container, thing: HomeThing, at: Position | undefined, shown: (t: HomeThing) => boolean): Document | undefined {
  const there = thingsIn(d, to)
  if (!there) return
  if ('workspace' in to) return holding(d, to, [...there, onGrid(thing, there, at)])
  if (thing.kind === 'card' || ('folder' in to && thing.kind === 'folder')) return
  const before = at && 'before' in at ? there.findIndex((t) => t.id === at.before && shown(t)) : -1
  return holding(d, to, there.toSpliced(before < 0 ? there.length : before, 0, uncelled(thing)))
}

/** The document after the action and the id of what it acted on, of the entries `listed`; `same` whether one there is the
 * one to add, where the caller knows more of them than is written. None where it names what is
 * not shown, may not be done, or changes nothing (but `add`, which answers the one already there). */
export function reduceHome(
  d: Document,
  a: HomeAction,
  listed: Listed,
  same: (there: HomeThing, thing: New<Icon> | New<Card>) => boolean = sameThing,
): { doc: Document; id: string } | undefined {
  const shown = (t: Omit<HomeThing, 'id'>): boolean => shownThings([t as HomeThing], listed).length > 0
  if (a.type === 'add') {
    const { thing } = a,
      there = thingsIn(d, a.to)
    if (!there || !thing.id || !shown(thing) || (!('workspace' in a.to) && thing.kind !== 'icon')) return
    const had = flat(there).find((t) => same(t, thing))
    if (had) {
      if (had.kind !== 'card' || thing.kind !== 'card' || !thing.state) return { doc: d, id: had.id }
      return { doc: holding(d, a.to, there.map((t) => (t === had ? { ...had, state: thing.state } : t))), id: had.id }
    }
    if (findThing(d, thing.id)) return
    const doc = put(d, a.to, thing as HomeThing, a.at, shown)
    return doc && { doc, id: thing.id }
  }
  if (a.type === 'group') {
    const onto = findThing(d, a.onto),
      moved = typeof a.icon === 'string' ? findThing(d, a.icon) : undefined,
      icon = typeof a.icon === 'string' ? moved?.thing : (a.icon as Icon)
    if (!onto || !icon?.id || icon.kind !== 'icon' || !shown(icon) || !shown(onto.thing) || 'folder' in onto.in) return
    if (!moved && findThing(d, icon.id)) return
    const { thing } = onto
    if (thing.id === icon.id || thing.kind === 'card') return
    if (moved && sameContainer(moved.in, { folder: thing.id })) return
    // Not put beside its like: a new one of what is there already is that one.
    const had = !moved && (thing.kind === 'folder' ? thing.icons : [thing]).some((t) => same(t, icon))
    if (had) return thing.kind === 'folder' ? { doc: d, id: thing.id } : undefined
    if (thing.kind === 'icon' && (!a.folder || a.folder === icon.id || findThing(d, a.folder))) return
    const folder: Folder =
      thing.kind === 'folder'
        ? { ...thing, icons: [...thing.icons, uncelled(icon)] }
        : {
            kind: 'folder',
            id: a.folder!,
            name: a.name?.trim() || 'Folder',
            ...(thing.cells && { cells: thing.cells }),
            icons: [uncelled(thing), uncelled(icon)],
          }
    const from = moved ? replaced(d, icon.id, []) : d
    return { doc: replaced(from, thing.id, [folder]), id: folder.id }
  }
  const found = findThing(d, a.id)
  if (!found || !shown(found.thing)) return
  const { thing } = found,
    here = thingsIn(d, found.in)!
  const changed = (next: HomeThing) => ({ doc: holding(d, found.in, here.map((t) => (t === thing ? next : t))), id: a.id })
  const moved = (doc?: Document) => doc && { doc, id: a.id }
  const without = () => holding(d, found.in, here.filter((t) => t !== thing))
  switch (a.type) {
    case 'remove':
      return { doc: without(), id: a.id }
    case 'ungroup': {
      if (thing.kind !== 'folder') return
      const [one, ...others] = thing.icons
      return { doc: replaced(d, a.id, [thing.cells ? { ...one, cells: thing.cells } : one, ...others]), id: one.id }
    }
    case 'rename': {
      const name = a.name.trim()
      return thing.kind === 'folder' && name && name !== thing.name ? changed({ ...thing, name }) : undefined
    }
    case 'place':
      if (!('workspace' in found.in) || sameCell(thing.cells?.[a.bp], a.cell)) return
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
      if (sameContainer(found.in, a.to) && 'workspace' in a.to)
        return a.at && 'cell' in a.at ? reduceHome(d, { type: 'place', id: a.id, ...a.at }, listed) : undefined
      // Before itself is where it is.
      if (a.at && 'before' in a.at && a.at.before === a.id) return
      if (sameContainer(found.in, a.to)) {
        // Another place in the dock or in its folder; one that leaves it as it is shown changes nothing.
        const rest = here.filter((t) => t !== thing),
          before = a.at && 'before' in a.at ? a.at.before : undefined
        const n = rest.findIndex((t) => t.id === before && shown(t)),
          next = rest.toSpliced(n < 0 ? rest.length : n, 0, thing)
        const order = (things: HomeThing[]) => JSON.stringify(things.filter(shown).map((t) => t.id))
        return order(next) === order(here) ? undefined : { doc: holding(d, a.to, next), id: a.id }
      }
      // Before the folder it is taken out of: before the one icon left, where that is no folder now.
      const doc = without(),
        from = 'folder' in found.in ? found.in.folder : undefined
      const left = a.at && 'before' in a.at && a.at.before === from && !findThing(doc, from!) ? here.find((t) => t !== thing) : undefined
      return moved(put(doc, a.to, thing, left ? { before: left.id } : a.at, shown))
    }
  }
}
