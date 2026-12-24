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
