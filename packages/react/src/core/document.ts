// The desktop's document: the skin and a row of workspaces, each with its windows and what stands on its Home. Its types are generated
// from document.schema.json, the one declaration of its shape; here its loading (`parseDocument`, `roundTrips`), what of it is
// shown for the entries listed (`visibleWorkspace`), and the rules every part compares and orders its items by.
import type { Bp, Document, Folder, HomeThing, Icon, Item, Open, Workspace } from './document.gen.ts'
import schema from './document.schema.json' with { type: 'json' }
import { faultsOf, type Fault, type Path } from './schema.ts'
export type {
  Bp,
  Box,
  Cell,
  Cells,
  Document,
  Icon,
  Item,
  Open,
  Weight,
  Size,
  Skin,
  Workspace,
  WindowColumn,
  Place,
  Card,
  DockThing,
  Folder,
  HomeThing,
} from './document.gen.ts'
export type { Fault } from './schema.ts'

// Paths compared key by key, so the deepest and the last of a list come first.
const later = (a: Path, b: Path) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    if (a[i] !== b[i])
      return typeof a[i] === 'number' && typeof b[i] === 'number'
        ? (b[i] as number) - (a[i] as number)
        : String(b[i]).localeCompare(String(a[i]))
  return b.length - a.length
}

// A document from before Home and the dock held one kind of thing: the icons and pins it kept are not read, its cards
// stand on Home, and what it lacks is empty. The value itself where there is nothing to do, so a sound document is loaded as the object it is.
function current(value: unknown): unknown {
  const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  if (!record(value)) return value
  const { pinned, ...rest } = value
  const saved = Array.isArray(value.workspaces) ? (value.workspaces as unknown[]) : undefined
  const workspaces = saved?.map((w) => {
    if (!record(w)) return w
    if (!('open' in w)) return 'home' in w ? w : { ...w, home: [] }
    const { icons: _, open, ...ws } = w
    const isCard = (o: unknown) => record(o) && o.mode === 'card'
    const without = (o: unknown) => (record(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'mode')) : o)
    const windows = (list: unknown) => (Array.isArray(list) ? list.filter((o) => !isCard(o)).map(without) : list)
    const cards = Array.isArray(open) ? open.filter(isCard).map(({ minimised: _, mode: __, ...o }) => ({ kind: 'card', ...o })) : []
    return {
      ...ws,
      windows: windows(open),
      ...(w.closed !== undefined && { closed: windows(w.closed) }),
      ...(w.previous !== undefined && { previous: windows(w.previous) }),
      home: cards,
    }
  })
  return pinned === undefined && (!workspaces || workspaces.every((w, i) => w === saved![i]))
    ? value
    : { ...rest, ...(workspaces && { workspaces }) }
}

/** The document as a storage holds it, every entry that breaks document.schema.json dropped: a window,
 * a card, an icon, a pin or a skin's entry, a workspace whose own fields break it, a workspace past the
 * tenth, a field beside the workspaces that is broken whole (the skin then empty); and the faults that
 * dropped them. No document when it is not an object, or when no workspace is left. */
export function parseDocument(given: unknown): { doc?: Document; dropped: Fault[] } {
  const value = current(given)
  const faults = faultsOf(schema, value, 'document').map((f) =>
    f.at[0] === 'workspaces' && f.at[2] === 'arrangement'
      ? { ...f, entry: f.at.slice(0, 3) }
      : !f.entry && f.at.length && f.at[0] !== 'workspaces'
        ? { ...f, entry: f.at.slice(0, 1) }
        : f,
  )
  if (!faults.length) return { doc: validSlots(value as Document), dropped: [] }
  if (faults.some((f) => !f.entry)) return { dropped: faults }
  const doc = structuredClone(value) as Record<string | number, unknown>
  const entries = [...new Map(faults.map((f) => [JSON.stringify(f.entry), f.entry!])).values()].sort(
    (a, b) => b.length - a.length || later(a, b),
  )
  for (const e of entries) {
    const parent = e
        .slice(0, -1)
        .reduce<unknown>((o, k) => (o as Record<string | number, unknown> | undefined)?.[k], doc),
      k = e.at(-1)!
    if (Array.isArray(parent)) parent.splice(k as number, 1)
    else if (parent && typeof parent === 'object') delete (parent as Record<string | number, unknown>)[k]
  }
  doc.skin ??= {}
  return faultsOf(schema, doc, 'document').length
    ? { dropped: faults }
    : { doc: validSlots(doc as unknown as Document), dropped: faults }
}

// One workspace's schema, the document's own part: what a write of one workspace is checked against.
const workspaceSchema = { $id: schema.$id, $defs: schema.$defs, $ref: '#/$defs/workspace' }

/** The document as written, where `parseDocument` keeps it whole and mends nothing: what a reload of it gives back. Only the
 * workspace at `changed` is checked against the schema, the others having been when they were written; ids are checked
 * across the whole document. */
