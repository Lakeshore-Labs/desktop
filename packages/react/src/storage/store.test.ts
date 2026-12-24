import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { empty, type Action, type Document, type Icon, type Workspace } from '../core/index.ts'
import { createDesktopStore, keyAt, windowAt } from '../store.ts'
import { connect } from './index.ts'
import { memoryStorage } from '../test/memory-storage.ts'

const item = { address: 'notes' }
const initial: Document = { skin: {}, dock: [{ kind: 'icon', id: 'dock:notes', entry: 'notes' }], workspaces: [{ id: 'w1', home: [{ kind: 'icon', id: 'i', item }], windows: [] }] }

test('replace keeps the key of an equal workspace and needs no storage', () => {
  const two: Document = { skin: {}, workspaces: [initial.workspaces[0], { id: 'w2', home: [], windows: [] }] }
  const store = createDesktopStore({ document: two })
  assert.deepEqual(store.getState().doc, two)
  const [kept] = store.getState().doc.workspaces.map((w) => w.id)
  store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 1) }, thing: { kind: 'icon', item } })
  const next: Document = { skin: { wallpaper: 'ink' }, workspaces: [structuredClone(initial.workspaces[0])] }
  store.getState().replace(next)
  assert.deepEqual(store.getState().doc, next)
  assert.deepEqual(store.getState().doc.workspaces.map((w) => w.id), [kept])
})

test('host defaults are used only without a saved document, including a deliberately empty one', () => {
  assert.deepEqual(createDesktopStore({ fallback: initial }).getState().doc, initial)
  assert.deepEqual(createDesktopStore({ document: empty, fallback: initial }).getState().doc, empty)
  assert.deepEqual(createDesktopStore({ document: 'not a document', fallback: initial }).getState().doc, initial)
})

test('stopping saves the last change without waiting for the debounce, once', () => {
  const storage = memoryStorage(),
    store = createDesktopStore({ document: storage.load() }),
    stop = connect(store, storage)
  store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item } })
  stop()
  assert.deepEqual(storage.saved.at(-1)?.workspaces[0].home.map((i) => i.kind !== 'folder' && i.item), [item])
  stop()
  store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item: { address: 'other' } } })
  assert.equal(storage.saved.length, 1)
})

test('a change is saved a moment after the last of several, once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const storage = memoryStorage(),
    store = createDesktopStore({ document: storage.load() }),
    stop = connect(store, storage)
  store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item } })
  t.mock.timers.tick(200)
  store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item: { address: 'other' } } })
  t.mock.timers.tick(200)
  assert.equal(storage.saved.length, 0)
  t.mock.timers.tick(100)
  assert.equal(storage.saved.length, 1)
  assert.equal(storage.saved[0].workspaces[0].home.length, 2)
  stop()
  assert.equal(storage.saved.length, 1)
})

test('all window tab states and closed windows survive a save and reload', () => {
  const storage = memoryStorage(),
    store = createDesktopStore({ document: storage.load() }),
    stop = connect(store, storage),
    item = { address: 'browser' },
    viewport = { w: 1280, h: 800 }
  for (const active of ['a', 'b']) {
    store.getState().dispatch(keyAt(store.getState(), 0), { type: 'open', item, newWindow: true, viewport })
    const id = store.getState().doc.workspaces[0].windows.at(-1)!.id
    store.getState().dispatch(keyAt(store.getState(), 0), {
      type: 'state',
      id,
      state: { tabs: [{ id: active, url: `https://${active}.test/`, title: active }], active, closed: [] },
    })
  }
  const second = store.getState().doc.workspaces[0].windows[1].id
  store.getState().dispatch(keyAt(store.getState(), 0), { type: 'close', id: second })
  stop()
  const reloaded = createDesktopStore({ document: JSON.parse(JSON.stringify(storage.saved.at(-1))) })
  reloaded.getState().dispatch(keyAt(reloaded.getState(), 0), { type: 'restore', item })
  assert.deepEqual(
    reloaded.getState().doc.workspaces[0].windows.map((o) => o.state?.active),
    ['a', 'b'],
  )
})

