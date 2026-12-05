import { test } from 'node:test'
import assert from 'node:assert/strict'
import { empty, type Document, type Item } from './document.ts'
import { reduce } from './workspace.ts'
import { addWorkspace as added, moveToWorkspace, closeWorkspace, pin, reorder, unpin } from './workspaces.ts'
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
const withOpen = (d: Document, n: number, item: Item, mode: 'window' | 'card' = 'window'): Document => ({
  ...d,
  workspaces: d.workspaces.map((ws, i) => (i === n ? reduce(ws, { type: 'open', id: `${mode}:${++opened}`, item, mode, viewport }) : ws)),
})
const named = (...names: string[]): Document => ({
  skin: {},
  workspaces: names.map((name) => ({ id: name, name, open: [], icons: [] })),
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
  let d = withOpen(withOpen(named('a', 'b', 'c'), 1, books), 1, goals, 'card')
  d = { ...d, workspaces: d.workspaces.map((w, i) => (i === 1 ? { ...w, icons: [{ id: 'icon:b', item: books }] } : w)) }
  const moved = d.workspaces[1]
  const closedMiddle = closeWorkspace(d, 1)
  assert.deepEqual(closedMiddle.workspaces.map((w) => w.name), ['a', 'c'])
  assert.deepEqual(closedMiddle.workspaces[0].open.map((o) => o.id), moved.open.map((o) => o.id))
  assert.deepEqual(closedMiddle.workspaces[0].icons.map((i) => i.id), ['icon:b'])
  const first = { ...d, workspaces: [d.workspaces[1], d.workspaces[0], d.workspaces[2]] }
  assert.deepEqual(closeWorkspace(first, 0).workspaces[0].open.map((o) => o.id), moved.open.map((o) => o.id))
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
  const id = d.workspaces[0].open[0].id
  d = moveTo(d, 0, 1, { id })
  assert.equal(d.workspaces[0].open.length, 0)
  assert.equal(d.workspaces[1].open.length, 2)
  assert.equal(d.workspaces[1].open.at(-1)!.item.address, books.address)
  assert.equal(d.workspaces[1].open.at(-1)!.id, id) // its own id, unique in the document
})

test('a moved card keeps its id and replaces nothing there: one of the same address stays, with its own contents', () => {
  let d = withOpen(withOpen(withOpen(named('a', 'b'), 0, books, 'card'), 1, books, 'card'), 1, goals, 'card')
  const there = d.workspaces[1].open
  d = moveTo(d, 0, 1, { id: d.workspaces[0].open[0].id })
  assert.deepEqual(d.workspaces[1].open.slice(0, 2), there)
  assert.deepEqual(d.workspaces[1].open.map((o) => o.item.address), [books.address, goals.address, books.address])
})

test('a moved icon, by its id, keeps it and replaces nothing there; past the last makes a workspace', () => {
  const placed = { id: 'a', item: books, cells: { desktop: { x: 1, y: 1, w: 1, h: 1 } } }
  const same = { id: 'b', item: books }
  let d: Document = {
    skin: {},
    workspaces: [
      { id: 'w1', open: [], icons: [placed] },
      { id: 'w2', open: [], icons: [same, { id: 'g', item: goals }] },
    ],
  }
  d = moveTo(d, 0, 1, { icon: 'a' })
  assert.equal(d.workspaces[0].icons.length, 0)
  assert.deepEqual(d.workspaces[1].icons, [same, { id: 'g', item: goals }, placed])
  const past = moveTo({ skin: {}, workspaces: [{ id: 'w3', open: [], icons: [placed] }] }, 0, 1, { icon: 'a' })
  assert.equal(past.workspaces.length, 2)
  assert.equal(past.workspaces[1].icons[0], placed)
})

