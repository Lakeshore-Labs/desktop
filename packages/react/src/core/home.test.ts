import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDocument, roundTrips, visibleOf, type Card, type Document, type Folder, type Icon } from './document.ts'
import { findThing, reduceHome, standsIn, thingsIn, type HomeAction } from './home.ts'

const all = () => true
const icon = (id: string, more: Partial<Icon> = {}): Icon => ({ kind: 'icon', id, entry: id, ...more })
const card = (id: string, more: Partial<Card> = {}): Card => ({ kind: 'card', id, item: { address: `https://${id}.example/` }, ...more })
const doc = (dock: (Icon | Folder)[], ...homes: (Icon | Card | Folder)[][]): Document => ({
  skin: {},
  dock,
  workspaces: homes.map((home, i) => ({ id: `w${i + 1}`, windows: [], home })),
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

const folder = (id: string, items: Icon[], more: Partial<Folder> = {}): Folder => ({ kind: 'folder', id, name: 'Folder', icons: items, ...more })
const inside = (d: Document | undefined, id: string) => (thingsIn(d!, { folder: id }) ?? []).map((t) => t.id)

test('an icon put on another makes a folder in its place, on Home and in the dock; the next goes in it, last', () => {
  const at = { desktop: cell(3, 1) }
  const d = doc([icon('x'), icon('y')], [icon('a', { cells: at }), icon('b', { cells: { desktop: cell(0, 0) } }), icon('c')])
  const made = act(d, { type: 'group', icon: 'b', onto: 'a', folder: 'f', name: 'Work' })!
  assert.equal(made.id, 'f')
  assert.deepEqual(made.doc.workspaces[0].home, [folder('f', [icon('a'), icon('b')], { name: 'Work', cells: at }), icon('c')])
  assert.ok(roundTrips(made.doc))
  const more = act(made.doc, { type: 'group', icon: 'c', onto: 'f' })!
  assert.deepEqual(inside(more.doc, 'f'), ['a', 'b', 'c'])
  // From the dock, one dropped on the dock's last: its place in the row.
  const docked = act(more.doc, { type: 'group', icon: 'x', onto: 'y', folder: 'g' })!
  assert.deepEqual(docked.doc.dock, [folder('g', [icon('y'), icon('x')])])
  assert.ok(roundTrips(docked.doc))
})

test('a new icon is put in a folder too; one of what is there already adds none', () => {
  const d = doc([], [icon('a'), icon('b')])
  const made = act(d, { type: 'group', icon: icon('n', { entry: 'new' }), onto: 'a', folder: 'f' })!
  assert.deepEqual(inside(made.doc, 'f'), ['a', 'n'])
  assert.equal(act(made.doc, { type: 'group', icon: icon('m', { entry: 'new' }), onto: 'f' })!.doc, made.doc)
  assert.equal(act(d, { type: 'group', icon: icon('m', { entry: 'a' }), onto: 'a', folder: 'f' }), undefined)
  assert.deepEqual(act(made.doc, { type: 'add', to: { workspace: 'w1' }, thing: icon('m', { entry: 'new' }) }), { doc: made.doc, id: 'n' })
})

test('what may not be grouped is not: a card, a folder, itself, onto an icon in a folder, or without a new id', () => {
  const d = doc([], [icon('a'), icon('b'), card('c'), folder('f', [icon('i'), icon('j')])])
  for (const [from, onto] of [['c', 'a'], ['a', 'c'], ['f', 'a'], ['a', 'a'], ['a', 'i'], ['i', 'f'], ['a', 'none'], ['none', 'a']])
    assert.equal(act(d, { type: 'group', icon: from, onto, folder: 'n' }), undefined, `${from} onto ${onto}`)
  assert.equal(act(d, { type: 'group', icon: 'a', onto: 'b' }), undefined)
  assert.equal(act(d, { type: 'group', icon: 'a', onto: 'b', folder: 'c' }), undefined)
  assert.equal(act(d, { type: 'move', id: 'f', to: { folder: 'f' } }), undefined)
  assert.equal(act(d, { type: 'move', id: 'c', to: { folder: 'f' } }), undefined)
})

test('a folder left with one icon is that icon, where the folder was', () => {
  const at = { desktop: cell(3, 1) }
  const d = doc([icon('x'), folder('g', [icon('p'), icon('q')])], [folder('f', [icon('a'), icon('b')], { cells: at })])
  const out = act(d, { type: 'move', id: 'a', to: { workspace: 'w1' }, at: { bp: 'desktop', cell: cell(0, 0) } })!
  assert.deepEqual(out.doc.workspaces[0].home, [icon('b', { cells: at }), icon('a', { cells: { desktop: cell(0, 0) } })])
  assert.deepEqual(act(d, { type: 'remove', id: 'p' })!.doc.dock, [icon('x'), icon('q')])
  assert.deepEqual(act(d, { type: 'group', icon: 'p', onto: 'x', folder: 'n' })!.doc.dock, [folder('n', [icon('x'), icon('p')]), icon('q')])
  for (const { doc } of [out]) assert.ok(roundTrips(doc))
})

test('an icon taken out of a folder of two, to before that folder, goes before the one left', () => {
  const d = doc([icon('x'), folder('g', [icon('p'), icon('q')]), icon('y')], [])
  const to = (id: string, before: string) => act(d, { type: 'move', id, to: { dock: true }, at: { before } })!.doc.dock!.map((t) => t.id)
  assert.deepEqual(to('p', 'g'), ['x', 'p', 'q', 'y'])
  assert.deepEqual(to('q', 'g'), ['x', 'q', 'p', 'y'])
  assert.deepEqual(to('p', 'x'), ['p', 'x', 'q', 'y'])
})

test('icons that are not shown stay in their folder and keep it one; a folder of none shown is not shown', () => {
  const listed = (e: string) => e !== 'h' && e !== 'k'
  const d = doc([], [folder('f', [icon('a'), icon('b'), icon('h')]), folder('g', [icon('h2', { entry: 'h' }), icon('k')])])
  const out = act(d, { type: 'move', id: 'a', to: { dock: true } }, listed)!
  assert.deepEqual(inside(out.doc, 'f'), ['b', 'h'])
  const seen = visibleOf(listed).document(out.doc)
  assert.deepEqual(seen.workspaces[0].home, [folder('f', [icon('b')])])
  assert.equal(act(d, { type: 'ungroup', id: 'g' }, listed), undefined)
  assert.equal(act(d, { type: 'move', id: 'h', to: { dock: true } }, listed), undefined)
})

test('in a folder icons take another order; a folder moves whole, is renamed and ungrouped', () => {
  const at = { desktop: cell(2, 2) }
  const d = doc([icon('x')], [folder('f', [icon('a'), icon('b'), icon('c')], { cells: at })], [])
  assert.deepEqual(inside(act(d, { type: 'move', id: 'c', to: { folder: 'f' }, at: { before: 'a' } })!.doc, 'f'), ['c', 'a', 'b'])
  assert.equal(act(d, { type: 'move', id: 'c', to: { folder: 'f' } }), undefined)
  const docked = act(d, { type: 'move', id: 'f', to: { dock: true }, at: { before: 'x' } })!
  assert.deepEqual(docked.doc.dock, [folder('f', [icon('a'), icon('b'), icon('c')]), icon('x')])
  assert.deepEqual(dockOf(act(docked.doc, { type: 'ungroup', id: 'f' })!.doc), ['a', 'b', 'c', 'x'])
  assert.deepEqual(act(d, { type: 'ungroup', id: 'f' })!.doc.workspaces[0].home, [icon('a', { cells: at }), icon('b'), icon('c')])
  assert.deepEqual(homeOf(act(d, { type: 'move', id: 'f', to: { workspace: 'w2' } })!.doc, 1), ['f'])
  const named = act(d, { type: 'rename', id: 'f', name: ' Work ' })!
  assert.equal((named.doc.workspaces[0].home[0] as Folder).name, 'Work')
  assert.equal(act(named.doc, { type: 'rename', id: 'f', name: 'Work' }), undefined)
  assert.equal(act(d, { type: 'rename', id: 'f', name: '  ' }), undefined)
  assert.deepEqual(standsIn(docked.doc, 'a'), { dock: true })
})

test('a folder saved broken is mended: an icon of an id taken, or broken, goes, and one alone is an icon', () => {
  const saved = doc([icon('x')], [folder('f', [icon('a'), icon('x')], { cells: { desktop: cell(1, 1) } }), folder('g', [icon('b'), icon('c'), icon('a')])])
  const { doc: d } = parseDocument(saved)
  assert.deepEqual(d!.workspaces[0].home, [icon('a', { cells: { desktop: cell(1, 1) } }), folder('g', [icon('b'), icon('c')])])
  const broken = parseDocument(doc([], [icon('z'), folder('g', [icon('b'), icon('c'), { kind: 'icon', id: 'bad' }])])).doc!
  assert.deepEqual(homeOf(broken)![0], 'z')
  assert.deepEqual(inside(broken, 'g'), ['b', 'c'])
})

test('a thing saved of no kind there is goes alone, and says so once', () => {
  const { doc: d, dropped } = parseDocument(doc([], [icon('a'), { ...icon('b'), kind: 'gadget' } as never]))
  assert.deepEqual(homeOf(d), ['a'])
  assert.equal(dropped.length, 1)
  assert.match(dropped[0].says, /^document\.workspaces\[0\]\.home\[1\]\.kind/)
})

test('a card whose page went to another address is found there, and its id stays', () => {
  const d = act(doc([], [card('c')]), { type: 'card', id: 'c', address: 'https://other.example/' })!.doc
  assert.equal(act(d, { type: 'add', to: { workspace: 'w1' }, thing: { kind: 'card', id: 'new', item: { address: 'https://other.example/' } } })!.id, 'c')
})

test('a shortcut is kept by its ids alone: of an entry, and with no item', () => {
  const keep = (more: object) => parseDocument({ ...doc([], []), dock: [{ kind: 'icon', id: 's', ...more }] }).doc!.dock!.length
  assert.equal(keep({ entry: 'notes', shortcut: 'new' }), 1)
  assert.equal(keep({ shortcut: 'new' }), 0)
  assert.equal(keep({ shortcut: 'new', item: { address: 'a' } }), 0)
  assert.equal(keep({ entry: 'notes', shortcut: 'new', item: { address: 'a' } }), 0)
})

test('the app and each of its shortcuts are different icons; the same shortcut added again is the one there', () => {
  const d = doc([], [{ kind: 'icon', id: 'a', entry: 'notes' }])
  const add = (from: Document, id: string, shortcut: string) => act(from, { type: 'add', to: { workspace: 'w1' }, thing: { kind: 'icon', id, entry: 'notes', shortcut } })!
  const one = add(d, 's1', 'new').doc
  assert.equal(one.workspaces[0].home.length, 2)
  assert.equal(add(one, 's2', 'new').id, 's1')
  assert.equal(add(one, 's2', 'find').doc.workspaces[0].home.length, 3)
})
