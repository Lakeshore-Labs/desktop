// The desktop's state over one document: the document, the page shown, edit mode, the overview and the phone's
// full-screen item, with the actions on them. A workspace is named by its key, its id.
// The host gives the document and may replace it; it reads each change with the store's subscribe.
// A document given is kept as far as its schema allows.
import { onView, view } from './view.ts'
import type { Theme } from './theme.ts'
import { wallpaperNamed, type Wallpaper } from './wallpaper.ts'
import { type ReactNode, createContext, useContext, useSyncExternalStore } from 'react'
import type { ComponentType } from 'react'
import type { FolderProps, FolderTileProps } from './folder.tsx'
import type { HomeMenuProps } from './home-menu.tsx'
import type { IconMenuProps } from './icon-menu.tsx'
import { createStore, useStore, type StoreApi } from 'zustand'
import {
  parseDocument,
  roundTrips,
  empty,
  emptyWorkspace,
  front,
  MAX_WORKSPACES,
  type Action,
  type Document,
  type Item,
  type Open,
  type Skin,
  type Workspace,
  visibleWorkspace,
  newId,
  normalize,
  type Listed,
} from './core/index.ts'
import { moveToWorkspace, visibleOf } from './core/index.ts'
import { evaluate } from './core/workspace.ts'
import { findThing, standsIn, reduceHome, type HomeAction } from './core/home.ts'
import { stepBack, takeStep, type Step } from './core/undo.ts'
import { isSaved, listedItem } from './listed.ts'
import { shallow as shallowEqual } from 'zustand/shallow'
import { withSidebarState, sidebarsOf, sides, type Shown, type Side } from './sidebars.ts'
import type { Renderers } from './desktop.tsx'
import type { DockThing } from './core/index.ts'
import type { Entry } from './listed.ts'
import { shellNamed, type Shell } from './shell.ts'