export function roundTrips(doc: Document, changed?: number): boolean {
  if (changed === undefined) {
    const c = parseDocument(doc)
    return c.doc === doc && !c.dropped.length
  }
  return !faultsOf(workspaceSchema, doc.workspaces[changed], `workspaces[${changed}]`).length && validSlots(doc) === doc
}

// A salvaged window or an older client may leave an ID behind; it stays a vacancy, not a future app. An id is one
// thing's in the whole document: a window, card or icon whose id came before is dropped, and so is a closed or previous
// window whose id an open one has or one before it in its list, so no action names two.
function validSlots(doc: Document): Document {
  const seen = new Set<string>()
  const first = (x: { id: string }) => !seen.has(x.id) && !!seen.add(x.id)
  // A workspace whose id one before it has is dropped too, as long as one is left.
  const named = new Set<string>()
  const kept = doc.workspaces.filter((ws) => !named.has(ws.id) && !!named.add(ws.id))
  // What is open, and the icons, first across the whole document; then the history, whose ids none of those may have.
  const dock = doc.dock && tidy(doc.dock, first)
  const live = kept.map((ws) => ({ windows: ws.windows.filter(first), home: tidy(ws.home, first) }))
  const history = new Map<string, number>()
  // A place's id is one place's in the whole document, and no window's, card's or icon's: an arrangement with one taken
  // goes, as one broken does, its windows kept.
  const places = new Set<string>()
  const withUniquePlaceIds = (ws: Workspace): Workspace => {
    const ids = ws.arrangement?.flatMap((c) => c.rows.map((r) => r.id)) ?? []
    const taken = (id: string) => seen.has(id) || history.has(id) || named.has(id) || places.has(id)
    if (new Set(ids).size === ids.length && !ids.some(taken)) {
      for (const id of ids) places.add(id)
      return ws
    }
    const { arrangement: _, ...rest } = ws
    return rest
  }
  const workspaces = kept.map((ws, n) => {
    const { windows, home } = live[n]
    // A closed window may also be a previous one, the same window kept for both: each list is checked on its own, and
    // a window kept in one workspace's history is in no other's.
    const listOf = (list?: Open[]) => {
      const own = new Set<string>()
      return list?.filter(
        (o) => !seen.has(o.id) && !own.has(o.id) && (history.get(o.id) ?? n) === n && !!own.add(o.id) && !!history.set(o.id, n),
      )
    }
    const closed = listOf(ws.closed),
      previous = listOf(ws.previous)
    const same =
      windows.length === ws.windows.length &&
      home === ws.home &&
      closed?.length === ws.closed?.length &&
      previous?.length === ws.previous?.length
    return withoutStaleOccupants(same ? ws : { ...ws, windows, home, ...(closed && { closed }), ...(previous && { previous }) })
  }).map(withUniquePlaceIds) // once every window's, icon's, history's and workspace's id is known
  return dock !== doc.dock || workspaces.length !== doc.workspaces.length || workspaces.some((w, i) => w !== doc.workspaces[i])
    ? { ...doc, workspaces, ...(dock && { dock }) }
    : doc
}
/** A folder with the icons given in place of its own: itself with two or more, else the one left in its place, else nothing. */
export const refilled = (f: Folder, icons: Icon[]): (Folder | Icon)[] =>
  icons.length > 1 ? [{ ...f, icons }] : icons.map((i) => (f.cells ? { ...i, cells: f.cells } : i))

// A list of what stands somewhere, each thing and each icon in a folder kept where its id came first; the list itself where all are.
function tidy<T extends HomeThing>(things: T[], first: (t: { id: string }) => boolean): T[] {
  const kept = things.flatMap((t): T[] => {
    if (!first(t)) return []
    if (t.kind !== 'folder') return [t]
    const icons = t.icons.filter(first)
    return icons.length > 1 && icons.length === t.icons.length ? [t] : (refilled(t, icons) as T[])
  })
  return kept.length === things.length && kept.every((t, i) => t === things[i]) ? things : kept
}

/** Whether the host lists an entry, and, where one is named, offers that shortcut of it. */
export type Listed = (entry: string, shortcut?: string) => boolean
/** What is shown of a list: the icons and cards of an entry listed and those of none, and a folder with those of its
 * icons, while it has any. The list itself where nothing is left out. */
export function shownThings<T extends HomeThing>(things: T[], listed: Listed): T[] {
  const shown = (t: { entry?: string; shortcut?: string }) => t.entry === undefined || listed(t.entry, t.shortcut)
  const kept = things.flatMap((t): T[] => {
    if (t.kind !== 'folder') return shown(t) ? [t] : []
    const icons = t.icons.filter(shown)
    return icons.length === t.icons.length ? [t] : icons.length ? [{ ...t, icons }] : []
  })
  return kept.length === things.length && kept.every((t, i) => t === things[i]) ? things : kept
}

