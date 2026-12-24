import { test } from 'node:test'
import assert from 'node:assert/strict'
import { empty, type Document, type Item } from './document.ts'
import { reduce } from './workspace.ts'
import { addWorkspace as added, moveToWorkspace, closeWorkspace, reorder } from './workspaces.ts'
import { MAX_WORKSPACES } from './document.ts'

// The row's functions with the ids the store would give what they make.
let made = 0
const addWorkspace = (d: Document) => added(d, `made:${++made}`)
const moveTo = (d: Document, from: number, to: number, what: Parameters<typeof moveToWorkspace>[3]) => moveToWorkspace(d, from, to, what, `made:${++made}`)

const books: Item = { address: 'http://127.0.0.1:8311/books' }
const goals: Item = { address: 'http://127.0.0.1:8311/goals' }
const viewport = { w: 1512, h: 945 }
// An item opened in workspace `n`, with an id unique in the document, as the store gives one.
let opened = 0
const withOpen = (d: Document, n: number, item: Item): Document => ({
  ...d,
  workspaces: d.workspaces.map((ws, i) => (i === n ? reduce(ws, { type: 'open', id: `window:${++opened}`, item, viewport }) : ws)),
})
const named = (...names: string[]): Document => ({
  skin: {},
  workspaces: names.map((name) => ({ id: name, name, windows: [], home: [] })),
})

test('add stops at the cap', () => {
  let d = empty
  for (let i = 0; i < MAX_WORKSPACES + 2; i++) d = addWorkspace(d)
  assert.equal(d.workspaces.length, MAX_WORKSPACES)
})

test('close moves the later workspaces down; the only one is not closed', () => {
  const d = closeWorkspace(named('a', 'b', 'c'), 1)
  assert.deepEqual(
    d.workspaces.map((w) => w.name),
    ['a', 'c'],
  )
  const one = named('a')
  assert.equal(closeWorkspace(one, 0), one)
})

test("a workspace closed moves its windows, cards and icons to the one before it, or after it for the first, as a Space's do", () => {
  let d = withOpen(withOpen(named('a', 'b', 'c'), 1, books), 1, goals)
  d = { ...d, workspaces: d.workspaces.map((w, i) => (i === 1 ? { ...w, home: [{ kind: 'icon' as const, id: 'icon:b', item: books }, { kind: 'card' as const, id: 'card:b', item: books }] } : w)) }
  const moved = d.workspaces[1]
  const closedMiddle = closeWorkspace(d, 1)
  assert.deepEqual(closedMiddle.workspaces.map((w) => w.name), ['a', 'c'])
  assert.deepEqual(closedMiddle.workspaces[0].windows.map((o) => o.id), moved.windows.map((o) => o.id))
  assert.deepEqual(closedMiddle.workspaces[0].home.map((i) => i.id), ['icon:b', 'card:b'])
  const first = { ...d, workspaces: [d.workspaces[1], d.workspaces[0], d.workspaces[2]] }
  assert.deepEqual(closeWorkspace(first, 0).workspaces[0].windows.map((o) => o.id), moved.windows.map((o) => o.id))
})

test('reorder moves a workspace to another index; one past the end changes nothing', () => {
  assert.deepEqual(
    reorder(named('a', 'b', 'c'), 2, 0).workspaces.map((w) => w.name),
    ['c', 'a', 'b'],
  )
  const d = named('a', 'b')
  assert.equal(reorder(d, 0, 5), d)
})

test('a moved window preserves another window of the same app and goes in front', () => {
  let d = withOpen(withOpen(named('a', 'b'), 0, books), 1, goals)
  const id = d.workspaces[0].windows[0].id
  d = moveTo(d, 0, 1, { id })
  assert.equal(d.workspaces[0].windows.length, 0)
  assert.equal(d.workspaces[1].windows.length, 2)
  assert.equal(d.workspaces[1].windows.at(-1)!.item.address, books.address)
  assert.equal(d.workspaces[1].windows.at(-1)!.id, id) // its own id, unique in the document
})

test('an item whose id the destination has already is not moved: no id names two', () => {
  const win = (id: string) => ({ id, item: books, minimised: false })
  const d: Document = { skin: {}, workspaces: [{ id: 'a', home: [], windows: [win('x')] }, { id: 'b', home: [], windows: [win('x')] }] }
  assert.equal(moveTo(d, 0, 1, { id: 'x' }), d)
})