test('an item whose id the destination has already is not moved: no id names two', () => {
  const win = (id: string) => ({ id, item: books, mode: 'window' as const, minimised: false })
  const d: Document = { skin: {}, workspaces: [{ id: 'a', icons: [], open: [win('x')] }, { id: 'b', icons: [], open: [win('x')] }] }
  assert.equal(moveTo(d, 0, 1, { id: 'x' }), d)
})

test('a moved card that would cover one already there loses its place and keeps its size', () => {
  const at = (n: number, x: number): Document['workspaces'][number] => ({
    id: 'w4',
    icons: [],
    open: [
      {
        id: `card:${n}`,
        item: { address: `https://${n}.example` },
        mode: 'card',
        minimised: false,
        cells: { desktop: { x, y: 0, w: 4, h: 3 } },
      },
    ],
  })
  const d = moveTo({ skin: {}, workspaces: [at(1, 0), at(2, 2)] }, 0, 1, { id: 'card:1' })
  assert.deepEqual(d.workspaces[1].open.at(-1)!.cells, { desktop: { w: 4, h: 3 } })
  const clear = moveTo({ skin: {}, workspaces: [at(1, 0), at(2, 10)] }, 0, 1, { id: 'card:1' })
  assert.deepEqual(clear.workspaces[1].open.at(-1)!.cells, { desktop: { x: 0, y: 0, w: 4, h: 3 } })
})

test('a moved window keeps its id, leaves the tiling order it was in, and is last in the one there', () => {
  const win = (id: string) => ({
    id,
    item: { address: `https://${id}.example` },
    mode: 'window' as const,
    minimised: false,
  })
  const from = { id: 'w5', icons: [], open: [win('a'), win('b')], order: ['b', 'a'] }
  const d = moveTo({ skin: {}, workspaces: [from, { id: 'w6', icons: [], open: [win('c'), win('d')], order: ['d', 'c'] }] }, 0, 1, { id: 'a' })
  assert.deepEqual(d.workspaces[0].order, ['b'])
  assert.deepEqual(d.workspaces[1].order, ['d', 'c', 'a'])
  assert.deepEqual(d.workspaces[1].open.at(-1)!.id, 'a')
})

test('a moved card also gives up a cell occupied by a destination icon', () => {
  const card: Document['workspaces'][number]['open'][number] = {
    id: 'card:1',
    item: books,
    mode: 'card',
    minimised: false,
    cells: { desktop: { x: 0, y: 0, w: 2, h: 2 }, phone: { x: 0, y: 3, w: 4, h: 2 } },
  }
  const icon = { id: 'i', item: books, cells: { desktop: { x: 1, y: 1, w: 1, h: 1 } } }
  const d = moveTo(
    {
      skin: {},
      workspaces: [
        { id: 'w8', icons: [], open: [card] },
        { id: 'w9', icons: [icon], open: [] },
      ],
    },
    0,
    1,
    { id: card.id },
  )
  assert.deepEqual(d.workspaces[1].open[0].cells, { desktop: { w: 2, h: 2 }, phone: card.cells!.phone })
  assert.equal(d.workspaces[1].icons[0], icon)
})