/** Where an action acted, by its workspace's key, and on what, by its id. */
export type Done = { workspace: string; id?: string }
export type DesktopStore = StoreApi<{
  /** The user's document, the store's own copy: what actions change and storage keeps. */
  doc: Document
  /** The host's entries, given by `setListed`: what the dock and the launcher list, and what of the document is shown. */
  listed: Entry[]
  /** What is shown of the document: everything of a listed entry, and every link (`visibleWorkspace`). Worked out with
   * every change to the document or the entries; everything drawn, and every handler, reads it. */
  visible: Document
  /** The page past the last: an empty workspace kept ready, as GNOME keeps a trailing one. An action there adds it to the
   * document, and another is made ready. */
  next: Workspace
  shown: number
  editing: boolean
  /** Whether the desktop is drawn as a phone, as <Desktop> says from its width: no overview and no sidebar there. */
  narrow: boolean
  /** Every window of the shown workspace spread out, and every workspace drawn small along the top. */
  overview: boolean
  /** The phone's window open full screen, by its workspace and id. What it shows is read from the document, so once that
   * window is gone nothing is. */
  full?: { workspace: string; windowId: string }
  /** The side a held drag is about to be moved to, lit by the cue. */
  cue: -1 | 0 | 1
  /** What a gesture under way would leave the workspace of `key` as: the store's preview of its command, drawn by every
   * window of that page while it lasts, `held` the one the pointer holds, which follows the pointer instead; `instant`
   * where they follow it at once (a divider), not on a spring. Never saved. */
  previewing?: { key: string; workspace: Workspace; held?: string; instant?: boolean }
  /** The id of the listed entry an item is opened as, as a link is captured by an installed app. */
  capture(item: Item): string | undefined
  /** The host's entries. A list equal to the one held, entry by entry, changes nothing. */
  setListed(listed: Entry[]): void
  /** What waits in each app, by its entry's id: a number, or true for a dot. Never saved. */
  badges: Badges
  /** Sets an app's badge, as `navigator.setAppBadge` does: a number, or true for a dot; 0 or none takes it away. Apart from
   * the entries, so one that changes often changes nothing else: an open menu stays, and a drag goes on. */
  setBadge(entry: string, badge?: number | true): void
  /** The sidebars as drawn: the app the host puts in each side, with what the document keeps of it. */
  sidebars: Partial<Record<Side, Shown>>
  /** The apps the host puts in the sidebars, by side; the same again changes nothing. Never saved: a document from
   * elsewhere does not take one away. */
  setSidebars(sidebars: Partial<Record<Side, Item>>): void
  /** The one way a workspace changes, by an action to the workspace of `workspace` (its key; `next`, a new one past the
   * last), wherever it is when the action comes, and none once it is gone; worked out by `evaluate`: one naming what is
   * not shown is not applied. Answers where it acted and on what (nothing, for a sidebar shown instead), or nothing where
   * it was not applied. */
  dispatch(workspace: string, a: Action): Done | undefined
  /** What of the workspace of `key` would be shown once the action is done, as `dispatch` would do it, nothing saved;
   * none where it would not be done or would change nothing. What a gesture draws while it lasts; let go, it dispatches
   * the same action, which is worked out again on the workspace as it is then. */
  preview(key: string, a: Action): Workspace | undefined
  /** The one way Home and the dock change: icons and cards added, moved between any two of them, placed and removed, as
   * `reduceHome` says. A workspace is named by its key (`next`, a new one past the last). Answers the id of what it acted
   * on and the workspace it is in, none for the dock; or nothing where it was not applied. Each is a step to undo, but what
   * a card's renderer reports, and what is given `undo: false`: a place the desktop itself finds, say. Those of one string after
   * another are one step: a name as it is typed. */
  home(action: HomeAction, options?: { undo?: boolean | string }): { id: string; workspace?: string } | undefined
  /** What `f` does to Home and the dock, in as many actions as it takes, undone as one. */
  together<T>(f: () => T): T
  /** Home and the dock as they were before the last change to them made here, its workspace shown; windows and the rest stay as
   * they are. Whether there was one: a change from elsewhere (another tab, `setDocument`) leaves none. Never saved. */
  undo(): boolean
  /** The change last undone, done again. */
  redo(): boolean
  canUndo: boolean
  canRedo: boolean
  /** The last of what says whose the keys are: a window (or a sidebar) opened or brought forward on the
   * workspace of a key, also one in front already, or a change to Home undone or done again. A new object each time. Never
   * saved. */
  last?: { did: 'opened'; workspace: string } | { did: 'undone' }
  /** The ids of the icons and folders selected on the workspace shown, for one action on them all. Another workspace shown,
   * or anything over Home, selects none. Never saved. */
  selected: readonly string[]
  select(ids: readonly string[]): void
  /** A window or a card moved, by its id where it is shown, from the workspace of one key to that of another
   * (`next`: a new one past the last), wherever they are when it comes. */
  moveToWorkspace(from: string, to: string, what: { id: string }): Done | undefined
  /** The escape hatch for a change to the whole document that no action names (a workspace added, closed or moved, a
   * shell of the user's own): `f` gives the next document, kept only whole, as every change is. */
  setDocument(f: (d: Document) => Document): void
  /** A sidebar opened again, or closed for now, as its button in the bar does; its app is kept. */
  setSidebarOpen(side: Side, open: boolean): void
  setNarrow(narrow: boolean): void
  show(n: number): void
  /** The page before or after the one shown, as a host turns it on a swipe over a card (appbox's frame). */
  step(dir: -1 | 1): void
  setEditing(v: boolean): void
  setOverview(v: boolean): void
  setPreviewing(p?: { key: string; workspace: Workspace; held?: string; instant?: boolean }): void
  /** The phone's full-screen window, by its workspace and id; none to show the workspace. */
  setFull(full?: { workspace: string; windowId: string }): void
  setSkin(s: Skin): void
  /** The document given in place of this one, as another tab or the host has it: the document taken, as loaded; none
   * where it cannot be loaded. */
  replace(document: unknown): Document | undefined
}>

const MAX_STEPS = 50 // changes to Home and the dock that can be undone
/** By an entry's id. */
export type Badges = Record<string, number | true>

/** The icons and folders selected on the workspace shown, as they are shown now, in the order they are read. */
export const selectedThings = (s: Pick<ReturnType<DesktopStore['getState']>, 'selected' | 'visible' | 'shown'>): DockThing[] =>
  !s.selected.length
    ? []
    : (s.visible.workspaces[s.shown]?.home ?? [])
        .filter((t): t is DockThing => t.kind !== 'card' && s.selected.includes(t.id))
        .sort((a, b) => (a.cells?.desktop?.y ?? 0) - (b.cells?.desktop?.y ?? 0) || (a.cells?.desktop?.x ?? 0) - (b.cells?.desktop?.x ?? 0))