test('automatically recovered windows survive reload and phone selects an exact saved window', () => {
  const storage = memoryStorage(),
    store = createDesktopStore({ document: storage.load() }),
    stop = connect(store, storage),
    s = store.getState(),
    viewport = { w: 1000, h: 800 }
  s.dispatch(keyAt(s, 0), { type: 'open', item, viewport })
  s.dispatch(keyAt(s, 0), { type: 'open', item, newWindow: true, viewport })
  const ids = store.getState().doc.workspaces[0].windows.map((o) => o.id)
  s.dispatch(keyAt(s, 0), { type: 'state', id: ids[0], state: { draft: 'saved' } })
  s.dispatch(keyAt(s, 0), { type: 'focus', id: ids[0] })
  s.dispatch(keyAt(s, 0), { type: 'quit', item })
  // The phone's dock opens the app as this does, and shows full screen the window it answers.
  const done = s.dispatch(keyAt(s, 0), { type: 'open', item, activate: true, viewport })!
  s.setFull({ workspace: done.workspace, windowId: done.id! })
  stop()
  const again = createDesktopStore({ document: structuredClone(storage.saved.at(-1)) })
  const windows = again.getState().doc.workspaces[0].windows
  assert.equal(windows.length, 2)
  assert.deepEqual(windows[1].state, { draft: 'saved' })
  assert.equal(store.getState().full?.windowId, windows[1].id)
  assert.equal(again.getState().doc.workspaces[0].previous?.length, 0)
})

test('a retained phone window follows its workspace key through reorder and removal', async () => {
  const { pageOf } = await import('../store.ts')
  const store = createDesktopStore({ fallback: {
    skin: {},
    workspaces: [
      { id: 'w3', home: [], windows: [] },
      { id: 'w4', home: [], windows: [] },
    ],
  } })
  const viewport = { w: 420, h: 800 },
    other = { address: 'other' }
  store.getState().dispatch(keyAt(store.getState(), 0), { type: 'open', item, viewport })
  store.getState().dispatch(keyAt(store.getState(), 1), { type: 'open', item: other, viewport })
  const key = store.getState().doc.workspaces[0].id,
    id = store.getState().doc.workspaces[0].windows[0].id
  store.getState().setDocument((d) => ({ ...d, workspaces: d.workspaces.toReversed() }))
  assert.equal(pageOf(store.getState(), key), 1)
  assert.deepEqual(windowAt(store.getState(), key, id)?.item, item)
  store.getState().dispatch(key, { type: 'state', id, state: { note: 'retained' } })
  assert.equal(store.getState().doc.workspaces[0].windows[0].state, undefined)
  assert.deepEqual(windowAt(store.getState(), key, id)?.state, { note: 'retained' })
  store.getState().setDocument((d) => ({ ...d, workspaces: [d.workspaces[0]] }))
  assert.equal(windowAt(store.getState(), key, id), undefined)
})

test('the active phone window retains its workspace through reorder and names nothing once removed', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const storage = memoryStorage(),
    store = createDesktopStore({ fallback: {
      skin: {},
      workspaces: [
        { id: 'w5', home: [], windows: [] },
        { id: 'w6', home: [], windows: [] },
      ],
    } }),
    stop = connect(store, storage)
  const s = store.getState(),
    viewport = { w: 420, h: 800 },
    other = { address: 'other' }
  s.dispatch(keyAt(s, 0), { type: 'open', item, viewport })
  s.dispatch(keyAt(s, 1), { type: 'open', item: other, viewport })
  const id = store.getState().doc.workspaces[0].windows[0].id
  const key = store.getState().doc.workspaces[0].id
  s.setFull({ workspace: key, windowId: id })
  assert.equal(store.getState().full?.workspace, key)
  s.setDocument((d) => ({ ...d, workspaces: d.workspaces.toReversed() }))
  assert.equal(store.getState().full?.workspace, key)
  // Saved, and the save stored, before the change from elsewhere comes.
  mock.timers.tick(1000)
  await Promise.resolve()
  storage.change!({ ...store.getState().doc, workspaces: [store.getState().doc.workspaces[0]] })
  const { full } = store.getState()
  assert.equal(windowAt(store.getState(), full!.workspace, full!.windowId), undefined)
  stop()
  mock.timers.reset()
})

const notes = { id: 'notes', name: 'Notes', address: 'notes' }
const terminal = { id: 'terminal', name: 'Terminal', address: 'terminal' }
const box = { x: 0, y: 0, w: 500, h: 400 }

test('entries given again, equal entry by entry, change nothing: no update, so a host making its list anew cannot loop', () => {
  const store = createDesktopStore()
  store.getState().setListed([notes])
  const was = store.getState()
  store.getState().setListed([{ ...notes }])
  assert.equal(store.getState(), was)
  store.getState().setListed([{ ...notes, name: 'Notes 2' }])
  assert.notEqual(store.getState(), was)
})

test("what is shown follows the entries given, and the saved document is not changed by it", () => {
  const hidden = { id: 'window:1', item: { address: 'terminal' }, entry: 'terminal', minimised: false, box }
  const store = createDesktopStore({ document: { skin: {}, dock: [{ kind: 'icon', id: 'dock:terminal', entry: 'terminal' }], workspaces: [{ id: 'w7', home: [{ kind: 'icon', id: 't', entry: 'terminal' }], windows: [hidden] }] } })
  const saved = store.getState().doc
  store.getState().setListed([notes])
  assert.deepEqual(store.getState().visible.workspaces[0], { id: 'w7', home: [], windows: [] })
  assert.equal(store.getState().doc, saved)
  store.getState().setListed([notes, terminal])
  assert.equal(store.getState().visible, saved)
})