test('moving clears the source slot and preserves existing destination windows', () => {
  let d = withOpen(withOpen(named('a', 'b'), 0, books), 1, goals)
  d = {
    ...d,
    workspaces: d.workspaces.map((ws) => ({
      ...ws,
      arrangement: [{ w: 2, rows: [{ id: `${ws.id}:1`, window: ws.open[0].id }, { id: `${ws.id}:2` }] }],
    })),
  }
  const moved = moveTo(d, 0, 1, { id: d.workspaces[0].open[0].id })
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

test("one dock for the desktop: a pin moved among the others by its id, a hidden one kept where it is saved; a move that leaves the dock as it shows changes nothing", () => {
  const d: Document = { ...empty, pinned: ['site', 'books', 'goals'] }
  const listed = (entry: string) => entry !== 'site'
  assert.deepEqual(pin(d, 'goals', 'books', listed).pinned, ['site', 'goals', 'books'])
  // Books before Goals as the dock shows them, hidden Site between them saved: no change.
  const between: Document = { ...empty, pinned: ['books', 'site', 'goals'] }
  assert.equal(pin(between, 'books', 'goals', listed), between)
  // An entry not listed is not pinned; one pinned last goes after every pin, hidden ones too.
  assert.equal(pin(d, 'site', undefined, listed), d)
  assert.deepEqual(pin({ ...empty, pinned: ['books', 'site'] }, 'news', undefined, () => true).pinned, ['books', 'site', 'news'])
  assert.deepEqual(unpin(d, 'books', listed).pinned, ['site', 'goals'])
  assert.equal(unpin(d, 'site', listed), d)
  assert.equal(unpin(d, 'nothing', listed), d)
})


test('closing a workspace moves its closed and previous windows too, so what could be restored still can be', () => {
  let d = withOpen(named('a', 'b'), 1, books)
  const id = d.workspaces[1].open[0].id
  d = { ...d, workspaces: d.workspaces.map((ws, i) => (i === 1 ? reduce(ws, { type: 'close', id }) : ws)) }
  assert.equal(d.workspaces[1].closed?.length, 1)
  const after = closeWorkspace(d, 1)
  assert.deepEqual(after.workspaces[0].closed?.map((o) => o.id), [id])
  assert.deepEqual(after.workspaces[0].previous?.map((o) => o.id), [id])
})

test("a window moved to another workspace leaves its place empty, and the arrangement written there is without the windows not shown, as every layout change is", () => {
  const win = (id: string, entry: string) => ({ id, entry, item: { address: `https://${entry}.example/` }, mode: 'window' as const, minimised: false })
  const d: Document = {
    skin: {},
    workspaces: [
      { id: 'a', icons: [], open: [win('l', 'notes'), win('h', 'terminal')], arrangement: [{ rows: [{ id: 'pl', window: 'l' }] }, { rows: [{ id: 'ph', window: 'h' }] }] },
      { id: 'b', icons: [], open: [] },
    ],
  }
  // As shown, with Terminal not listed: the hidden window's place empty.
  const shown = [{ rows: [{ id: 'pl', window: 'l' }] }, { rows: [{ id: 'ph' }] }]
  const moved = moveToWorkspace(d, 0, 1, { id: 'l' }, 'x', shown)
  assert.deepEqual(moved.workspaces[0].arrangement, [{ rows: [{ id: 'pl' }] }, { rows: [{ id: 'ph' }] }])
  // An icon moved changes no layout: the hidden window keeps its place.
  const withIcon = { ...d, workspaces: [{ ...d.workspaces[0], icons: [{ id: 'i', item: { address: 'x' } }] }, d.workspaces[1]] }
  assert.deepEqual(moveToWorkspace(withIcon, 0, 1, { icon: 'i' }, 'x', shown).workspaces[0].arrangement, d.workspaces[0].arrangement)
})

test("closing a workspace puts its closed windows behind the receiving one's own, so the cap drops the removed one's oldest", () => {
  const closeIn = (d: Document, n: number, id: string): Document =>
    ({ ...d, workspaces: d.workspaces.map((ws, i) => (i === n ? reduce(ws, { type: 'close', id }) : ws)) })
  let d = named('a', 'b')
  for (let i = 0; i < 20; i++) {
    d = withOpen(d, 1, { address: `https://b${i}.example/` })
    d = closeIn(d, 1, d.workspaces[1].open.at(-1)!.id)
  }
  d = withOpen(d, 0, books)
  const own = d.workspaces[0].open[0].id
  d = closeIn(d, 0, own)
  const kept = closeWorkspace(d, 1).workspaces[0].closed!.map((o) => o.id)
  assert.equal(kept.length, 20)
  assert.equal(kept.at(-1), own)
  assert.ok(!kept.includes(d.workspaces[1].closed![0].id), "the removed workspace's oldest closed window is the one dropped")
})