export const windowAt = (s: { doc: Document }, workspace: string, id: string) =>
  s.doc.workspaces.find((w) => w.id === workspace)?.windows.find((o) => o.id === id)

type Pages = Pick<ReturnType<DesktopStore['getState']>, 'doc' | 'next'>
/** The key of the workspace on page `n`: its id; `next` past the last. */
export const keyAt = (s: Pages, n: number): string => s.doc.workspaces[n]?.id ?? s.next.id
/** The page of the workspace of `key`: the one past the last for `next`; -1 for a key no longer there. */
export const pageOf = (s: Pages, key: string): number =>
  key === s.next.id ? s.doc.workspaces.length : s.doc.workspaces.findIndex((w) => w.id === key)
/** The last page: the one past the last workspace, while there is room for one more. */
export const lastPage = (d: Document) => Math.min(d.workspaces.length, MAX_WORKSPACES - 1)
/** The page to show once `was` became `d`: the workspace shown, by its id, wherever it went; one gone from under it, its
 * neighbour. */
const kept = (shown: number, was: Document, d: Document) => {
  // Past the last: the same page, now the workspace made there, or still past the last.
  if (shown >= was.workspaces.length) return Math.min(shown, lastPage(d))
  const at = d.workspaces.findIndex((w) => w.id === was.workspaces[shown].id)
  return at >= 0 ? at : Math.min(shown, d.workspaces.length - 1)
}
// A document as it was kept somewhere, kept as far as its schema allows; what was dropped said in the console. The
// store's own copy, so nothing the giver changes afterwards changes it.
function loaded(raw: unknown): Document | undefined {
  if (raw === undefined) return
  try {
    // A copy as JSON keeps it, so what is loaded is what a reload of it would be.
    const { doc, dropped } = parseDocument(JSON.parse(JSON.stringify(raw)))
    if (dropped.length)
      console.warn(
        `The desktop's document broke its schema; ${doc ? 'dropped' : 'not loaded'}:\n${dropped.map((f) => f.says).join('\n')}`,
      )
    return doc
  } catch (e) {
    // What is not data (a function, a symbol) cannot be checked or copied: the document is not loaded.
    console.warn("The desktop's document could not be read; not loaded:", e)
  }
}

// Whether two entries are the same, field by field, their artwork picture by picture: a list given again unchanged changes
// nothing, and one changed in place is taken as changed against the store's own copy. Its glyph (a React element), its renderer
// (a component) and what a shortcut runs are compared by identity, as React compares a prop: a host gives the same objects while
// they are the same (made once, or memoised), and a new one is taken as a change.
const sameEntry = (a: Entry, b: Entry) => {
  const { icons: ai, shortcuts: as, ...ar } = a,
    { icons: bi, shortcuts: bs, ...br } = b
  const same = <T,>(x: T[] = [], y: T[] = []) => x.length === y.length && x.every((v, i) => shallowEqual(v, y[i]))
  return shallowEqual(ar, br) && same(ai, bi) && same(as, bs)
}

// Whether a window, card or icon of the document, open, closed or kept, has the id.
const taken = (doc: Document, id: string) =>
  !!findThing(doc, id) ||
  doc.workspaces.some(
    (w) =>
      [...w.windows, ...(w.closed ?? []), ...(w.previous ?? [])].some((o) => o.id === id),
  )

/** A store over `document`, as it was kept somewhere; over `fallback` when there is none or it cannot be loaded. The
 * host's `entries`, where it has them already, so what is first drawn is drawn from them. */