test("an action on what is hidden is refused, however late; one on what is shown applies and leaves the hidden saved", () => {
  const hidden = { id: 'window:1', item: { address: 'terminal' }, entry: 'terminal', minimised: false, box }
  const store = createDesktopStore({ document: {
    skin: {},
    dock: [{ kind: 'icon', id: 'dock:terminal', entry: 'terminal' }, { kind: 'icon', id: 'dock:notes', entry: 'notes' }],
    workspaces: [{ id: 'w9', home: [{ kind: 'icon', id: 't', item: { address: 'x' }, entry: 'terminal' }], windows: [hidden] }, { id: 'w10', home: [], windows: [] }],
  } })
  store.getState().setListed([notes])
  store.getState().dispatch(keyAt(store.getState(), 0), { type: 'close', id: 'window:1' })
  store.getState().home({ type: 'remove', id: 't' })
  store.getState().moveToWorkspace(store.getState().doc.workspaces[0].id, store.getState().doc.workspaces[1].id, { id: 'window:1' })
  store.getState().dispatch(keyAt(store.getState(), 0), { type: 'open', item: { address: 'terminal' }, entry: 'terminal', viewport: { w: 800, h: 600 } })
  assert.deepEqual(store.getState().doc.workspaces[0].windows, [hidden])
  assert.deepEqual(store.getState().doc.workspaces[1].windows, [])
  // An icon added is its entry's, with its own id; one of the same address but another entry is another icon.
  store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item: { address: 'x' } } })
  const added = store.getState().doc.workspaces[0].home[1] as Icon
  assert.equal(added.entry, undefined) // no listed entry owns 'x': a link
  store.getState().home({ type: 'remove', id: added.id })
  assert.deepEqual(store.getState().doc.workspaces[0].home, [{ kind: 'icon', id: 't', item: { address: 'x' }, entry: 'terminal' }])
  // The dock's icons change one by one: a hidden one is not taken out, one of an unlisted entry is not put in, and one
  // moved where it is shown already leaves the hidden one where it is saved.
  assert.equal(store.getState().home({ type: 'remove', id: 'dock:terminal' }), undefined)
  assert.equal(store.getState().home({ type: 'add', to: { dock: true }, thing: { kind: 'icon', entry: 'books' } }), undefined)
  assert.equal(store.getState().home({ type: 'move', id: 'dock:notes', to: { dock: true } }), undefined)
  assert.deepEqual(store.getState().doc.dock?.map((i) => i.id), ['dock:terminal', 'dock:notes'])
})

test("a document the host gives is the store's own copy, by either argument; one that cannot be copied is not loaded", () => {
  const raw: Document = { skin: {}, workspaces: [{ id: 'w11', home: [], windows: [] }] }
  const otherwise: Document = { skin: {}, workspaces: [{ id: 'w12', home: [], windows: [] }] }
  const store = createDesktopStore({ document: raw }),
    fallback = createDesktopStore({ fallback: otherwise })
  raw.workspaces[0].home.push({ kind: 'icon', id: 't', item: { address: 'terminal' }, entry: 'terminal' })
  ;(otherwise.dock ??= []).push({ kind: 'icon', id: 'dock:terminal', entry: 'terminal' })
  assert.deepEqual(store.getState().doc.workspaces[0].home, [])
  assert.equal(fallback.getState().doc.dock, undefined)
  const was = store.getState().doc
  store.getState().replace({ ...raw, extra: 1n })
  assert.equal(store.getState().doc, was)
})

test('a document the host gives is loaded as JSON keeps it, as a reload of it would be: a date in a window\'s state is its text', () => {
  const at = new Date(0)
  const store = createDesktopStore({ document: {
    skin: {},
    workspaces: [{ id: 'w', home: [], windows: [{ id: 'x', item: { address: 'https://a.example/' }, minimised: false, state: { at } }] }],
  } })
  assert.deepEqual(store.getState().doc.workspaces[0].windows[0].state, { at: at.toJSON() })
})