// The workspace with every place whose window it does not hold, or that holds one another place holds, left empty.
function withoutStaleOccupants(ws: Workspace): Workspace {
  const available = new Set(ws.windows.map((o) => o.id))
  let changed = false
  const arrangement = ws.arrangement?.map((c) => ({
    ...c,
    rows: c.rows.map((r) => {
      if (!r.window || available.delete(r.window)) return r
      changed = true
      const { window: _, ...rest } = r
      return rest
    }),
  }))
  return changed ? { ...ws, arrangement } : ws
}

/** What is shown of a workspace: everything of an entry the host lists, and every link (what keeps no entry). The
 * workspace itself is the user's and is not changed: an entry listed again is shown again. A hidden window is out of the
 * arrangement shown, its place empty, as a closed window's is. The workspace itself where nothing is left out. */
export function visibleWorkspace(ws: Workspace, listed: Listed): Workspace {
  const shown = (of: { entry?: string }) => of.entry === undefined || listed(of.entry)
  const home = shownThings(ws.home, listed),
    windows = ws.windows.filter(shown),
    closed = ws.closed?.filter(shown),
    previous = ws.previous?.filter(shown)
  return home === ws.home &&
    windows.length === ws.windows.length &&
    closed?.length === ws.closed?.length &&
    previous?.length === ws.previous?.length
    ? ws
    : withoutStaleOccupants({ ...ws, home, windows, ...(closed && { closed }), ...(previous && { previous }) })
}

/** What is shown of a document for one set of the host's entries, each workspace worked out once per saved one, so what
 * is drawn from it is the same object until the saved one changes. */
export function visibleOf(listed: Listed) {
  const workspaces = new WeakMap<Workspace, Workspace>(),
    documents = new WeakMap<Document, Document>()
  const workspace = (ws: Workspace) => {
    let v = workspaces.get(ws)
    if (!v) workspaces.set(ws, (v = visibleWorkspace(ws, listed)))
    return v
  }
  const document = (doc: Document): Document => {
    let v = documents.get(doc)
    if (!v) {
      // The dock's icons of a listed entry and its links, and each workspace as it is shown.
      const shown = doc.workspaces.map(workspace),
        dock = doc.dock && shownThings(doc.dock, listed)
      v =
        shown.every((w, i) => w === doc.workspaces[i]) && dock === doc.dock
          ? doc
          : { ...doc, workspaces: shown, ...(dock && { dock }) }
      documents.set(doc, v)
    }
    return v
  }
  return { document }
}

export const emptyWorkspace = (id: string): Workspace => ({ id, windows: [], home: [] })
/** A document of one empty workspace. */
export const empty: Document = { skin: {}, workspaces: [emptyWorkspace('1')] }

export const CARD = { w: 4, h: 3, min: 2 }
export const COLS: Record<Bp, number> = { desktop: 12, phone: 4 }
export const WINDOW_MIN = { w: 420, h: 280 }

/** One form of an address: the origin lowercased, no closing slash, the query's keys sorted. An address that is not a URL, or one with no origin such as `ui://`, loses only closing slashes. */
export function normalize(address: string): string {
  const u = URL.parse(address)
  if (!u || u.origin === 'null') return address.replace(/\/+$/, '')
  u.searchParams.sort()
  return u.origin + u.pathname.replace(/\/+$/, '') + u.search + u.hash
}

/** The group an address belongs to, so windows no entry opened activate together: its origin; its scheme and host where a scheme
 * has no origin (`ui://server/view` is the server's); an address with neither is its own group, as it is. */
export function originOf(address: string): string {
  const u = URL.parse(address)
  if (!u) return address
  return u.origin !== 'null' ? u.origin : u.host ? `${u.protocol}//${u.host}` : address
}

/** What a window, or what is to be opened, goes together with: the entry that opened it; else the origin of its address.
 * The two are kept apart, so no address is taken for an entry. */
export const entryKey = (of: { entry?: string; item: Item }): string =>
  of.entry !== undefined ? `entry:${of.entry}` : `origin:${originOf(of.item.address)}`

/** How many workspaces the row may hold, and closed windows a workspace keeps: the schema's, read from it. */
export const MAX_WORKSPACES: number = schema.properties.workspaces.maxItems
export const MAX_CLOSED: number = schema.$defs.workspace.properties.closed.maxItems

/** The windows with `o` in front. */
export const toFront = (open: Open[], o: Open): Open[] => [...open.filter((x) => x.id !== o.id), o]
/** The workspace with the window `id` changed by `f`; the workspace itself where there is none, or `f` changes none. */
export const update = (ws: Workspace, id: string, f: (o: Open) => Open): Workspace => {
  const o = ws.windows.find((o) => o.id === id)
  if (!o) return ws
  const next = f(o)
  return next === o ? ws : { ...ws, windows: ws.windows.map((x) => (x === o ? next : x)) }
}

/** Whether an address is a web page's: http or https. */
export const isWeb = (address: string) => /^https?:/i.test(address)

/** A new id, a random UUID: `crypto.randomUUID` where the page has it, which only a secure context (HTTPS, localhost)
 * does, else one made from `crypto.getRandomValues`, which every page has, as RFC 9562 lays out version 4. */
export const newId = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
