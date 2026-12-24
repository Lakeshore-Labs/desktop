# One Home Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home's icons, Home's cards and the dock's pins become one model, changed by one store method, with nothing the user sees changed except that files and links may stand in the dock.

**Architecture:** The document gets `dock: Icon[]` and `workspace.home: (Icon | Card)[]`. A pure reducer over the whole document (`core/home.ts`) adds, moves, places and removes them; the store reaches it by `home(action)`. The new model is added beside the old one first, then the dock, the icons and the cards are moved onto it one at a time, each old field deleted in the task that replaces it, so every task ends green.

**Tech Stack:** TypeScript, React 19, zustand, react-grid-layout, JSON Schema (`@cfworker/json-schema`), node:test, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-home-folders-design.md`, step 1 of its order of work. Folders and shortcuts have plans of their own.

## Global Constraints

- The desktop never reads a manifest. `fromManifest` and `fromMcpServer` are not changed.
- An icon with an `entry` alone is the app itself and opens at the entry's current address.
- Ids are unique across the document, the dock included.
- There is no conversion of old documents: `icons`, `pinned` and an `open` item of `mode: 'card'` are removed on load; windows, workspaces, skin and sidebars are kept.
- An action on what is not shown is not applied; a result is saved only if it round-trips.
- Core files import no React and no DOM.
- Generated files are never edited by hand: change the schema and run `gen`.
- No attribution lines in commits. Comments follow the codebase: they say why, in full sentences.

## Running things

`pnpm` may not be on the PATH; `npx -y pnpm@10.28.0` is the version the repository pins. All commands run in `packages/react`. The checks are independent, so run them at the same time:

```bash
(npx tsc --noEmit && npx tsc --noEmit -p tsconfig.test.json && npx tsc --noEmit -p tsconfig.app.json) &
node --test 'src/core/*.test.ts' 'src/storage/*.test.ts' src/*.test.ts src/themes/contrast.test.ts &
npx vitest run &
wait
```

Called **the checks** below. Expected: no type error, no failing test. The baseline before Task 1 is 116 passing vitest tests.

## Files

| File | Responsibility after this plan |
|---|---|
| `src/core/document.schema.json` | `dock`, `workspace.home`, `icon`, `card`; `Open` is a window |
| `src/core/home.ts` (new) | Every change to Home and the dock |
| `src/core/document.ts` | Loading, unique ids and what is shown, over the new fields |
| `src/core/workspace.ts`, `workspaces.ts` | Windows and the row of workspaces alone |
| `src/store.ts` | `home(action)`; `pin`, `unpin` gone |
| `src/listed.ts` | `ofIcon`: what an icon opens, as an item and its entry |
| `src/home.tsx`, `grid.tsx`, `chrome.tsx`, `phone.tsx`, `arrange.tsx`, `row.tsx`, `tools.ts` | Read and change the new fields |

---

### Task 1: The schema's new parts and the reducer

The code of this task and the next has been run against this repository: its tests pass and it type-checks.

**Files:**
- Modify: `src/core/document.schema.json`, `src/core/document.ts` (type exports)
- Create: `src/core/home.ts`
- Test: `src/core/home.test.ts`

**Interfaces:**
- Produces: types `Icon { kind: 'icon'; id; entry?; item?; cells? }`, `Card { kind: 'card'; id; entry?; item; title?; detail?; state?; cells? }`, `HomeThing = Icon | Card`, `OldIcon` (today's icon, deleted in Task 4); `Container`, `Position`, `HomeAction`; `reduceHome(d, a, listed): { doc: Document; id: string } | undefined`; `findThing(d, id)`; `thingsIn(d, container)`; `sameThing(a, b)`. `Document.dock` and `Workspace.home` are optional until Tasks 3 and 4.

- [ ] **Step 1: Write the failing test**, `src/core/home.test.ts`:

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDocument, roundTrips, type Card, type Document, type Icon } from './document.ts'
import { findThing, reduceHome, type HomeAction } from './home.ts'

const all = () => true
const icon = (id: string, more: Partial<Icon> = {}): Icon => ({ kind: 'icon', id, entry: id, ...more })
const card = (id: string, more: Partial<Card> = {}): Card => ({ kind: 'card', id, item: { address: `https://${id}.example/` }, ...more })
const doc = (dock: Icon[], ...homes: (Icon | Card)[][]): Document => ({
  skin: {},
  dock,
  workspaces: homes.map((home, i) => ({ id: `w${i + 1}`, open: [], icons: [], home })),
})
const act = (d: Document, a: HomeAction, listed: (e: string) => boolean = all) => reduceHome(d, a, listed)
const dockOf = (d?: Document) => d?.dock?.map((t) => t.id)
const homeOf = (d: Document | undefined, n = 0) => d?.workspaces[n].home?.map((t) => t.id)
const cell = (x: number, y: number, w = 1, h = 1) => ({ x, y, w, h })

test('an icon moves from Home to the dock and back, its cell not kept in the dock, and every result reloads whole', () => {
  const d = doc([icon('b')], [icon('a', { cells: { desktop: cell(2, 1) } })])
  const docked = act(d, { type: 'move', id: 'a', to: { dock: true }, at: { before: 'b' } })!
  assert.deepEqual(dockOf(docked.doc), ['a', 'b'])
  assert.deepEqual(homeOf(docked.doc), [])
  assert.equal(findThing(docked.doc, 'a')!.thing.cells, undefined)
  assert.ok(roundTrips(docked.doc))
  const back = act(docked.doc, { type: 'move', id: 'a', to: { workspace: 'w1' }, at: { bp: 'phone', cell: cell(0, 0) } })!
  assert.deepEqual(findThing(back.doc, 'a'), { thing: icon('a', { cells: { phone: cell(0, 0) } }), in: { workspace: 'w1' } })
  assert.ok(roundTrips(back.doc))
})

test('a card stands on a workspace and never in the dock', () => {
  const d = doc([], [card('c')])
  assert.equal(act(d, { type: 'move', id: 'c', to: { dock: true } }), undefined)
  assert.equal(act(d, { type: 'add', to: { dock: true }, thing: card('n') }), undefined)
  assert.equal(parseDocument({ ...d, dock: [card('n')] }).doc?.dock?.length, 0)
})

test('an icon is of an entry or an item: one of neither is dropped alone', () => {
  const { doc: kept, dropped } = parseDocument({ ...doc([icon('a')], [card('c')]), dock: [icon('a'), { kind: 'icon', id: 'none' }] })
  assert.deepEqual(dockOf(kept), ['a'])
  assert.deepEqual(homeOf(kept), ['c'])
  assert.ok(dropped.length)
})

test('a file or a link may stand in the dock', () => {
  const link: Icon = { kind: 'icon', id: 'l', item: { address: 'https://x.example/', name: 'X' } }
  const { doc: d } = act(doc([icon('a')], []), { type: 'add', to: { dock: true }, thing: link })!
  assert.deepEqual(d.dock, [icon('a'), link])
  assert.ok(roundTrips(d))
})

test('adding one of the same entry and address answers the one there; an icon and a card are two', () => {
  const d = doc([], [icon('n1', { entry: 'notes' })])
  assert.deepEqual(act(d, { type: 'add', to: { workspace: 'w1' }, thing: icon('n2', { entry: 'notes' }) }), { doc: d, id: 'n1' })
  const both = act(d, { type: 'add', to: { workspace: 'w1' }, thing: card('n3', { entry: 'notes' }) })!
  assert.deepEqual(homeOf(both.doc), ['n1', 'n3'])
})

test('a card opened again takes the state it is opened with', () => {
  const d = doc([], [card('c', { state: { a: 1 } })])
  const again = act(d, { type: 'add', to: { workspace: 'w1' }, thing: { ...card('c'), id: 'new', state: { a: 2 } } })!
  assert.equal(again.id, 'c')
  assert.deepEqual((findThing(again.doc, 'c')!.thing as Card).state, { a: 2 })
})

test('an id the document has already makes nothing', () => {
  const d = doc([icon('a')], [])
  assert.equal(act(d, { type: 'add', to: { workspace: 'w1' }, thing: icon('a', { entry: 'other' }) }), undefined)
})

test('what is not shown is not acted on, and a hidden dock icon stays where it is saved', () => {
  const d = doc([icon('a'), icon('hidden'), icon('b')], [])
  const listed = (e: string) => e !== 'hidden'
  for (const a of [{ type: 'remove', id: 'hidden' }, { type: 'move', id: 'hidden', to: { workspace: 'w1' } }] as HomeAction[])
    assert.equal(act(d, a, listed), undefined)
  assert.deepEqual(dockOf(act(d, { type: 'move', id: 'b', to: { dock: true }, at: { before: 'a' } }, listed)!.doc), ['b', 'a', 'hidden'])
  assert.deepEqual(dockOf(act(d, { type: 'move', id: 'a', to: { dock: true } }, listed)!.doc), ['hidden', 'b', 'a'])
  // Last already as the dock shows it, or before what it stands before: nothing is written.
  assert.equal(act(doc([icon('a'), icon('b'), icon('hidden')], []), { type: 'move', id: 'b', to: { dock: true } }, listed), undefined)
  assert.equal(act(d, { type: 'move', id: 'a', to: { dock: true }, at: { before: 'b' } }, listed), undefined)
  assert.equal(act(d, { type: 'move', id: 'a', to: { dock: true }, at: { before: 'a' } }, listed), undefined)
})

test('moved to another workspace, a thing keeps no place that covers one there', () => {
  const at = { cells: { desktop: cell(0, 0, 4, 3), phone: cell(0, 5, 4, 3) } }
  const d = doc([], [card('c', at)], [icon('a', { cells: { desktop: cell(1, 1) } })])
  const { doc: next } = act(d, { type: 'move', id: 'c', to: { workspace: 'w2' } })!
  assert.deepEqual(homeOf(next, 1), ['a', 'c'])
  assert.deepEqual(findThing(next, 'c')!.thing.cells, { desktop: { w: 4, h: 3 }, phone: cell(0, 5, 4, 3) })
  assert.equal(act(d, { type: 'move', id: 'c', to: { workspace: 'gone' } }), undefined)
})

test('placing and reporting change only what differs', () => {
  const d = doc([], [card('c', { cells: { desktop: cell(0, 0, 4, 3) } }), icon('a')])
  assert.equal(act(d, { type: 'place', id: 'c', bp: 'desktop', cell: cell(0, 0, 4, 3) }), undefined)
  assert.deepEqual(findThing(act(d, { type: 'move', id: 'c', to: { workspace: 'w1' }, at: { bp: 'desktop', cell: cell(4, 0, 4, 3) } })!.doc, 'c')!.thing.cells, { desktop: cell(4, 0, 4, 3) })
  assert.equal((findThing(act(d, { type: 'card', id: 'c', title: 'T' })!.doc, 'c')!.thing as Card).title, 'T')
  assert.equal(act(act(d, { type: 'card', id: 'c', title: 'T' })!.doc, { type: 'card', id: 'c', title: 'T' }), undefined)
  assert.equal(act(d, { type: 'card', id: 'a', title: 'T' }), undefined)
})
```

- [ ] **Step 2: Run it.** `node --test src/core/home.test.ts`. Expected: FAIL, cannot find module `./home.ts`.

- [ ] **Step 3: Change the schema.** Apply to `src/core/document.schema.json`:

```diff
@@ -8,6 +8,7 @@
   "properties": {
     "skin": { "$ref": "#/$defs/skin" },
     "pinned": { "type": "array", "items": { "type": "string" }, "description": "The listed entries pinned to the dock, by id: one dock for the whole desktop, as macOS, Windows and GNOME have one across their desktops." },
+    "dock": { "type": "array", "items": { "$ref": "#/$defs/icon" }, "description": "The dock's icons, first to last: one dock for the whole desktop, as macOS, Windows and GNOME have one across their desktops." },
     "workspaces": { "type": "array", "items": { "$ref": "#/$defs/workspace" }, "minItems": 1, "maxItems": 10, "description": "The row, first to last; ten at most." },
     "sidebars": { "type": "object", "additionalProperties": { "$ref": "#/$defs/sidebar" }, "description": "What is the user's of each sidebar, by its side: `left` and `right`. A sidebar keeps its width from the workspaces, so no window is under it." },
     "shells": { "type": "array", "items": { "type": "object" }, "description": "Shells of the user's own, beside the host's. Each is checked against the shell's schema where it is drawn, and one that breaks it is not offered." }
@@ -40,7 +41,8 @@
         "open": { "type": "array", "items": { "$ref": "#/$defs/open" } },
         "previous": { "type": "array", "items": { "$ref": "#/$defs/open" }, "description": "Previous open windows kept for app launch recovery." },
         "closed": { "type": "array", "items": { "$ref": "#/$defs/open" }, "maxItems": 20, "description": "Recently closed windows, oldest first." },
-        "icons": { "type": "array", "items": { "$ref": "#/$defs/icon" } },
+        "icons": { "type": "array", "items": { "$ref": "#/$defs/oldIcon" } },
+        "home": { "type": "array", "items": { "$ref": "#/$defs/homeThing" }, "description": "What stands on the workspace's grid: icons and cards." },
         "order": { "type": "array", "items": { "type": "string", "minLength": 1 }, "description": "The tiling order: the ids of the workspace's windows, first to last, as the automatic arrangement places them. Separate from `open`, which is the stacking order." },
         "arrangement": {"type": "array", "minItems": 1, "items": {"$ref": "#/$defs/windowColumn"}, "description": "The chosen window arrangement, shared by every shell: columns of places, each with an id of its own. A place with no window is empty."}
       }
@@ -81,8 +83,8 @@
         "cells": { "$ref": "#/$defs/cells" }
       }
     },
-    "icon": {
-      "title": "Icon",
+    "oldIcon": {
+      "title": "OldIcon",
       "type": "object",
       "required": ["id", "item"],
       "properties": {
@@ -92,6 +94,42 @@
         "cells": { "$ref": "#/$defs/cells" }
       }
     },
+    "icon": {
+      "title": "Icon",
+      "description": "An icon on Home or in the dock. With an entry alone it is that app itself, opened at the entry's address as the host gives it now; with an item it is a file or a link, of the entry that owns its address where one does.",
+      "type": "object",
+      "required": ["kind", "id"],
+      "if": { "not": { "required": ["entry"] } },
+      "then": { "required": ["item"] },
+      "properties": {
+        "kind": { "const": "icon" },
+        "id": { "type": "string", "minLength": 1, "description": "Its own, unique in the document: what every action on it names." },
+        "entry": { "type": "string", "minLength": 1, "description": "The id of the host's entry it is of." },
+        "item": { "$ref": "#/$defs/item" },
+        "cells": { "$ref": "#/$defs/cells" }
+      }
+    },
+    "card": {
+      "title": "Card",
+      "description": "An item drawn in place on a workspace's grid, with what its renderer keeps.",
+      "type": "object",
+      "required": ["kind", "id", "item"],
+      "properties": {
+        "kind": { "const": "card" },
+        "id": { "type": "string", "minLength": 1, "description": "Its own, unique in the document." },
+        "entry": { "type": "string", "minLength": 1, "description": "The id of the host's entry that opened it, kept wherever its address goes." },
+        "item": { "$ref": "#/$defs/item" },
+        "title": { "type": "string", "description": "Content title reported by the renderer." },
+        "detail": { "type": "string", "description": "Short content summary, such as a tab count." },
+        "state": { "type": "object", "additionalProperties": true, "description": "Serializable state owned and validated by the renderer." },
+        "cells": { "$ref": "#/$defs/cells" }
+      }
+    },
+    "homeThing": {
+      "title": "HomeThing",
+      "description": "What may stand on Home, told apart by its kind.",
+      "anyOf": [{ "$ref": "#/$defs/icon" }, { "$ref": "#/$defs/card" }]
+    },
     "box": {
       "title": "Box",
       "description": "A place and size in px.",
```

An icon's rule is written with `if`/`then` and not `anyOf`, because `anyOf` gives the generated type an index signature. The checker drops only the icon or card that is broken, not the list.

- [ ] **Step 4: Generate the types and export them.** Run `node src/gen.ts`. In the `export type { ... } from './document.gen.ts'` list of `src/core/document.ts` add `Card`, `HomeThing` and `OldIcon`.

- [ ] **Step 5: Write `src/core/home.ts`:**

```ts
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
```

- [ ] **Step 6: Run the checks.** Expected: all pass, the ten of `home.test.ts` among them.

- [ ] **Step 7: Commit.** `git add -A src && git commit -m "Home and the dock as one model: the schema's parts and the reducer"`

---

### Task 2: The store's `home`, unique ids and what is shown

**Files:**
- Modify: `src/core/document.ts` (`validSlots`, `visibleWorkspace`, `visibleOf`, `emptyWorkspace`), `src/core/index.ts`, `src/store.ts`
- Test: `src/storage/home.test.ts`

**Interfaces:**
- Consumes: Task 1's `reduceHome`, `findThing`, `HomeAction`.
- Produces: `store.getState().home(action: HomeAction): { id: string; workspace?: string } | undefined`. `visible.dock` and `visible.workspaces[n].home` hold what is shown.

- [ ] **Step 1: Write the failing test**, `src/storage/home.test.ts`:

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDesktopStore } from '../store.ts'

const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
const files = { id: 'files', name: 'Files', address: 'files:/', scope: 'files:/' }
const start = (more: object = {}) => ({ skin: {}, dock: [], workspaces: [{ id: 'w1', open: [], icons: [], home: [] }], ...more })
const make = (document: unknown = start()) => createDesktopStore({ document, entries: [notes, files] })

test("an app's own address is kept by its entry alone; one of its items keeps its address", () => {
  const s = make()
  const app = s.getState().home({ type: 'add', to: { dock: true }, thing: { kind: 'icon', item: { address: 'https://notes.example' } } })!
  assert.equal(app.workspace, undefined)
  assert.deepEqual(s.getState().doc.dock, [{ kind: 'icon', id: app.id, entry: 'notes' }])
  const file = s.getState().home({ type: 'add', to: { workspace: 'w1' }, thing: { kind: 'icon', item: { address: 'files:/a.txt' } } })!
  assert.deepEqual(s.getState().doc.workspaces[0].home, [{ kind: 'icon', id: file.id, entry: 'files', item: { address: 'files:/a.txt' } }])
  assert.equal(file.workspace, 'w1')
})

test('a thing moved past the last page makes that workspace, once', () => {
  const s = make(start({ dock: [{ kind: 'icon', id: 'n', entry: 'notes' }] }))
  const past = s.getState().next.id
  assert.deepEqual(s.getState().home({ type: 'move', id: 'n', to: { workspace: past } }), { id: 'n', workspace: past })
  assert.deepEqual(s.getState().doc.workspaces.map((w) => w.id), ['w1', past])
  assert.notEqual(s.getState().next.id, past)
  assert.equal(s.getState().home({ type: 'move', id: 'gone', to: { workspace: s.getState().next.id } }), undefined)
  assert.equal(s.getState().doc.workspaces.length, 2)
})

test('what an unlisted entry holds is saved and not shown, in the dock and on Home, and comes back', () => {
  const s = make(start({ dock: [{ kind: 'icon', id: 'n', entry: 'notes' }], workspaces: [{ id: 'w1', open: [], icons: [], home: [{ kind: 'icon', id: 'm', entry: 'notes' }] }] }))
  s.getState().setListed([files])
  assert.deepEqual([s.getState().visible.dock, s.getState().visible.workspaces[0].home], [[], []])
  assert.equal(s.getState().home({ type: 'remove', id: 'n' }), undefined)
  assert.equal(s.getState().doc.dock!.length, 1)
  s.getState().setListed([notes, files])
  assert.equal(s.getState().visible, s.getState().doc)
})

test('an id is one thing’s in the whole document: a repeated one is dropped on load, and adds nothing', () => {
  const s = make(start({ dock: [{ kind: 'icon', id: 'n', entry: 'notes' }], workspaces: [{ id: 'w1', open: [], icons: [], home: [{ kind: 'icon', id: 'n', entry: 'files' }] }] }))
  assert.equal(s.getState().doc.workspaces[0].home!.length, 0)
  assert.equal(s.getState().home({ type: 'add', to: { workspace: 'w1' }, thing: { kind: 'icon', id: 'n', entry: 'files' } }), undefined)
})
```

- [ ] **Step 2: Run it.** `node --test src/storage/home.test.ts`. Expected: FAIL, `home is not a function`.

- [ ] **Step 3: Apply this change:**

```diff
diff --git a/packages/react/src/core/document.ts b/packages/react/src/core/document.ts
index 318dab0..72578c1 100644
--- a/packages/react/src/core/document.ts
+++ b/packages/react/src/core/document.ts
@@ -91,7 +91,8 @@ function validSlots(doc: Document): Document {
   const named = new Set<string>()
   const kept = doc.workspaces.filter((ws) => !named.has(ws.id) && !!named.add(ws.id))
   // What is open, and the icons, first across the whole document; then the history, whose ids none of those may have.
-  const live = kept.map((ws) => ({ open: ws.open.filter(first), icons: ws.icons.filter(first) }))
+  const dock = doc.dock?.filter(first)
+  const live = kept.map((ws) => ({ open: ws.open.filter(first), icons: ws.icons.filter(first), home: ws.home?.filter(first) }))
   const history = new Map<string, number>()
   // A place's id is one place's in the whole document, and no window's, card's or icon's: an arrangement with one taken
   // goes, as one broken does, its windows kept.
@@ -107,7 +108,7 @@ function validSlots(doc: Document): Document {
     return rest
   }
   const workspaces = kept.map((ws, n) => {
-    const { open, icons } = live[n]
+    const { open, icons, home } = live[n]
     // A closed window may also be a previous one, the same window kept for both: each list is checked on its own, and
     // a window kept in one workspace's history is in no other's.
     const listOf = (list?: Open[]) => {
@@ -121,12 +122,13 @@ function validSlots(doc: Document): Document {
     const same =
       open.length === ws.open.length &&
       icons.length === ws.icons.length &&
+      home?.length === ws.home?.length &&
       closed?.length === ws.closed?.length &&
       previous?.length === ws.previous?.length
-    return withoutStaleOccupants(same ? ws : { ...ws, open, icons, ...(closed && { closed }), ...(previous && { previous }) })
+    return withoutStaleOccupants(same ? ws : { ...ws, open, icons, ...(home && { home }), ...(closed && { closed }), ...(previous && { previous }) })
   }).map(withUniquePlaceIds) // once every window's, icon's, history's and workspace's id is known
-  return workspaces.length !== doc.workspaces.length || workspaces.some((w, i) => w !== doc.workspaces[i])
-    ? { ...doc, workspaces }
+  return dock?.length !== doc.dock?.length || workspaces.length !== doc.workspaces.length || workspaces.some((w, i) => w !== doc.workspaces[i])
+    ? { ...doc, workspaces, ...(dock && { dock }) }
     : doc
 }
 // The workspace with every place whose window it does not hold, or that holds one another place holds, left empty.
@@ -151,15 +153,17 @@ function withoutStaleOccupants(ws: Workspace): Workspace {
 export function visibleWorkspace(ws: Workspace, listed: (entry: string) => boolean): Workspace {
   const shown = (of: { entry?: string }) => of.entry === undefined || listed(of.entry)
   const icons = ws.icons.filter(shown),
+    home = ws.home?.filter(shown),
     open = ws.open.filter(shown),
     closed = ws.closed?.filter(shown),
     previous = ws.previous?.filter(shown)
   return icons.length === ws.icons.length &&
+    home?.length === ws.home?.length &&
     open.length === ws.open.length &&
     closed?.length === ws.closed?.length &&
     previous?.length === ws.previous?.length
     ? ws
-    : withoutStaleOccupants({ ...ws, icons, open, ...(closed && { closed }), ...(previous && { previous }) })
+    : withoutStaleOccupants({ ...ws, icons, open, ...(home && { home }), ...(closed && { closed }), ...(previous && { previous }) })
 }
 
 /** What is shown of a document for one set of the host's entries, each workspace worked out once per saved one, so what
@@ -177,11 +181,12 @@ export function visibleOf(listed: (entry: string) => boolean) {
     if (!v) {
       // The dock's pins of a listed entry, and each workspace as it is shown.
       const shown = doc.workspaces.map(workspace),
-        pinned = doc.pinned?.filter(listed)
+        pinned = doc.pinned?.filter(listed),
+        dock = doc.dock?.filter((i) => i.entry === undefined || listed(i.entry))
       v =
-        shown.every((w, i) => w === doc.workspaces[i]) && pinned?.length === doc.pinned?.length
+        shown.every((w, i) => w === doc.workspaces[i]) && pinned?.length === doc.pinned?.length && dock?.length === doc.dock?.length
           ? doc
-          : { ...doc, workspaces: shown, ...(pinned && { pinned }) }
+          : { ...doc, workspaces: shown, ...(pinned && { pinned }), ...(dock && { dock }) }
       documents.set(doc, v)
     }
     return v
@@ -189,7 +194,7 @@ export function visibleOf(listed: (entry: string) => boolean) {
   return { document }
 }
 
-export const emptyWorkspace = (id: string): Workspace => ({ id, open: [], icons: [] })
+export const emptyWorkspace = (id: string): Workspace => ({ id, open: [], icons: [], home: [] })
 /** A document of one empty workspace. */
 export const empty: Document = { skin: {}, workspaces: [emptyWorkspace('1')] }
 