test("an action sent to a workspace by its key lands there though the workspaces moved since, and nowhere once it is gone", async () => {
  const { reorder, closeWorkspace } = await import('../core/index.ts')
  const store = createDesktopStore({ document: { skin: {}, workspaces: [{ id: 'w13', home: [], windows: [] }, { id: 'w14', name: 'second', home: [], windows: [] }] } })
  const second = store.getState().doc.workspaces[1].id,
    open = { type: 'open', item: { address: 'https://a.example/' }, viewport: { w: 800, h: 600 } } as const
  store.getState().setDocument((d) => reorder(d, 1, 0))
  store.getState().dispatch(second, open)
  assert.deepEqual(store.getState().doc.workspaces.map((w) => [w.name, w.windows.length]), [['second', 1], [undefined, 0]])
  store.getState().setDocument((d) => closeWorkspace(d, 0))
  store.getState().dispatch(second, open)
  // Its window moved to the one left; the action to the workspace closed went nowhere.
  assert.deepEqual(store.getState().doc.workspaces.map((w) => w.windows.length), [1])
})

test('an action on the page past the last makes the workspace it acts on, in one change: nothing sees it empty', () => {
  const store = createDesktopStore()
  const seen: number[] = []
  store.subscribe((s) => seen.push(s.doc.workspaces.at(-1)!.windows.length))
  store.getState().dispatch(store.getState().next.id, { type: 'open', item: { address: 'https://a.example/' }, viewport: { w: 800, h: 600 } })
  assert.deepEqual(store.getState().doc.workspaces.map((w) => w.windows.length), [0, 1])
  assert.deepEqual(seen, [1])
})

test("entries given with the store are what it first shows; a name changed keeps what is shown the same object", () => {
  const icon = { kind: 'icon' as const, id: 't', item: { address: 'terminal' }, entry: 'terminal' }
  const store = createDesktopStore({ document: { skin: {}, workspaces: [{ id: 'w15', home: [icon], windows: [] }] }, entries: [notes] })
  assert.deepEqual(store.getState().visible.workspaces[0].home, [])
  const shown = store.getState().visible
  store.getState().setListed([{ ...notes, name: 'Notes 2' }])
  assert.equal(store.getState().visible, shown)
})

test("entries the host changes in place, and given again, are taken as changed: the store holds its own copy", () => {
  const listed = [{ ...notes }, { ...terminal }]
  const store = createDesktopStore({ document: { skin: {}, dock: [{ kind: 'icon', id: 'dock:terminal', entry: 'terminal' }], workspaces: [{ id: 'w16', home: [], windows: [] }] }, entries: listed })
  listed.pop()
  store.getState().setListed(listed)
  assert.deepEqual(store.getState().visible.dock, [])
})

test("an entry's artwork changed in place, given again, is taken as changed; the same list given again is not", () => {
  const listed = [{ ...notes, icons: [{ src: 'a.png' }] }]
  const store = createDesktopStore({ entries: listed })
  const was = store.getState()
  store.getState().setListed(listed)
  assert.equal(store.getState(), was)
  listed[0].icons[0].src = 'b.png'
  store.getState().setListed(listed)
  assert.equal(store.getState().listed[0].icons?.[0].src, 'b.png')
})

test('a change that does nothing answers nothing: a resume or restore with no history, here or on the page past the last', () => {
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], windows: [] }] } })
  assert.equal(store.getState().dispatch(store.getState().next.id, { type: 'resume', item }), undefined)
  assert.equal(store.getState().dispatch('w', { type: 'restore', item }), undefined)
  assert.deepEqual(store.getState().doc.workspaces.map((w) => w.id), ['w'])
})

test("the host's default document is checked as a document kept somewhere is: a window in two histories is in one", () => {
  const closed = (address: string) => ({ id: 'x', item: { address }, minimised: false })
  const doc: Document = {
    skin: {},
    workspaces: [
      { id: 'a', home: [], windows: [], closed: [closed('https://a.example/')] },
      { id: 'b', home: [], windows: [], closed: [closed('https://b.example/')] },
    ],
  }
  for (const store of [createDesktopStore({ document: doc }), createDesktopStore({ fallback: doc })])
    assert.deepEqual(store.getState().doc.workspaces.map((w) => w.closed?.length), [1, 0])
})

// Two notes windows and a terminal window in a chosen arrangement, Terminal not listed: its window hidden.
const area = { top: 32, bottom: 80, left: 0, width: 2000, height: 833 }
const geometry = { area, gap: 8, automatic: false }
const layoutWin = (id: string, entry: string, more = {}) => ({
  id,
  item: { address: `https://${entry}.example/` },
  entry,
  minimised: false,
  box,
  ...more,
})
const hiddenLayout = () => {
  const store = createDesktopStore({ document: {
      skin: {},
      workspaces: [
        {
          id: 'w',
          home: [],
          windows: [layoutWin('l', 'notes'), layoutWin('h', 'terminal', { zoomed: true }), layoutWin('n', 'notes')],
          arrangement: [{ rows: [{ id: 'pl', window: 'l' }] }, { rows: [{ id: 'ph', window: 'h' }] }, { rows: [{ id: 'pe' }] }],
        },
      ],
    }, entries: [notes, terminal] })
  store.getState().setListed([notes])
  return store
}

