import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDesktopStore } from '../store.ts'

const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
const files = { id: 'files', name: 'Files', address: 'files:/', scope: 'files:/' }
const start = (more: object = {}) => ({ skin: {}, dock: [], workspaces: [{ id: 'w1', windows: [], home: [] }], ...more })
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
  const s = make(start({ dock: [{ kind: 'icon', id: 'n', entry: 'notes' }], workspaces: [{ id: 'w1', windows: [], home: [{ kind: 'icon', id: 'm', entry: 'notes' }] }] }))
  s.getState().setListed([files])
  assert.deepEqual([s.getState().visible.dock, s.getState().visible.workspaces[0].home], [[], []])
  assert.equal(s.getState().home({ type: 'remove', id: 'n' }), undefined)
  assert.equal(s.getState().doc.dock!.length, 1)
  s.getState().setListed([notes, files])
  assert.equal(s.getState().visible, s.getState().doc)
})

test('an id is one thing’s in the whole document: a repeated one is dropped on load, and adds nothing', () => {
  const s = make(start({ dock: [{ kind: 'icon', id: 'n', entry: 'notes' }], workspaces: [{ id: 'w1', windows: [], home: [{ kind: 'icon', id: 'n', entry: 'files' }] }] }))
  assert.equal(s.getState().doc.workspaces[0].home.length, 0)
  assert.equal(s.getState().home({ type: 'add', to: { workspace: 'w1' }, thing: { kind: 'icon', id: 'n', entry: 'files' } }), undefined)
})

test('a file, a link or a card saved with no entry is the one added again, on Home, in a folder and in the dock', () => {
  const item = { address: 'files:/a.txt' }
  const icon = { kind: 'icon', id: 'a', item }
  const other = { kind: 'icon', id: 'n', entry: 'notes' }
  const folder = { kind: 'folder', id: 'f', name: 'Work', icons: [icon, other] }
  const thing = { kind: 'icon' as const, item }
  for (const home of [[icon], [folder]]) {
    const s = make(start({ workspaces: [{ id: 'w1', windows: [], home }] })),
      was = s.getState().doc
    assert.equal(s.getState().home({ type: 'add', to: { workspace: 'w1' }, thing })?.id, 'a')
    assert.equal(s.getState().doc, was)
  }
  const grouped = make(start({ workspaces: [{ id: 'w1', windows: [], home: [folder] }] })),
    was = grouped.getState().doc
  assert.equal(grouped.getState().home({ type: 'group', icon: thing, onto: 'f' })?.id, 'f')
  assert.equal(grouped.getState().doc, was)
  const docked = make(start({ dock: [icon] }))
  assert.equal(docked.getState().home({ type: 'add', to: { dock: true }, thing })?.id, 'a')
  const card = make(start({ workspaces: [{ id: 'w1', windows: [], home: [{ kind: 'card', id: 'c', item }] }] }))
  assert.equal(card.getState().home({ type: 'add', to: { workspace: 'w1' }, thing: { kind: 'card', item, state: { n: 1 } } })?.id, 'c')
  assert.deepEqual(card.getState().doc.workspaces[0].home, [{ kind: 'card', id: 'c', item, state: { n: 1 } }])
  // Another file is another thing.
  assert.notEqual(docked.getState().home({ type: 'add', to: { dock: true }, thing: { kind: 'icon', item: { address: 'files:/b.txt' } } })?.id, 'a')
})

test("a link to an app's own address under its own name is not the app; one with none is, however it was saved", () => {
  const app = { kind: 'icon', id: 'n', entry: 'notes' },
    item = { address: 'https://notes.example/' }
  const s = make(start({ dock: [app] }))
  assert.notEqual(s.getState().home({ type: 'add', to: { dock: true }, thing: { kind: 'icon', item: { ...item, name: 'Mine' } } })?.id, 'n')
  assert.deepEqual(s.getState().doc.dock!.map((t) => t.kind === 'icon' && t.item?.name), [undefined, 'Mine'])
  const written = make(start({ dock: [{ kind: 'icon', id: 'n', item }] }))
  assert.equal(written.getState().home({ type: 'add', to: { dock: true }, thing: { kind: 'icon', entry: 'notes' } })?.id, 'n')
  assert.equal(written.getState().doc.dock!.length, 1)
})

test("an app added under its own name or picture is kept by its entry alone, in the dock and in a group", () => {
  const pictured = { ...notes, tile: 'notes.png' }
  const s = createDesktopStore({ document: start({ dock: [{ kind: 'icon', id: 'f', entry: 'files' }] }), entries: [pictured, files] })
  const item = { address: notes.address, name: 'Notes', icon: 'notes.png' }
  const added = s.getState().home({ type: 'add', to: { workspace: 'w1' }, thing: { kind: 'icon', item } })!
  assert.deepEqual(s.getState().doc.workspaces[0].home, [{ kind: 'icon', id: added.id, entry: 'notes' }])
  s.getState().home({ type: 'group', icon: { kind: 'icon', id: 'g', item }, onto: 'f' })
  const [folder] = s.getState().doc.dock!
  assert.deepEqual(folder.kind === 'folder' && folder.icons[1], { kind: 'icon', id: 'g', entry: 'notes' })
  // Under another it keeps it.
  const own = s.getState().home({ type: 'add', to: { workspace: 'w1' }, thing: { kind: 'icon', item: { ...item, icon: 'mine.png' } } })!
  assert.notEqual(own.id, added.id)
})