diff --git a/packages/react/src/core/index.ts b/packages/react/src/core/index.ts
index 2ab1d5b..faae381 100644
--- a/packages/react/src/core/index.ts
+++ b/packages/react/src/core/index.ts
@@ -3,5 +3,6 @@ export * from './document.ts'
 export { evaluate, front, previousWindows, reduce, type Action, type Of, type WorkspaceAction } from './workspace.ts'
 export { snapAction, type Geometry, type LayoutAction, type Line } from './arrange.ts'
 export * from './workspaces.ts'
+export * from './home.ts'
 export * from './layout.ts'
 export * from './tiling.ts'
diff --git a/packages/react/src/store.ts b/packages/react/src/store.ts
index 7c1c90b..204a020 100644
--- a/packages/react/src/store.ts
+++ b/packages/react/src/store.ts
@@ -22,9 +22,11 @@ import {
   type Workspace,
   visibleWorkspace,
   newId,
+  normalize,
 } from './core/index.ts'
 import { moveToWorkspace, pin, unpin, visibleOf } from './core/index.ts'
 import { evaluate } from './core/workspace.ts'
+import { findThing, reduceHome, type HomeAction } from './core/home.ts'
 import { listedItem } from './listed.ts'
 import { shallow as shallowEqual } from 'zustand/shallow'
 import { withSidebarState, sidebarsOf, sides, type Shown, type Side } from './sidebars.ts'