// Three notes windows and a terminal window, Terminal not listed, laid out automatically.
const automaticLayout = () => {
  const store = createDesktopStore({ document: {
      skin: {},
      workspaces: [
        {
          id: 'w',
          home: [],
          windows: [layoutWin('a', 'notes'), layoutWin('h', 'terminal'), layoutWin('b', 'notes'), layoutWin('f', 'notes', { floating: true })],
          order: ['a', 'h', 'b', 'f'],
        },
      ],
    }, entries: [notes, terminal] })
  store.getState().setListed([notes])
  return store
}
const automatic = { ...geometry, automatic: true }

test('what a command previews is what its dispatch then saves, for every layout command; one that would change nothing previews nothing', () => {
  const cases: [() => ReturnType<typeof createDesktopStore>, Action, boolean][] = [
    [hiddenLayout, { type: 'place', id: 'n', at: 'pe', geometry }, true],
    // The hidden window's place is empty to every command, as a closed window's is.
    [hiddenLayout, { type: 'place', id: 'n', at: 'ph', geometry }, true],
    [hiddenLayout, { type: 'place', id: 'n', at: 'pl', side: 'left', geometry }, true],
    [hiddenLayout, { type: 'place', id: 'l', at: 'pe', geometry }, true],
    [hiddenLayout, { type: 'resize', id: 'l', edge: 'e', by: 60, geometry }, true],
    [hiddenLayout, { type: 'preset', layout: 'quarters', id: 'n', col: 1, row: 1, geometry }, true],
    [hiddenLayout, { type: 'release' }, true],
    [automaticLayout, { type: 'join', id: 'f', before: 'b', geometry: automatic }, true],
    [automaticLayout, { type: 'swap', id: 'a', with: 'b', geometry: automatic }, true],
    [automaticLayout, { type: 'resize', id: 'a', edge: 'e', by: 60, geometry: automatic }, true],
    [automaticLayout, { type: 'edge', id: 'f', side: 'left', end: 'top', geometry: automatic }, true],
    // Naming a window not shown, or changing nothing drawn.
    [hiddenLayout, { type: 'resize', id: 'h', edge: 'w', by: 20, geometry }, false],
    [automaticLayout, { type: 'swap', id: 'a', with: 'h', geometry: automatic }, false],
    [automaticLayout, { type: 'even', id: 'a', edge: 'e', geometry: automatic }, false],
  ]
  // Drawn alike: the same windows in the same places; a new place's id is made anew by each.
  const drawn = (ws: Workspace) =>
    JSON.stringify({ ...ws, arrangement: ws.arrangement?.map((c) => ({ ...c, rows: c.rows.map((r) => ({ ...r, id: r.id.startsWith('p') ? r.id : 'new' })) })) })
  for (const [made, a, done] of cases) {
    const store = made(),
      preview = store.getState().preview('w', a)
    assert.equal(!!preview, done, JSON.stringify(a))
    assert.equal(!!store.getState().dispatch(keyAt(store.getState(), 0), a), done, JSON.stringify(a))
    if (preview) assert.equal(drawn(store.getState().visible.workspaces[0]), drawn(preview), JSON.stringify(a))
  }
})


test("a hidden window is out of the layout: a change to it writes it without that window, which comes back floating, zoomed as it was", () => {
  const store = hiddenLayout()
  const saved = () => store.getState().doc.workspaces[0]
  // Shown without it, its place empty; saved as it was until the layout is changed.
  assert.deepEqual(store.getState().visible.workspaces[0].arrangement!.map((c) => c.rows.map((r) => r.window)), [['l'], [undefined], [undefined]])
  assert.equal(saved().arrangement![1].rows[0].window, 'h')
  store.getState().dispatch(keyAt(store.getState(), 0), { type: 'place', id: 'n', at: 'ph', geometry })
  assert.deepEqual(saved().arrangement!.map((c) => c.rows.map((r) => r.window)), [['l'], ['n'], [undefined]])
  store.getState().setListed([notes, terminal])
  const h = store.getState().visible.workspaces[0].windows.find((o) => o.id === 'h')!
  assert.equal(h.zoomed, true)
  assert.equal(store.getState().visible.workspaces[0].arrangement!.some((c) => c.rows.some((r) => r.window === 'h')), false)
})

test('a write the document could not keep whole is not made: a split that halves a weight to none', () => {
  const store = hiddenLayout()
  store.getState().setDocument((d) => ({
    ...d,
    workspaces: [{ ...d.workspaces[0], arrangement: [{ rows: [{ id: 'pl', window: 'l', h: 5e-324 }] }, ...d.workspaces[0].arrangement!.slice(1)] }],
  }))
  const was = store.getState().doc
  const a: Action = { type: 'place', id: 'n', at: 'pl', side: 'bottom', geometry }
  assert.equal(store.getState().preview('w', a), undefined)
  assert.equal(store.getState().dispatch(keyAt(store.getState(), 0), a), undefined)
  assert.equal(store.getState().doc, was)
})

