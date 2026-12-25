import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDesktopStore, keyAt } from '../store.ts'
import type { Document } from '../core/document.ts'

const cell = (x: number) => ({ desktop: { x, y: 0, w: 1, h: 1 } })
const entries = ['notes', 'chat', 'books'].map((id) => ({ id, name: id, address: `desktop:${id}`, renderer: () => null }))
const doc = (): Document => ({
  skin: {},
  dock: [{ kind: 'icon', id: 'd', entry: 'books' }],
  workspaces: [
    { id: 'a', windows: [], home: ['notes', 'chat'].map((entry, x) => ({ kind: 'icon' as const, id: entry, entry, cells: cell(x) })) },
    { id: 'b', windows: [], home: [] },
  ],
})
const make = () => createDesktopStore({ document: doc(), entries })
const things = (s: ReturnType<typeof make>) => {
  const { dock, workspaces } = s.getState().doc
  return { dock, homes: workspaces.map((w) => w.home) }
}

test('a change to Home or the dock is undone, and done again', () => {
  const store = make(),
    was = things(store)
  assert.equal(store.getState().canUndo, false)
  assert.equal(store.getState().undo(), false)
  store.getState().home({ type: 'group', icon: 'notes', onto: 'chat' })
  const grouped = things(store)
  store.getState().home({ type: 'remove', id: 'd' })
  const both = things(store)
  assert.equal(store.getState().undo(), true)
  assert.deepEqual(things(store), grouped)
  assert.equal(store.getState().undo(), true)
  assert.deepEqual(things(store), was)
  assert.deepEqual([store.getState().canUndo, store.getState().canRedo], [false, true])
  store.getState().redo()
  store.getState().redo()
  assert.deepEqual(things(store), both)
  store.getState().undo()
  store.getState().home({ type: 'remove', id: 'notes' })
  assert.equal(store.getState().canRedo, false, 'a new change leaves nothing to do again')
})

test('changes made together are undone together; one that changes nothing is no step', () => {
  const store = make(),
    was = things(store)
  store.getState().together(() => {
    store.getState().home({ type: 'remove', id: 'notes' })
    store.getState().together(() => store.getState().home({ type: 'move', id: 'chat', to: { workspace: 'b' } }))
  })
  store.getState().together(() => {})
  store.getState().home({ type: 'remove', id: 'nothing' })
  store.getState().undo()
  assert.deepEqual(things(store), was)
  assert.equal(store.getState().canUndo, false)
  assert.throws(() => store.getState().together(() => {
    store.getState().home({ type: 'remove', id: 'notes' })
    throw new Error('stopped')
  }), /stopped/)
  store.getState().home({ type: 'remove', id: 'chat' })
  store.getState().undo()
  store.getState().undo()
  assert.deepEqual(things(store), was, 'one that threw is a step of what it did, and the next is its own')
})

test('undoing leaves windows, the skin and what a card has since kept as they are', () => {
  const store = make()
  const card = store.getState().home({ type: 'add', to: { workspace: 'a' }, at: { bp: 'desktop', cell: { x: 0, y: 2, w: 3, h: 3 } }, thing: { kind: 'card', entry: 'books', item: { address: 'desktop:books' } } })!.id
  store.getState().home({ type: 'place', id: card, bp: 'desktop', cell: { x: 4, y: 2, w: 3, h: 3 } })
  store.getState().home({ type: 'card', id: card, state: { page: 3 } })
  store.getState().dispatch('a', { type: 'open', item: { address: 'desktop:notes' }, viewport: { w: 1000, h: 800 } })
  store.getState().setSkin({ mode: 'dark' })
  store.getState().undo()
  const { doc } = store.getState(),
    now = doc.workspaces[0].home.find((t) => t.id === card)!
  assert.deepEqual([now.cells?.desktop?.x, now.kind === 'card' && now.state], [0, { page: 3 }])
  assert.equal(doc.workspaces[0].windows.length, 1)
  assert.deepEqual(doc.skin, { mode: 'dark' })
})

test('what the desktop places by itself is no step', () => {
  const store = make()
  store.getState().home({ type: 'place', id: 'notes', bp: 'desktop', cell: { x: 5, y: 0, w: 1, h: 1 } }, { undo: false })
  assert.equal(store.getState().canUndo, false)
})

test('a workspace made by the change stays, empty; the workspace a step changes is shown', () => {
  const store = make(),
    made = keyAt(store.getState(), 2)
  store.getState().home({ type: 'move', id: 'notes', to: { workspace: made } })
  store.getState().show(2)
  store.getState().home({ type: 'remove', id: 'chat' })
  store.getState().undo()
  assert.equal(store.getState().shown, 0)
  store.getState().undo()
  assert.deepEqual(store.getState().doc.workspaces.map((w) => [w.id, w.home.length]), [['a', 2], ['b', 0], [made, 0]])
})

test('nothing is undone over a change from elsewhere to Home, or a workspace closed', () => {
  const store = make()
  store.getState().home({ type: 'remove', id: 'notes' })
  // The same Home from another tab, its skin changed: still this tab's to undo.
  store.getState().replace({ ...store.getState().doc, skin: { mode: 'dark' } })
  assert.equal(store.getState().canUndo, true)
  const { doc } = store.getState()
  store.getState().replace({ ...doc, dock: [] })
  assert.deepEqual([store.getState().canUndo, store.getState().undo()], [false, false])
  store.getState().home({ type: 'remove', id: 'chat' })
  store.getState().setDocument((d) => ({ ...d, workspaces: d.workspaces.slice(0, 1) }))
  assert.equal(store.getState().canUndo, false)
})

test('a name typed letter by letter is one step, and the next name another', () => {
  const store = make()
  const folder = store.getState().home({ type: 'group', icon: 'notes', onto: 'chat', name: 'A' })!.id
  const name = () => store.getState().doc.workspaces[0].home.map((t) => t.kind === 'folder' && t.name)[0]
  for (const n of ['W', 'Wo', 'Work']) store.getState().home({ type: 'rename', id: folder, name: n }, { undo: 'one' })
  for (const n of ['P', 'Play']) store.getState().home({ type: 'rename', id: folder, name: n }, { undo: 'two' })
  store.getState().undo()
  assert.equal(name(), 'Work')
  store.getState().undo()
  assert.equal(name(), 'A')
})

test('what a card is given to show is no step, here or from elsewhere', () => {
  const store = make()
  const thing = { kind: 'card' as const, entry: 'books', item: { address: 'desktop:books' } }
  const { id } = store.getState().home({ type: 'add', to: { workspace: 'a' }, thing })!
  store.getState().home({ type: 'card', id, state: { page: 1 } })
  assert.equal(store.getState().canUndo, true)
  store.getState().undo()
  assert.equal(store.getState().doc.workspaces[0].home.length, 2)
  assert.equal(store.getState().canUndo, false)
})