@@ -78,6 +80,10 @@ export type DesktopStore = StoreApi<{
    * none where it would not be done or would change nothing. What a gesture draws while it lasts; let go, it dispatches
    * the same action, which is worked out again on the workspace as it is then. */
   preview(key: string, a: Action): Workspace | undefined
+  /** The one way Home and the dock change: icons and cards added, moved between any two of them, placed and removed, as
+   * `reduceHome` says. A workspace is named by its key (`next`, a new one past the last). Answers the id of what it acted
+   * on and the workspace it is in, none for the dock; or nothing where it was not applied. */
+  home(action: HomeAction): { id: string; workspace?: string } | undefined
   /** A window, a card or an icon moved, by its id where it is shown, from the workspace of one key to that of another
    * (`next`: a new one past the last), wherever they are when it comes. */
   moveToWorkspace(from: string, to: string, what: { id: string } | { icon: string }): Done | undefined
@@ -154,9 +160,11 @@ const sameEntry = (a: Entry, b: Entry) => {
 
 // Whether a window, card or icon of the document, open, closed or kept, has the id.
 const taken = (doc: Document, id: string) =>
+  !!doc.dock?.some((i) => i.id === id) ||
   doc.workspaces.some(
     (w) =>
       w.icons.some((i) => i.id === id) ||
+      w.home?.some((t) => t.id === id) ||
       [...w.open, ...(w.closed ?? []), ...(w.previous ?? [])].some((o) => o.id === id),
   )
 
@@ -286,6 +294,36 @@ export function createDesktopStore({
       set(documented(e.d, get().next))
       return { workspace: e.next.id, id: e.id }
     },
+    home(given) {
+      let a: HomeAction
+      try {
+        a = JSON.parse(JSON.stringify(given)) as HomeAction
+      } catch {
+        return
+      }
+      const { doc, next, capture, listed } = get()
+      if (a.type === 'add') {
+        const { thing } = a
+        if (thing.id !== undefined && taken(doc, thing.id)) return
+        thing.id ??= newId()
+        if (thing.item) thing.entry ??= capture(thing.item)
+        // The app's own address is the app itself: kept by its entry alone, so it follows the address the host gives it.
+        const entry = thing.kind === 'icon' && thing.item && !thing.item.name && !thing.item.icon && listed.find((l) => l.id === thing.entry)
+        if (entry && normalize(thing.item!.address) === normalize(entry.address)) delete thing.item
+      }
+      // On the page past the last, the workspace kept ready is made in the same change.
+      const to = 'to' in a && 'workspace' in a.to && a.to.workspace === next.id
+      if (to && doc.workspaces.length >= MAX_WORKSPACES) return
+      const base = to ? { ...doc, workspaces: [...doc.workspaces, next] } : doc,
+        done = reduceHome(base, a, (entry) => ids.has(entry))
+      if (!done) return
+      if (done.doc !== base) {
+        if (!roundTrips(done.doc)) return
+        set({ ...documented(done.doc, next), shown: kept(get().shown, doc, done.doc) })
+      }
+      const at = findThing(done.doc, done.id)?.in
+      return { id: done.id, ...(at && 'workspace' in at && { workspace: at.workspace }) }
+    },
     preview(key, given) {
       const n = indexOf(key),
         a = n >= 0 ? filled(given) : undefined
```

- [ ] **Step 4: Run the checks.** Expected: all pass (209 under `src/core` and `src/storage`, 116 in vitest).

- [ ] **Step 5: Commit.** `git commit -am "The store changes Home and the dock by one method"` (add the new test first).

---

### Task 3: The dock reads and changes `dock`; `pinned` goes

**Files:**
- Modify: `src/core/document.schema.json`, `src/core/document.ts`, `src/core/workspaces.ts` (delete `pin`, `unpin`), `src/store.ts` (delete `pin`, `unpin`), `src/listed.ts`, `src/chrome.tsx:668-740`, `src/phone.tsx:26-135`, `src/home.tsx`
- Modify: `../../examples/chat/main.tsx:41`, `../../examples/orb/main.tsx:45`, `e2e/host.tsx:42`, `e2e/looks.spec.ts:18`, `e2e/desktop.spec.ts`
- Test: `src/core/document.test.ts`, `src/listed.test.ts`, `src/chrome.test.tsx`, `src/phone.test.tsx`; the `pin` tests of `src/core/workspaces.test.ts` and `src/storage/store.test.ts` are deleted where `home.test.ts` has the same case and rewritten with `home` where it has not

**Interfaces:**
- Consumes: `home(action)`.
- Produces: `ofIcon(listed: Entry[], i: { entry?: string; item?: Item }): Of | undefined` and `isApp(i: { entry?: string; item?: Item }): boolean` in `listed.ts`; `Document.dock` required; dock buttons carry `data-icon-id`; `parseDocument` accepts an old document.

- [ ] **Step 1: Write the failing tests.** In `src/core/document.test.ts`:

```ts
test('an old document keeps its windows and loses its pins', () => {
  const win = { id: 'a', item: { address: 'https://a.example/' }, mode: 'window', minimised: false }
  const { doc, dropped } = parseDocument({ skin: { mode: 'dark' }, pinned: ['notes'], workspaces: [{ id: '1', open: [win], icons: [] }] })
  assert.deepEqual(doc?.dock, [])
  assert.equal('pinned' in doc!, false)
  assert.deepEqual([doc!.skin, doc!.workspaces[0].open], [{ mode: 'dark' }, [win]])
  assert.deepEqual(dropped, [])
})
```

In `src/listed.test.ts`:

```ts
test("an icon of an entry alone opens at the entry's address as it is now; one with an item at the item's", () => {
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/new' }
  assert.deepEqual(ofIcon([notes], { entry: 'notes' }), { entry: 'notes', item: { address: 'https://notes.example/new' } })
  assert.deepEqual(ofIcon([notes], { item: { address: 'files:/a' } }), { item: { address: 'files:/a' } })
  assert.equal(ofIcon([], { entry: 'notes' }), undefined)
})
```

In `src/chrome.test.tsx`, a dock of `[{ kind: 'icon', id: 'l', item: { address: 'https://x.example/', name: 'X' } }]` draws a button named `X`, and a click on it leaves one open window at `https://x.example/`. Render it as the file's other tests render `<Desktop>`.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Load old documents.** In `src/core/document.ts`, call it first in `parseDocument` (`value = current(value)`):

```ts
// A document from before Home and the dock were one model: what it kept of them is not read, and what it lacks is empty.
// The value itself where there is nothing to do, so a document that needs nothing is loaded as the object it is.
function current(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const d = value as Record<string, unknown>
  if (d.dock !== undefined && !('pinned' in d)) return value
  const { pinned: _, ...rest } = d
  return { ...rest, dock: d.dock ?? [] }
}
```

In the schema delete `pinned` and make `required` `["skin", "dock", "workspaces"]`; run `node src/gen.ts`; `empty` gets `dock: []`; delete every `pinned` branch from `visibleOf`, and the `?.`/`??` that `dock` no longer needs. The type checker lists the document literals in tests that need `dock: []`.

- [ ] **Step 4: Add to `src/listed.ts`:**

```ts
/** What an icon opens, as an item and the entry it is of: its own item; else its entry's address, as the host gives it
 * now. None where it has neither. */
export function ofIcon(listed: Entry[], i: { entry?: string; item?: Item }): Of | undefined {
  const item = i.item ?? listed.find((l) => l.id === i.entry)?.address
  if (item === undefined) return
  return { ...(i.entry !== undefined && { entry: i.entry }), item: typeof item === 'string' ? { address: item } : item }
}
/** Whether an icon is the app itself, not one of its files or a link. */
export const isApp = (i: { entry?: string; item?: Item }) => i.entry !== undefined && !i.item
```

- [ ] **Step 5: Draw the dock from it.** In `Entries` (`src/chrome.tsx`) replace `pins`, `pinned` and `shown`:

```tsx
  const dock = useStore(store, (s) => s.visible.dock)
  // Each icon of the dock, then each open app with no icon of its own there.
  const icons = list === 'pinned' ? dock : []
  const shown: { key: string; icon?: Icon; of: Of; entry?: Entry; name: string }[] = [
    ...icons.flatMap((icon) => {
      const of = ofIcon(listed, icon)
      return of ? [{ key: icon.id, icon, of, entry: entryOf(listed, of), name: nameOf(listed, of) }] : []
    }),
    ...listed
      .filter((l) => isOpen(l) && !icons.some((i) => isApp(i) && i.entry === l.id))
      .map((l) => ({ key: l.id, of: { entry: l.id, item: { address: l.address } }, entry: l, name: l.name })),
  ]
```

In the map, `l` becomes `{ key, icon, of, entry, name }`: `key={key}`, `data-app-icon={entry?.id}`, `data-icon-id={icon?.id}`, `data-entry={entry?.id}`; the tile is `<Tile {...entry} name={name} tile={of.item.icon ?? entry?.tile} size="size-(--tile)" />`; the strip's colours use `name` and `entry?.color`. `on` and `isFront` are the app's only where the button is the app itself: `const app = !icon || isApp(icon) ? entry : undefined`, then `on = !!app && isOpen(app)` and `isFront = !!app && front?.entry === app.id`. The click is `app ? open(app) : void store.getState().dispatch(key, iconOpen(listed, ws.open, of, { w: view.w, h: view.h }))`, with `key` of `useWorkspace()` renamed `workspace` so the two do not clash.

In `src/phone.tsx` the pins become `doc.dock.flatMap(...)` with the same `ofIcon`, `entryOf`, `nameOf` and `data-icon-id`. Let `openFull` take an action, so that a file opens by `iconOpen` too:

```tsx
  const openFull = (a: Action) => {
    const s = store.getState(),
      done = s.dispatch(keyAt(s, s.shown), a)
    const o = done?.id ? windowAt(store.getState(), done.workspace, done.id) : undefined
    if (o) setFull({ workspace: done!.workspace, windowId: o.id })
  }
```

Its two callers give `iconOpen(listed, ws?.open ?? [], of, { w: desktopView.w, h: desktopView.h })`, `ws` being `store.getState().visible.workspaces[shown]`.

- [ ] **Step 6: Drag and menu.** In `src/home.tsx`:

`pick` finds the icon pressed in the dock as it does on Home:

```tsx
      const icon =
        source === 'home'
          ? s.visible.workspaces[n]?.icons.find((i) => i.id === opener.dataset.iconId)
          : s.visible.dock.find((i) => i.id === opener.dataset.iconId)
```

The dock takes a drop of any icon (`canPin` no longer asks for `app`), its places are read by `data-icon-id`, and its commit is:

```tsx
          commit() {
            const s = store.getState(),
              at = { before: before?.dataset.iconId }
            // From the dock itself: another place in it.
            if (p.icon && p.source === 'dock') return !!s.home({ type: 'move', id: p.icon.id, to: { dock: true }, at })
            // From the launcher, or an app's icon on Home: the app is in the dock too, put where it was let go. On a phone
            // the icon on Home goes, as on iOS; on a desktop it stays, as the macOS Dock keeps a reference.
            const own = !p.icon || (!!app && normalize(p.item.address) === normalize(app.address))
            const thing = own ? { kind: 'icon' as const, entry: app!.id } : { kind: 'icon' as const, item: p.item, ...(p.icon!.entry !== undefined && { entry: p.icon!.entry }) }
            if (p.icon && !s.visible.workspaces.find((w) => w.id === p.key)?.icons.some((i) => i.id === p.icon!.id)) return false
            const was = s.doc,
              added = s.home({ type: 'add', to: { dock: true }, at, thing })
            if (!added) return false
            const moved = store.getState().doc !== was || !!s.home({ type: 'move', id: added.id, to: { dock: true }, at })
            // What it leaves goes only once it is in the dock. A file or a link is always moved.
            const left = p.icon && (narrow || !own) && s.dispatch(p.key, { type: 'removeIcon', id: p.icon.id })
            return moved || !!left
          },
```

Where a dock icon lands on Home (`if (moved && p.source === 'dock' && app) s.unpin(app.id)`), use `if (moved && p.source === 'dock' && p.icon) s.home({ type: 'remove', id: p.icon.id })`. `p.icon` now also names dock icons, so the grid is given an id only for one from Home: `const of = p.source === 'home' && p.icon ? p.icon : { item: p.item, entry: p.icon ? p.icon.entry : app!.id }`, and the branch that calls `moveToWorkspace` asks `p.source === 'home'` too. (Task 4 makes both of these one `move`.)

The menu's `pinned` is the dock's icon of the app, `useStore(store, (s) => menu && s.visible.dock.find((i) => isApp(i) && i.entry === menu.app.id))`, and its item does `home({ type: 'remove', id: pinned.id })` or `home({ type: 'add', to: { dock: true }, thing: { kind: 'icon', entry: menu.app.id } })`.

- [ ] **Step 7: Documents in examples and browser tests.** `pinned: ids` becomes `dock: ids.map((id) => ({ kind: 'icon', id: `dock-${id}`, entry: id }))` in the five files above; assertions on `.pinned` read `.dock.map((i) => i.entry)`. One browser test changes its meaning, the one that drags a document of an app to the dock (`e2e/desktop.spec.ts:931`): the document itself is now in the dock, and has left Home.

- [ ] **Step 8: Run the checks, then `npx playwright test -c e2e/playwright.config.ts`.** Compare the browser tests with a run at the commit before this task. Expected: no new failure.

- [ ] **Step 9: Commit.** `git commit -am "The dock holds icons: apps, files and links"`

---

### Task 4: Home's icons are in `home`; `icons` goes

**Files:**
- Modify: `src/core/document.schema.json`, `src/core/document.ts`, `src/core/workspace.ts` (delete `placeIcon`, `addIcon`, `removeIcon`, `sameIcon` and their cases in `validAction` and `actedOn`), `src/core/workspaces.ts`, `src/store.ts`, `src/grid.tsx`, `src/home.tsx`, `src/arrange.tsx:307`, `src/row.tsx:198`
- Test: `src/core/workspaces.test.ts`, `src/core/document.test.ts`, `src/home.test.tsx`; tests of the deleted actions go with them, `home.test.ts` having their cases

**Interfaces:**
- Consumes: `ofIcon`, `isApp`, `home(action)`.
- Produces: `Workspace.home` required; `moveToWorkspace(from, to, { id })` for open things only; `closeWorkspace` carries `home`.

- [ ] **Step 1: Write the failing test** in `src/core/workspaces.test.ts`:

```ts
test('closing a workspace moves its icons to the neighbour, none over one there', () => {
  const at = (x: number) => ({ cells: { desktop: { x, y: 0, w: 1, h: 1 } } })
  const d: Document = {
    skin: {},
    dock: [],
    workspaces: [
      { id: '1', open: [], home: [{ kind: 'icon', id: 'a', entry: 'a', ...at(0) }] },
      { id: '2', open: [], home: [{ kind: 'icon', id: 'b', entry: 'b', ...at(0) }, { kind: 'icon', id: 'c', entry: 'c', ...at(1) }] },
    ],
  }
  const next = closeWorkspace(d, 1)
  assert.deepEqual(next.workspaces.map((w) => w.id), ['1'])
  assert.deepEqual(next.workspaces[0].home.map((t) => [t.id, t.cells?.desktop?.x]), [['a', 0], ['b', undefined], ['c', 1]])
})
```

And in `src/core/document.test.ts`, an old workspace `{ id: '1', open: [], icons: [{ id: 'i', item: { address: 'x:' } }] }` loads as `{ id: '1', open: [], home: [] }`.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: The core.** In the schema delete `icons` and `oldIcon`, and require `["id", "open", "home"]`; run `node src/gen.ts`. `current` becomes:

```ts
function current(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const d = value as Record<string, unknown>
  const workspace = (w: unknown) => {
    if (!w || typeof w !== 'object' || Array.isArray(w)) return w
    const { icons, ...rest } = w as Record<string, unknown>
    return icons === undefined && rest.home !== undefined ? w : { ...rest, home: rest.home ?? [] }
  }
  const workspaces = Array.isArray(d.workspaces) ? d.workspaces.map(workspace) : undefined
  const same = d.dock !== undefined && !('pinned' in d) && (!workspaces || workspaces.every((w, i) => w === (d.workspaces as unknown[])[i]))
  if (same) return value
  const { pinned: _, ...rest } = d
  return { ...rest, dock: d.dock ?? [], ...(workspaces && { workspaces }) }
}
```

In `closeWorkspace` the loop over `ws.icons` becomes:

```ts
  for (const t of ws.home) moved = reduceHome(moved, { type: 'move', id: t.id, to: { workspace: d.workspaces[to].id } }, () => true)?.doc ?? moved
```

`moveToWorkspace` loses its `{ icon }` branch, and its `occupied` reads `ws.home`. Every icon was shown to be moved whatever is listed (`() => true`): closing a workspace loses nothing hidden.

- [ ] **Step 4: The grid.** In `src/grid.tsx` icons come from `home`:

```tsx
  const things = useStore(store, (s) => s.visible.workspaces[n]?.home) ?? NONE // a constant [] outside the component
  const icons = things.filter((t) => t.kind === 'icon')
```

`place` for an icon is `store.getState().home({ type: 'place', id, bp, cell })`. In `locate`, `of` for an icon is `{ id?: string; entry?: string; item?: Item }`, and `existing` is `icons.find((i) => (of.id ? i.id === of.id : sameThing(i, { kind: 'icon', ...of })))`. The commit for one not here is one change:

```tsx
          const s = store.getState(),
            to = { workspace: key },
            at = { bp, cell: cellOf(target) }
          // Moved here from the dock or another page, or added from the launcher: with its place, in one change.
          const done = of.id ? s.home({ type: 'move', id: of.id, to, at }) : s.home({ type: 'add', to, at, thing: { kind: 'icon', id: iconId, ...(of.entry !== undefined && { entry: of.entry }), ...(of.item && { item: of.item }) } })
          if (!done?.workspace) return false
          save(next.filter((l) => l.i !== id), layout, id)
          return landed(done.workspace, done.id)
```

`IconTile` opens by `iconOpen(listed, windows, ofIcon(listed, icon)!, ...)` and is removed by `home({ type: 'remove', id })`; its name and artwork read `ofIcon`.

- [ ] **Step 5: The drag layer.** In `src/home.tsx` an icon from Home, from another page and from the dock is now one case. The grid is asked with `p.icon ?? { entry: app!.id }`, its commit alone moves the icon, and the calls to `moveToWorkspace(..., { icon })`, to `dispatch({ type: 'removeIcon' })`, and the removal after a drop from the dock are deleted. In the dock's commit, `left` is `s.home({ type: 'remove', id: p.icon.id })`, and a file or a link is a single `s.home({ type: 'move', id: p.icon.id, to: { dock: true }, at })`. The menu's `placed` is found with `sameThing`, and it adds and removes with `home`.

- [ ] **Step 6: The other readers.** `arrange.tsx:307` draws `w.home.filter((t) => t.kind === 'icon').slice(0, 6)` through `ofIcon`; `row.tsx:198` asks `!ws.home.length`.

- [ ] **Step 7: Rewrite the documents in tests.** `icons: [{ id, entry, item, cells }]` becomes `home: [{ kind: 'icon', id, entry, item, cells }]`; an icon at its entry's own address drops its `item`. Run the checks and the browser tests as in Task 3. Expected: no new failure.

- [ ] **Step 8: Commit.** `git commit -am "Home's icons and the dock's are one kind of thing"`

---

### Task 5: Cards are in `home`; `open` holds windows alone

**Files:**
- Modify: `src/core/document.schema.json` (delete `mode` and `cells` from `open`), `src/core/document.ts` (`toFront`, `current`), `src/core/workspace.ts`, `src/core/workspaces.ts`, `src/desktop.tsx:26` (`RendererProps`), `src/content.tsx`, `src/grid.tsx`, `src/home.tsx`, `src/arrange.tsx:98,224,323`, `src/tools.ts`, and every `mode: 'window'` and `o.mode ===` that `git grep -n "mode" src` shows of an open thing
- Test: `src/core/document.test.ts`, `src/content.test.tsx`, `src/tools.test.tsx`, `src/renderers/mcp.test.tsx`

**Interfaces:**
- Consumes: `home(action)` with `add`, `card`, `remove`.
- Produces: `RendererProps['open']: Open | Card`; `cardDispatch(store: DesktopStore, key: string, a: Action): void` in `src/content.tsx`; the `open` action without `mode` and `cell`; `sameGroup(o, of)` without a mode.

- [ ] **Step 1: Write the failing tests.** In `src/core/document.test.ts`:

```ts
test('an old card is dropped, not opened as a window', () => {
  const o = (id: string, mode: string) => ({ id, item: { address: `https://${id}.example/` }, mode, minimised: false })
  const { doc } = parseDocument({ skin: {}, workspaces: [{ id: '1', icons: [], open: [o('c', 'card'), o('w', 'window')] }] })
  assert.deepEqual(doc!.workspaces[0].open, [{ id: 'w', item: { address: 'https://w.example/' }, minimised: false }])
})
```

In `src/content.test.tsx`, a renderer in a card on Home that calls `dispatch({ type: 'state', id: open.id, state: { n: 1 } })` leaves `{ n: 1 }` as the state of that card in `doc.workspaces[0].home`; one that calls `dispatch({ type: 'close', id: open.id })` leaves `home` empty. In `src/tools.test.tsx`, `open_app` with `card: true` puts a card in `home`, `list_windows` names it with its id, and `close_window` with that id removes it.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: The core.** `current`'s `workspace` also reads the open things, returning `w` itself where none has a `mode`:

```ts
  // An open thing had a mode: a window is kept without it, a card is not read.
  const windows = (list: unknown) =>
    Array.isArray(list) && list.some((o) => o && typeof o === 'object' && 'mode' in o)
      ? list.flatMap((o) => {
          if (!o || typeof o !== 'object') return [o]
          const { mode, cells: _, ...rest } = o as Record<string, unknown>
          return mode === 'card' ? [] : [rest]
        })
      : list
```

applied to `open`, `closed` and `previous` where the workspace has them. In `workspace.ts` delete the card branch of `open`, `placeCard`, `navigated`'s use by cards, and every `mode` test; `front` is the last window not minimised, and nothing else; `toFront` is `[...open.filter((x) => x.id !== o.id), o]`. In `moveToWorkspace` delete `occupied` and `cells`: a window has none.

- [ ] **Step 4: What a card's renderer says.** In `src/content.tsx`:

```tsx
/** What a card's renderer asks, as Home's own action: its state, its page's address and its end. What is a window's
 * alone (zoomed, minimised, focused) a card does not do; a new window of its app opens as any does. */
export function cardDispatch(store: DesktopStore, key: string, a: Action): void {
  const s = store.getState()
  if (a.type === 'state') s.home({ type: 'card', id: a.id, state: a.state, title: a.title, detail: a.detail })
  else if (a.type === 'navigated') s.home({ type: 'card', id: a.id, address: a.address })
  else if (a.type === 'close') s.home({ type: 'remove', id: a.id })
  else if (a.type === 'open') s.dispatch(key, a)
}
```

`reduceHome` copies only the fields it is given, so an absent `state` changes none. `Content` reads `'minimised' in open && open.minimised`. The grid's `Card` passes `(a) => cardDispatch(store, key, a)`, its address field and its remove button go through it, and `placeCard` becomes `home({ type: 'place', ... })`. A card dragged to another page is one `home({ type: 'move', id, to, at })`, and `HomeDrop.commit` no longer takes a workspace.

- [ ] **Step 5: Adding a card.** `arrange.tsx:98` is `home({ type: 'add', to: { workspace: key }, thing: { kind: 'card', item, entry, cells: { desktop: { w: CARD.w, h: CARD.h } } } })`; `added` (224) uses `sameThing` over `ws.home`; the picture (323) counts `kind === 'card'`. In `tools.ts` `open_app` with `card` does the same with its `state`; `desktop()` lists `ws.home`'s cards after the windows, each `a card (id …)`; `target` looks through the windows, then the cards, and `close_window` calls `home({ type: 'remove' })` for a card. The words the tools answer with do not change.

- [ ] **Step 6: Rewrite the documents in tests** (`open: [{ mode: 'card', … }]` to `home: [{ kind: 'card', … }]` without `mode` and `minimised`; `mode: 'window'` deleted). Run the checks and the browser tests. Expected: no new failure.

- [ ] **Step 7: Commit.** `git commit -am "Cards stand on Home; what is open is a window"`

---

### Task 6: The documents that describe it

**Files:**
- Modify: `../../docs/design.md` (sections "The document", "What is shown", "Home", and the bullets naming `pin`, `icons` or cards in `open`), `../../README.md` (Features: Home), `src/core/document.ts:1` and other header comments that name icons and pins

- [ ] **Step 1: Find every mention.** `git grep -n -E "pinned|\.icons|placeIcon|addIcon|removeIcon|placeCard|mode: 'card'" -- ../.. ':!../../docs/superpowers'`. Expected at the end of this task: only `ImageResource`'s and the shell's own `icons`, and `layout.list: 'pinned'`.

- [ ] **Step 2: Write them.** In `docs/design.md`, "The document" says: the dock is a list of icons, Home a list of icons and cards on a grid, a window is what is open; an icon of an entry alone is the app itself; all are changed by `home(action)`; an old document's icons, cards and pins are not read. In "Home", a file or a link dragged to the dock moves there, an app's icon is copied on a desktop.

- [ ] **Step 3: Run the checks, the browser tests and both examples' builds** (`npx vite build` in `examples/chat` and `examples/orb`). Expected: all pass.

- [ ] **Step 4: Commit.** `git commit -am "The design says what Home and the dock hold"`