test('a moved window keeps its id, leaves the tiling order it was in, and is last in the one there', () => {
  const win = (id: string) => ({
    id,
    item: { address: `https://${id}.example` },
    minimised: false,
  })
  const from = { id: 'w5', home: [], windows: [win('a'), win('b')], order: ['b', 'a'] }
  const d = moveTo({ skin: {}, workspaces: [from, { id: 'w6', home: [], windows: [win('c'), win('d')], order: ['d', 'c'] }] }, 0, 1, { id: 'a' })
  assert.deepEqual(d.workspaces[0].order, ['b'])
  assert.deepEqual(d.workspaces[1].order, ['d', 'c', 'a'])
  assert.deepEqual(d.workspaces[1].windows.at(-1)!.id, 'a')
})

test('moving clears the source slot and preserves existing destination windows', () => {
  let d = withOpen(withOpen(named('a', 'b'), 0, books), 1, goals)
  d = {
    ...d,
    workspaces: d.workspaces.map((ws) => ({
      ...ws,
      arrangement: [{ w: 2, rows: [{ id: `${ws.id}:1`, window: ws.windows[0].id }, { id: `${ws.id}:2` }] }],
    })),
  }
  const moved = moveTo(d, 0, 1, { id: d.workspaces[0].windows[0].id })
  assert.deepEqual(
    moved.workspaces.map((ws) => ws.arrangement),
    [[{ w: 2, rows: [{ id: 'a:1' }, { id: 'a:2' }] }], d.workspaces[1].arrangement],
  )
  assert.ok(
    d.workspaces.every((ws) => ws.arrangement![0].rows[0].window),
    'the input stays unchanged',
  )
  const reopened = withOpen(moved, 0, books)
  assert.deepEqual(
    reopened.workspaces[0].arrangement,
    moved.workspaces[0].arrangement,
    'a window opened afterwards does not take the place the moved one left',
  )
})

test('closing a workspace moves its closed and previous windows too, so what could be restored still can be', () => {
  let d = withOpen(named('a', 'b'), 1, books)
  const id = d.workspaces[1].windows[0].id
  d = { ...d, workspaces: d.workspaces.map((ws, i) => (i === 1 ? reduce(ws, { type: 'close', id }) : ws)) }
  assert.equal(d.workspaces[1].closed?.length, 1)
  const after = closeWorkspace(d, 1)
  assert.deepEqual(after.workspaces[0].closed?.map((o) => o.id), [id])
  assert.deepEqual(after.workspaces[0].previous?.map((o) => o.id), [id])
})

test("a window moved to another workspace leaves its place empty, and the arrangement written there is without the windows not shown, as every layout change is", () => {
  const win = (id: string, entry: string) => ({ id, entry, item: { address: `https://${entry}.example/` }, minimised: false })
  const d: Document = {
    skin: {},
    workspaces: [
      { id: 'a', home: [], windows: [win('l', 'notes'), win('h', 'terminal')], arrangement: [{ rows: [{ id: 'pl', window: 'l' }] }, { rows: [{ id: 'ph', window: 'h' }] }] },
      { id: 'b', home: [], windows: [] },
    ],
  }
  // As shown, with Terminal not listed: the hidden window's place empty.
  const shown = [{ rows: [{ id: 'pl', window: 'l' }] }, { rows: [{ id: 'ph' }] }]
  const moved = moveToWorkspace(d, 0, 1, { id: 'l' }, 'x', shown)
  assert.deepEqual(moved.workspaces[0].arrangement, [{ rows: [{ id: 'pl' }] }, { rows: [{ id: 'ph' }] }])
})

test("closing a workspace puts its closed windows behind the receiving one's own, so the cap drops the removed one's oldest", () => {
  const closeIn = (d: Document, n: number, id: string): Document =>
    ({ ...d, workspaces: d.workspaces.map((ws, i) => (i === n ? reduce(ws, { type: 'close', id }) : ws)) })
  let d = named('a', 'b')
  for (let i = 0; i < 20; i++) {
    d = withOpen(d, 1, { address: `https://b${i}.example/` })
    d = closeIn(d, 1, d.workspaces[1].windows.at(-1)!.id)
  }
  d = withOpen(d, 0, books)
  const own = d.workspaces[0].windows[0].id
  d = closeIn(d, 0, own)
  const kept = closeWorkspace(d, 1).workspaces[0].closed!.map((o) => o.id)
  assert.equal(kept.length, 20)
  assert.equal(kept.at(-1), own)
  assert.ok(!kept.includes(d.workspaces[1].closed![0].id), "the removed workspace's oldest closed window is the one dropped")
})