export function createDesktopStore({
  document: given,
  fallback = empty,
  entries = [],
}: { document?: unknown; fallback?: Document; entries?: Entry[] } = {}): DesktopStore {
  // The host's default is checked as a document kept somewhere is: what breaks the schema, or an id taken twice, goes.
  const first = loaded(given) ?? loaded(fallback) ?? structuredClone(empty)
  // Whether an entry is listed, and what is shown, for the entries' ids and their shortcuts': made anew only when those change.
  // The store's own copy of the entries, as of the document: a host changing its objects afterwards changes nothing here.
  const own = (listed: Entry[]) => listed.map((l) => ({ ...l, ...(l.icons && { icons: l.icons.map((i) => ({ ...i })) }), ...(l.shortcuts && { shortcuts: l.shortcuts.map((s) => ({ ...s })) }) }))
  const idOf = (entry: string, shortcut?: string) => JSON.stringify([entry, shortcut])
  const idsOf = (listed: Entry[]) => new Set(listed.flatMap((l) => [idOf(l.id), ...(l.shortcuts ?? []).map((s) => idOf(l.id, s.id))]))
  const isListed: Listed = (entry, shortcut) => ids.has(idOf(entry, shortcut))
  let ids = idsOf(entries),
    shown = visibleOf(isListed)
  // The apps the host puts in the sidebars (<Desktop sidebars>): the host's, as the entries are, never saved.
  let hostSidebars: Partial<Record<Side, Item>> = {}
  // Every document set is set with what is shown of it, its sidebars as drawn, and a new page past the last made ready
  // once that one became a workspace.
  const documented = (doc: Document, next = emptyWorkspace(newId())) => ({
    doc,
    visible: shown.document(doc),
    sidebars: sidebarsOf(doc, hostSidebars),
    next: doc.workspaces.some((w) => w.id === next.id) ? emptyWorkspace(newId()) : next,
  })
  // The action as the store takes it: a copy of what was given, as JSON keeps it, so a caller changing its objects
  // afterwards changes nothing saved and what is saved means after a reload what it meant before; what is opened
  // is its entry's unless the caller says as which, and each new window has an id of its own,
  // unique in the document (one the caller gives that the document has already, anywhere, makes nothing).
  const filled = (given: Action): Action | undefined => {
    let a: Action
    try {
      a = JSON.parse(JSON.stringify(given)) as Action
    } catch {
      return // what JSON cannot keep (a cycle, a bigint) is no action
    }
    if (a.type !== 'open') return a
    if (a.id !== undefined && taken(store.getState().doc, a.id)) return
    return { ...a, entry: a.entry ?? store.getState().capture(a.item), id: a.id ?? newId() }
  }
  // An entry with one instance that a sidebar shows is that instance: opened again, the sidebar is shown instead. Where
  // no sidebar is drawn (a phone), it opens as a window.
  const sidebarOf = (a: Action): (typeof sides)[number] | undefined => {
    const { sidebars, capture, listed, narrow }: ReturnType<DesktopStore['getState']> = store.getState()
    if (a.type !== 'open' || a.newWindow || !a.entry || narrow || listed.find((l) => l.id === a.entry)?.multiple) return
    return sides.find((s) => sidebars[s] && capture(sidebars[s].item) === a.entry)
  }
  // What the action does to the workspace at `n` (past the last, the one kept ready), worked out once by `evaluate` and
  // checked: the document a dispatch saves and the workspace a preview shows, where a reload of it gives it back whole.
  // None where it may not be done.
  const evaluated = (
    n: number,
    a: Action,
  ): { ws: Workspace; next: Workspace; id?: string; d?: Document } | undefined => {
    const { doc, next: ready }: ReturnType<DesktopStore['getState']> = store.getState(),
      past = n === doc.workspaces.length,
      ws = past ? ready : doc.workspaces[n]
    const result = evaluate(ws, isListed, a, newId)
    if (!result) return
    const { ws: next, id } = result
    if (next === ws) return { ws, next, id }
    if (past && doc.workspaces.length >= MAX_WORKSPACES) return
    const d = { ...doc, workspaces: past ? [...doc.workspaces, next] : doc.workspaces.map((w, i) => (i === n ? next : w)) }
    if (roundTrips(d, n)) return { ws, next, id, d }
  }
  // A document `setDocument` writes, the store's own: what it gives that is not the store's already (a sidebar's item, a skin,
  // a workspace changed) copied as JSON keeps it, the workspaces it left as they were kept as they are; none where JSON
  // cannot keep it.
  const owned = (doc: Document, d: Document): Document | undefined => {
    if (d === doc) return d
    try {
      const { workspaces, ...rest } = d
      return {
        ...(JSON.parse(JSON.stringify(rest)) as Omit<Document, 'workspaces'>),
        workspaces: workspaces.map((w) => (doc.workspaces.includes(w) ? w : (JSON.parse(JSON.stringify(w)) as Workspace))),
      }
    } catch {
      return
    }
  }
  const indexOf = (key: string): number => pageOf(store.getState(), key)
  // The steps back and, of those taken, forward again, the last one last. While a change of several actions is under way
  // (`together`), what it began from: it is one step.
  let back: Step[] = [],
    forward: Step[] = [],
    began: Document | undefined,
    going: string | undefined // what the last step is of, as its caller says: more of it is the same step
  const steps = () => ({ canUndo: back.length > 0, canRedo: forward.length > 0 })
  const did = (was: Document, of?: string) => {
    if (of !== undefined && of === going) return
    going = of
    const step = stepBack(was, store.getState().doc)
    if (!step) return
    back = [...back, step].slice(-MAX_STEPS)
    forward = []
    store.setState(steps())
  }
  // A document from elsewhere: where it changes Home or the dock, or has not a workspace of before, a step back would undo what
  // is not its own.
  const elsewhere = (was: Document, d: Document) => {
    if (!was.workspaces.every((w) => d.workspaces.some((x) => x.id === w.id)) || stepBack(was, d)) {
      back = forward = []
      going = undefined
    }
    return steps()
  }
  const take = (from: 'back' | 'forward'): boolean => {
    const step = (from === 'back' ? back : forward).at(-1),
      { doc, next, shown } = store.getState()
    if (!step) return false
    going = undefined
    const d = takeStep(doc, step),
      other = stepBack(doc, d)
    // One that cannot be kept whole is let go, with those under it.
    const whole = roundTrips(d)
    if (from === 'back') back = whole ? back.slice(0, -1) : []
    else forward = whole ? forward.slice(0, -1) : []
    if (whole && other) {
      if (from === 'back') forward = [...forward, other]
      else back = [...back, other]
    }
    // Shown is a workspace something comes back to; else one it changes, but for a change to the dock, which is on them all.
    const changed = d.workspaces.filter((w) => step.homes[w.id]),
      gains = changed.filter((w) => w.home.some((t) => !doc.workspaces.find((x) => x.id === w.id)?.home.some((o) => o.id === t.id))),
      where = gains.length ? gains : step.dock ? [] : changed,
      at = where.length ? d.workspaces.indexOf(where[0]) : -1
    const seen = at < 0 || where.includes(d.workspaces[shown])
    store.setState({ ...steps(), selected: [], ...(whole ? documented(d, next) : {}), ...(whole && !seen ? { shown: at } : {}), ...(whole && { last: { did: 'undone' } }) })
    return whole
  }
  const store = createStore<ReturnType<DesktopStore['getState']>>()((set, get) => ({
    ...documented(first),
    listed: own(entries),
    badges: {},
    canUndo: false,
    canRedo: false,
    selected: [],
    shown: 0,
    editing: false,
    narrow: false,
    overview: false,
    cue: 0,
    capture: (item) => listedItem(get().listed, item)?.id,
    setListed(listed) {
      const was = get().listed
      if (listed.length === was.length && listed.every((l, i) => sameEntry(l, was[i]))) return
      const next = idsOf(listed)
      // A name or a picture changed draws nothing new of the document: what is shown is kept while the ids are.
      if (next.size !== ids.size || [...next].some((id) => !ids.has(id))) {
        ids = next
        shown = visibleOf(isListed)
      }
      set({ listed: own(listed), visible: shown.document(get().doc) })
    },
    setBadge(entry, given) {
      const badge = given === true ? true : given && given >= 1 ? Math.floor(given) : undefined
      const { [entry]: was, ...rest } = get().badges
      if (was !== badge) set({ badges: badge === undefined ? rest : { ...rest, [entry]: badge } })
    },
    setSidebars(given) {
      const next = Object.fromEntries(sides.flatMap((side) => (given[side] ? [[side, { ...given[side] }]] : []))) as Partial<
        Record<Side, Item>
      >
      if (JSON.stringify(sides.map((s) => next[s])) === JSON.stringify(sides.map((s) => hostSidebars[s]))) return
      hostSidebars = next
      set({ sidebars: sidebarsOf(get().doc, hostSidebars) })
    },
    dispatch(key, given) {
      const n = indexOf(key),
        a = n >= 0 ? filled(given) : undefined
      if (!a) return
      const side = sidebarOf(a)
      if (side) {
        get().setSidebarOpen(side, true)
        set({ last: { did: 'opened', workspace: key } })
        return { workspace: key }
      }
      const e = evaluated(n, a)
      if (!e) return
      // Nothing changed: an answer only where it chose one there, a window opened or focused that was in front
      // already; any other action that changed nothing did nothing.
      const opens = a.type === 'open' || a.type === 'focus'
      if (!e.d) {
        if (!opens || !e.ws.windows.some((o) => o.id === e.id)) return
        set({ last: { did: 'opened', workspace: key } })
        return { workspace: key, id: e.id }
      }
      set({ ...documented(e.d, get().next), ...(opens && { last: { did: 'opened', workspace: e.next.id } }) })
      return { workspace: e.next.id, id: e.id }
    },
    home(given, { undo = true } = {}) {
      let a: HomeAction
      try {
        a = JSON.parse(JSON.stringify(given)) as HomeAction
      } catch {
        return
      }
      const { doc, next, capture, listed } = get()
      if (a.type === 'group') {
        if (a.folder !== undefined && taken(doc, a.folder)) return
        a.folder ??= newId()
      }
      const thing = a.type === 'add' ? a.thing : a.type === 'group' && typeof a.icon !== 'string' ? a.icon : undefined
      if (thing) {
        if (thing.id !== undefined && taken(doc, thing.id)) return
        thing.id ??= newId()
        const owner = thing.item && thing.entry === undefined ? capture(thing.item) : undefined
        if (owner !== undefined) thing.entry = owner
        // The app's own address is the app itself: kept by its entry alone, so it follows the address the host gives it.
        const entry = thing.kind === 'icon' && thing.item && !thing.item.name && !thing.item.icon && listed.find((l) => l.id === thing.entry)
        if (entry && normalize(thing.item!.address) === normalize(entry.address)) delete thing.item
      }
      // On the page past the last, the workspace kept ready is made in the same change.
      const to = 'to' in a && 'workspace' in a.to && a.to.workspace === next.id
      if (to && doc.workspaces.length >= MAX_WORKSPACES) return
      const base = to ? { ...doc, workspaces: [...doc.workspaces, next] } : doc,
        done = reduceHome(base, a, isListed, (t, given) => isSaved(listed, t, given))
      if (!done) return
      if (done.doc !== base) {
        if (!roundTrips(done.doc)) return
        set({ ...documented(done.doc, next), shown: kept(get().shown, doc, done.doc) })
        if (undo && a.type !== 'card' && !began) did(doc, typeof undo === 'string' ? undo : undefined)
      }
      const at = standsIn(done.doc, done.id)
      return { id: done.id, ...(at && 'workspace' in at && { workspace: at.workspace }) }
    },
    together(f) {
      if (began) return f()
      began = get().doc
      try {
        return f()
      } finally {
        const was = began
        began = undefined
        did(was)
      }
    },
    select(ids) {
      const was = get().selected
      if (ids.length !== was.length || ids.some((id, i) => id !== was[i])) set({ selected: [...ids] })
    },
    undo: () => take('back'),
    redo: () => take('forward'),
    preview(key, given) {
      const n = indexOf(key),
        a = n >= 0 ? filled(given) : undefined
      const e = a && !sidebarOf(a) ? evaluated(n, a) : undefined
      // A copy: what the caller does with it changes nothing saved.
      return e?.d && structuredClone(visibleWorkspace(e.next, isListed))
    },
    moveToWorkspace(fromKey, toKey, what) {
      const from = indexOf(fromKey),
        to = indexOf(toKey),
        ws = get().visible.workspaces[from]
      if (!ws?.windows.some((o) => o.id === what.id) || to < 0) return
      const was = get().doc
      get().setDocument((d) => moveToWorkspace(d, from, to, what, get().next.id, ws?.arrangement))
      if (get().doc === was) return
      // Where it went: the workspace of the key given, made there past the last; it keeps its id there.
      return { workspace: toKey, id: what.id }
    },
    setSidebarOpen(side, open) {
      if (get().sidebars[side]) get().setDocument((d) => withSidebarState(d, side, { ...d.sidebars?.[side], closed: !open }))
    },
    // A phone draws no overview: turned on it is not, and the desktop narrowing to one turns it off.
    setNarrow: (narrow) => set({ narrow, ...(narrow && { overview: false, selected: [] }) }),
    setDocument(f) {
      const { doc } = get(),
        d = owned(doc, f(doc))
      // Kept only whole, as every change is: a reload gives back what is saved.
      if (!d || d === doc || !roundTrips(d)) return
      set({ ...documented(d, get().next), shown: kept(get().shown, doc, d), ...elsewhere(doc, d) })
    },
    show(n) {
      const shown = Math.max(0, Math.min(n, lastPage(get().doc)))
      if (shown !== get().shown) get().select([])
      set({ shown })
    },
    step: (dir) => get().show(get().shown + dir),
    setEditing: (editing) => set({ editing, ...(editing && { overview: false }) }),
    setPreviewing: (previewing) => set({ previewing }),
    setOverview: (overview) => {
      if (overview && get().narrow) return
      set({ overview, ...(overview && { editing: false, selected: [] }) })
    },
    setFull: (full) => set({ full, ...(full && { selected: [] }) }),
    setSkin: (skin) => get().setDocument((d) => ({ ...d, skin })),
    // The new document replaces this one, as another tab or the host has it: each workspace is the one of its id; a
    // workspace closed under this tab moves it to its neighbour.
    replace(raw) {
      const doc = loaded(raw)
      if (!doc) return
      set({ ...documented(doc, get().next), shown: kept(get().shown, get().doc, doc), ...elsewhere(get().doc, doc) })
      return doc
    },
  }))
  return store
}