test("what a caller gives is copied as JSON keeps it: changing its objects afterwards changes nothing saved", () => {
  const store = createDesktopStore({ entries: [notes] })
  const state: Record<string, unknown> = { tags: ['a'], seen: new Map([['k', 1]]) }
  const done = store.getState().dispatch(keyAt(store.getState(), 0), { type: 'open', item: { address: 'notes' }, viewport: { w: 1200, h: 800 } })!
  store.getState().dispatch(keyAt(store.getState(), 0), { type: 'state', id: done.id!, state })
  ;(state.tags as string[]).push('b')
  const saved = store.getState().doc.workspaces[0].windows[0].state!
  assert.deepEqual(saved, { tags: ['a'], seen: {} })
  // What is saved means after a reload what it means now.
  assert.deepEqual(JSON.parse(JSON.stringify(store.getState().doc)), store.getState().doc)
})

test('a change that changes nothing answers nothing: the same preset again, a window minimised again', () => {
  const store = hiddenLayout()
  store.getState().dispatch(keyAt(store.getState(), 0), { type: 'preset', layout: 'halves', id: 'n', col: 1, row: 0, geometry })
  const was = store.getState().doc
  assert.equal(store.getState().dispatch(keyAt(store.getState(), 0), { type: 'preset', layout: 'halves', id: 'n', col: 1, row: 0, geometry }), undefined)
  store.getState().dispatch(keyAt(store.getState(), 0), { type: 'minimise', id: 'l' })
  const minimised = store.getState().doc
  assert.notEqual(minimised, was)
  assert.equal(store.getState().dispatch(keyAt(store.getState(), 0), { type: 'minimise', id: 'l' }), undefined)
  assert.equal(store.getState().doc, minimised)
})

test('every write is kept only whole: one a reload would drop or mend, made through row, is not made', () => {
  const store = createDesktopStore({ entries: [notes] })
  const was = store.getState().doc
  store.getState().setDocument((d) => ({ ...d, sidebars: { right: { width: 'wide' as unknown as number } } }))
  assert.equal(store.getState().doc, was)
  // So nothing broken stands in the document to make a later, sound change be refused.
  assert.ok(store.getState().dispatch(keyAt(store.getState(), 0), { type: 'open', item: { address: 'notes' }, viewport: { w: 1200, h: 800 } }))
})

test('an action JSON cannot keep, a cycle or a bigint, is no action and throws nothing', () => {
  const store = createDesktopStore({ entries: [notes] })
  const done = store.getState().dispatch(keyAt(store.getState(), 0), { type: 'open', item: { address: 'notes' }, viewport: { w: 1200, h: 800 } })!
  const cycle: Record<string, unknown> = {}
  cycle.self = cycle
  const was = store.getState().doc
  for (const state of [cycle, { v: 1n }])
    assert.equal(store.getState().dispatch(keyAt(store.getState(), 0), { type: 'state', id: done.id!, state: state as Record<string, unknown> }), undefined)
  assert.equal(store.getState().doc, was)
})

test('a preview on the page past the last shows the workspace a dispatch would make', () => {
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], windows: [] }] }, entries: [notes] })
  const preview = store.getState().preview(store.getState().next.id, { type: 'open', item: { address: 'notes' }, viewport: { w: 1200, h: 800 } })!
  assert.equal(preview.windows.length, 1)
  assert.deepEqual(store.getState().doc.workspaces.map((w) => w.id), ['w'])
  const done = store.getState().dispatch(store.getState().next.id, { type: 'open', item: { address: 'notes' }, viewport: { w: 1200, h: 800 } })!
  assert.deepEqual(store.getState().doc.workspaces.map((w) => w.id), ['w', done.workspace])
})

test("what a row writes is the store's own: the host's objects changed afterwards change nothing saved", () => {
  const store = createDesktopStore({ entries: [notes] })
  const side = { width: 400 },
    skin = { mode: 'dark' as const }
  store.getState().setDocument((d) => ({ ...d, sidebars: { right: side } }))
  store.getState().setSkin(skin)
  side.width = 1
  ;(skin as { mode: string }).mode = 'nonsense'
  assert.equal(store.getState().doc.sidebars?.right?.width, 400)
  assert.equal(store.getState().doc.skin.mode, 'dark')
  // So the document stays whole, and later writes of either kind are taken.
  assert.ok(store.getState().dispatch(keyAt(store.getState(), 0), { type: 'open', item: { address: 'notes' }, viewport: { w: 1200, h: 800 } }))
  const was = store.getState().doc
  store.getState().setDocument((d) => ({ ...d, workspaces: [...d.workspaces, { id: 'w2', home: [], windows: [] }] }))
  assert.notEqual(store.getState().doc, was)
})