/** The store and the desktop's props; what changes is read from the store through selectors. */
export const DesktopContext = createContext<
  | {
      store: DesktopStore
      renderers: Renderers
      shells: Shell[]
      controlCenter?: ReactNode
      name?: string
      home?: string
      brand?: ReactNode
      themes?: Theme[]
      wallpapers: Wallpaper[]
      folder?: ComponentType<FolderProps> | null
      folderTile?: ComponentType<FolderTileProps>
      iconMenu?: ComponentType<IconMenuProps>
      homeMenu?: ComponentType<HomeMenuProps> | null
    }
  | undefined
>(undefined)
/** Where what is drawn over the rest goes (a menu, a popover, a dialog), when it is not the workspaces' box: a sidebar's
 * app draws its own over the whole desktop, as it stands outside that box. */
export const PortalContext = createContext<HTMLElement | null>(null)
export const WorkspaceContext = createContext<{ n: number; key: string } | undefined>(undefined)

export function useDesktop() {
  const p = useContext(DesktopContext)
  if (!p) throw new Error('useDesktop outside <Desktop>')
  const listed = useStore(p.store, (s) => s.listed),
    own = useStore(p.store, (s) => s.doc.skin),
    shown = useStore(p.store, (s) => s.shown),
    editing = useStore(p.store, (s) => s.editing)
  return {
    ...p,
    listed,
    skin: own,
    // The wallpaper drawn: the skin's, else the first offered; none where none is offered.
    wallpaper: wallpaperNamed(p.wallpapers, own.wallpaper),
    shown,
    editing,
    shell: shellNamed(p.shells, own),
  }
}

export function useWorkspace(): { n: number; key: string; ws: Workspace; front?: Open; dispatch(a: Action): void } {
  const p = useContext(DesktopContext),
    w = useContext(WorkspaceContext)
  if (!p) throw new Error('useWorkspace outside <Desktop>')
  if (!w) throw new Error('useWorkspace outside a workspace')
  const ws = useStore(p.store, (s) => s.visible.workspaces[w.n] ?? s.next)
  return { ...w, ws, front: front(ws), dispatch: (a) => void p.store.getState().dispatch(w.key, a) }
}

// Under 768 px wide the desktop is the phone.
export const narrow = () => view.outer < 768
export const useNarrow = () => useSyncExternalStore(onView, narrow)

/** Draws again when the desktop's box changes, so what is placed in it is placed again. */
export const useViewport = () => useSyncExternalStore(onView, () => `${view.w}x${view.h}`)