test('a preview is a copy: what its caller does with it changes nothing saved', () => {
  const store = createDesktopStore({ entries: [notes] })
  const at = store.getState().doc.workspaces[0].id
  store.getState().dispatch(at, { type: 'open', item: { address: 'notes' }, viewport: { w: 1200, h: 800 } })
  const preview = store.getState().preview(at, { type: 'open', item: { address: 'notes/other' }, viewport: { w: 1200, h: 800 }, newWindow: true })!
  for (const o of preview.windows) o.item.address = 'changed'
  assert.deepEqual(store.getState().doc.workspaces[0].windows.map((o) => o.item.address), ['notes'])
})

test("the host's sidebar apps are the host's: a document from elsewhere without them leaves them shown; it keeps only what is the user's", () => {
  const store = createDesktopStore({ entries: [notes] })
  store.getState().setSidebars({ right: { address: 'notes' } })
  assert.equal(store.getState().sidebars.right?.item.address, 'notes')
  // The user's width and whether it is closed are the document's; which app is in it is not saved there.
  store.getState().setDocument((d) => ({ ...d, sidebars: { right: { width: 400 } } }))
  assert.deepEqual(store.getState().doc.sidebars, { right: { width: 400 } })
  assert.equal(store.getState().sidebars.right?.width, 400)
  // A document from another tab, with no sidebars of its own: the sidebar is still the host's, still shown.
  store.getState().replace({ skin: {}, workspaces: [{ id: 'w', home: [], windows: [] }] })
  assert.equal(store.getState().sidebars.right?.item.address, 'notes')
  // The same apps given again change nothing.
  const was = store.getState()
  store.getState().setSidebars({ right: { address: 'notes' } })
  assert.equal(store.getState(), was)
  store.getState().setSidebars({})
  assert.equal(store.getState().sidebars.right, undefined)
})

test('the store reads no screen: narrow is what <Desktop> sets, and on a narrow screen the overview is off and stays off', () => {
  const store = createDesktopStore()
  store.getState().setOverview(true)
  assert.equal(store.getState().overview, true)
  store.getState().setNarrow(true)
  assert.equal(store.getState().overview, false)
  store.getState().setOverview(true)
  assert.equal(store.getState().overview, false)
  store.getState().setNarrow(false)
  store.getState().setOverview(true)
  assert.equal(store.getState().overview, true)
})

test('one dock for the whole desktop: an icon in it is shown on every workspace, and one added from any workspace is the same one', () => {
  const store = createDesktopStore({ document: { skin: {}, workspaces: [{ id: 'a', home: [], windows: [] }, { id: 'b', home: [], windows: [] }] }, entries: [notes, terminal] })
  const add = () => store.getState().home({ type: 'add', to: { dock: true }, thing: { kind: 'icon', entry: 'notes' } })
  const { id } = add()!
  store.getState().show(1)
  assert.deepEqual(add(), { id })
  assert.deepEqual(store.getState().visible.dock, [{ kind: 'icon', id, entry: 'notes' }])
})

test("an entry given again with another renderer or glyph is taken, as React takes a new prop; the same objects again are no change", () => {
  const A = () => null,
    B = () => null
  const store = createDesktopStore({ entries: [{ ...notes, renderer: A }] })
  const was = store.getState()
  store.getState().setListed([{ ...notes, renderer: A }])
  assert.equal(store.getState(), was)
  store.getState().setListed([{ ...notes, renderer: B }])
  assert.equal(store.getState().listed[0].renderer, B)
})

test('a document from elsewhere that removes a workspace before the one shown keeps showing that workspace, by its id', () => {
  const ws = (id: string) => ({ id, home: [], windows: [] })
  const store = createDesktopStore({ document: { skin: {}, workspaces: [ws('a'), ws('b'), ws('c'), ws('d')] } })
  store.getState().show(1)
  store.getState().replace({ skin: {}, workspaces: [ws('b'), ws('c'), ws('d')] })
  assert.equal(keyAt(store.getState(), store.getState().shown), 'b')
  // Moved after another: still the one shown.
  store.getState().replace({ skin: {}, workspaces: [ws('c'), ws('d'), ws('b')] })
  assert.equal(keyAt(store.getState(), store.getState().shown), 'b')
  // The one shown gone: its neighbour, as a closed Space goes to the next.
  store.getState().replace({ skin: {}, workspaces: [ws('c'), ws('d')] })
  assert.equal(keyAt(store.getState(), store.getState().shown), 'd')
})

test("an app opened that a sidebar shows shows the sidebar: the dispatch answers its workspace, and no window", () => {
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [] }] } })
  store.getState().setListed([{ id: 'notes', name: 'Notes', address: 'notes' }])
  store.getState().setSidebars({ right: { address: 'notes' } })
  store.getState().setSidebarOpen('right', false)
  const done = store.getState().dispatch('w1', { type: 'open', item: { address: 'notes' }, viewport: { w: 1200, h: 800 } })
  assert.deepEqual(done, { workspace: 'w1' })
  assert.equal(store.getState().sidebars.right?.closed, false)
  assert.equal(store.getState().doc.workspaces[0].windows.length, 0)
})

test('step turns to the page before or after the one shown, as a host turns it on a swipe, never past either end', () => {
  const two = { skin: {}, workspaces: [{ id: 'a', windows: [], home: [] }, { id: 'b', windows: [], home: [] }] }
  const store = createDesktopStore({ document: two, fallback: two })
  store.getState().step(1)
  assert.equal(store.getState().shown, 1)
  store.getState().step(-1)
  store.getState().step(-1)
  assert.equal(store.getState().shown, 0)
})

test('an icon of a shortcut no longer offered is hidden and saved, in its folder too, and shown when it is offered again', () => {
  const notes = (...ids: string[]) => ({ id: 'notes', name: 'Notes', address: 'https://notes.example/', shortcuts: ids.map((id) => ({ id, name: id, address: `https://notes.example/${id}` })) })
  const icon = (shortcut: string) => ({ kind: 'icon' as const, id: shortcut, entry: 'notes', shortcut })
  const store = createDesktopStore({
    fallback: { skin: {}, workspaces: [{ id: 'w', windows: [], home: [icon('new'), { kind: 'folder', id: 'f', name: 'F', icons: [icon('find'), icon('sync')] }] }] },
    entries: [notes('new', 'find', 'sync')],
  })
  const { doc, setListed } = store.getState()
  setListed([notes('find')])
  assert.deepEqual(store.getState().visible.workspaces[0].home, [{ kind: 'folder', id: 'f', name: 'F', icons: [icon('find')] }])
  assert.equal(store.getState().home({ type: 'remove', id: 'new' }), undefined)
  assert.equal(store.getState().doc, doc)
  setListed([notes('new', 'find', 'sync')])
  assert.deepEqual(store.getState().visible, doc)
})

test('the same shortcuts given again change nothing; another function, name or order does', () => {
  const run = () => {}
  const notes = (more: object = {}) => ({ id: 'notes', name: 'Notes', address: 'https://notes.example/', shortcuts: [{ id: 'new', name: 'New', run, ...more }] })
  const store = createDesktopStore({ entries: [notes()] })
  const was = store.getState().listed
  store.getState().setListed([notes()])
  assert.equal(store.getState().listed, was)
  store.getState().setListed([notes({ run: () => {} })])
  assert.notEqual(store.getState().listed, was)
})

test("an app's badge is a number or a dot, changes nothing where it is the same, and is no part of the document", () => {
  const store = createDesktopStore({ document: initial }),
    badges = () => store.getState().badges,
    doc = store.getState().doc
  store.getState().setBadge('notes', 3)
  assert.deepEqual(badges(), { notes: 3 })
  const was = badges()
  store.getState().setBadge('notes', 3)
  assert.equal(badges(), was)
  store.getState().setBadge('chat', true)
  assert.deepEqual(badges(), { notes: 3, chat: true })
  for (const none of [0, undefined, NaN, -1]) {
    store.getState().setBadge('notes', 2)
    store.getState().setBadge('notes', none)
    assert.deepEqual(badges(), { chat: true })
  }
  assert.equal(store.getState().doc, doc)
})

test("what waits in an app stays as the document changes: a window, an icon, the skin, another tab's document", () => {
  const doc = { skin: {}, workspaces: [{ id: 'w', windows: [], home: [] }] }
  const store = createDesktopStore({ document: doc, entries: [{ id: 'notes', name: 'Notes', address: 'desktop:notes' }] })
  store.getState().setBadge('notes', 3)
  const s = store.getState()
  s.dispatch('w', { type: 'open', item: { address: 'desktop:notes' }, viewport: { w: 800, h: 600 } })
  s.home({ type: 'add', to: { dock: true }, thing: { kind: 'icon', entry: 'notes' } })
  s.setSkin({ mode: 'dark' })
  s.replace({ ...doc, workspaces: [{ id: 'other', windows: [], home: [] }] })
  assert.equal(store.getState().doc.workspaces[0].id, 'other')
  assert.deepEqual(store.getState().badges, { notes: 3 })
})
