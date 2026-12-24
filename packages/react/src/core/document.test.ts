import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDocument, empty, visibleOf, visibleWorkspace, type Card, type Document, type Open } from './document.ts'

const win = (n: number, extra: object = {}): Open => ({
  id: `window:${n}`,
  item: { address: `https://${n}.example` },
  minimised: false,
  box: { x: 10, y: 20, w: 720, h: 480 },
  ...extra,
})
const card: Card = {
  kind: 'card',
  id: 'card:1',
  item: { address: 'appearance' },
  cells: { desktop: { x: 0, y: 0, w: 6, h: 6 }, phone: { w: 4, h: 3 } },
}
const doc = (): Document => ({
  skin: { wallpaper: 'ink' },
  dock: [{ kind: 'icon', id: 'dock:readinglist', entry: 'readinglist' }],
  workspaces: [
    {
      id: 'work',
      name: 'Work',
      home: [{ kind: 'icon', id: 'icon:1', item: { address: 'https://1.example' } }, card],
      windows: [win(1, { weight: { w: 1.5 } }), win(2, { floating: true })],
      order: ['window:1', 'window:2'],
    },
    { id: 'w1', home: [], windows: [win(3, { zoomed: true, snapped: 'left' })] },
  ],
})
// The stored value with `f` done to a copy of it.
const broken = (f: (d: ReturnType<typeof JSON.parse>) => void) => {
  const d = structuredClone(doc())
  f(d)
  return d
}

test('a sound document is kept as it is', () => {
  const d = doc()
  assert.deepEqual(parseDocument(d), { doc: d, dropped: [] })
  assert.equal(parseDocument(d).doc, d)
  assert.deepEqual(parseDocument(empty), { doc: empty, dropped: [] })
})

test('a broken window, card or icon is dropped and the rest kept, each fault named where it is', () => {
  const { doc: d, dropped } = parseDocument(
    broken((d) => {
      d.workspaces[0].windows[0].box.w = 0
      d.dock.push({ kind: 'icon', id: 'dock:none' })
    }),
  )
  assert.deepEqual(
    d!.workspaces[0].windows.map((o) => o.id),
    ['window:2'],
  )
  assert.deepEqual(d!.dock, [{ kind: 'icon', id: 'dock:readinglist', entry: 'readinglist' }])
  assert.deepEqual(d!.workspaces[1], doc().workspaces[1])
  assert.deepEqual(
    dropped.map((f) => f.says),
    [
      'document.dock[1].item is missing.',
      'document.workspaces[0].windows[0].box.w: 0 is less than 0.',
    ],
  )
  assert.deepEqual(
    parseDocument(
      broken((d) => {
        delete d.workspaces[0].windows[0].item
      }),
    ).dropped.map((f) => f.says),
    ['document.workspaces[0].windows[0].item is missing.'],
  )
  assert.deepEqual(
    parseDocument(
      broken((d) => {
        d.workspaces[0].home[1].cells.desktop.w = 2.5
      }),
    ).doc!.workspaces[0].home.map((o) => o.id),
    ['icon:1'],
  )
  assert.deepEqual(
    parseDocument(
      broken((d) => {
        d.workspaces[0].home[0].item.address = ''
      }),
    ).doc!.workspaces[0].home,
    [card],
  )
})

test('a workspace whose own fields break it is dropped, and one past the tenth', () => {
  const { doc: d, dropped } = parseDocument(
    broken((d) => {
      d.workspaces[0].windows = 'none'
    }),
  )
  assert.deepEqual(d!.workspaces, [doc().workspaces[1]])
  assert.deepEqual(
    dropped.map((f) => f.says),
    ['document.workspaces[0].windows: Instance type "string" is invalid. Expected "array".'],
  )
  const eleven = parseDocument(
    broken((d) => {
      d.workspaces = Array.from({ length: 11 }, (_, i) => ({ id: `w${i}`, windows: [], home: [] }))
    }),
  )
  assert.equal(eleven.doc!.workspaces.length, 10)
  assert.deepEqual(
    eleven.dropped.map((f) => f.says),
    ['document.workspaces[10] is past the 10 it may hold.'],
  )
})

test('a workspace with no home has an empty one, and keeps its windows', () => {
  const { doc, dropped } = parseDocument({ skin: {}, workspaces: [{ id: 'w', windows: [win(1)] }] })
  assert.deepEqual([doc, dropped], [{ skin: {}, workspaces: [{ id: 'w', windows: [win(1)], home: [] }] }, []])
})

test('a skin entry that is not a string is dropped, the others kept', () => {
  assert.deepEqual(
    parseDocument(
      broken((d) => {
        d.skin.font = 3
      }),
    ).doc!.skin,
    { wallpaper: 'ink' },
  )
})

test('a field the schema does not name is kept, as another version of the desktop may write one', () => {
  const d = broken((d) => {
    d.workspaces[0].windows[0].glow = true
    d.version = 2
  })
  assert.deepEqual(parseDocument(d), { doc: d, dropped: [] })
})

test('a broken optional field at the top is dropped, the workspaces kept: only the workspaces are the document', () => {
  for (const [field, value] of [
    ['shells', 5],
    ['sidebars', 'x'],
    ['skin', null],
    ['skin', 'dark'],
  ] as const) {
    const { doc: d, dropped } = parseDocument(broken((d) => (d[field] = value)))
    assert.ok(dropped.length, field)
    assert.deepEqual(d?.workspaces, doc().workspaces, field)
    assert.equal(d && field in d && field !== 'skin', false, field)
    // The skin, which every document has, is empty in its place.
    if (field === 'skin') assert.deepEqual(d?.skin, {})
  }
  const { doc: missing } = parseDocument({ workspaces: doc().workspaces })
  assert.deepEqual(missing?.skin, {})
})

test('a document broken at the top, or left with no workspace, loads as nothing', () => {
  for (const v of [
    null,
    [],
    'doc',
    { workspaces: [] },
    { skin: {} },
    broken((d) => {
      d.workspaces = [{ windows: [] }]
    }),
  ]) {
    const { doc: d, dropped } = parseDocument(v)
    assert.equal(d, undefined, JSON.stringify(v))
    assert.ok(dropped.length, JSON.stringify(v))
  }
})

test('what is checked is not changed', () => {
  const v = broken((d) => {
      d.workspaces[0].windows[0].box.w = -1
    }),
    before = structuredClone(v)
  parseDocument(v)
  assert.deepEqual(v, before)
})

test('a field named as one every object inherits is a field like any other', () => {
  const d = broken((d) => {
    d.workspaces[0].windows[0].constructor = 'x'
    d.workspaces[1].toString = 5
  })
  assert.deepEqual(parseDocument(d), { doc: d, dropped: [] })
  const { doc: kept, dropped } = parseDocument(
    broken((d) => {
      d.skin.constructor = 3
    }),
  )
  assert.deepEqual(kept!.skin, { wallpaper: 'ink' })
  assert.deepEqual(
    dropped.map((f) => f.says),
    ['document.skin.constructor: Instance type "number" is invalid. Expected "string".'],
  )
})

test('a field holding undefined is left out, as JSON leaves it out: missing where it is needed', () => {
  const d = broken((d) => {
    d.workspaces[0].windows[0].snapped = undefined
    d.workspaces[0].name = undefined
  })
  assert.deepEqual(parseDocument(d), { doc: d, dropped: [] })
  assert.deepEqual(
    parseDocument(
      broken((d) => {
        d.workspaces[0].windows[0].item = undefined
      }),
    ).dropped.map((f) => f.says),
    ['document.workspaces[0].windows[0].item is missing.'],
  )
})

test('a stored arrangement empties a place whose window is gone, a card, or one another place holds, after salvaging windows', () => {
  const place = (id: string, window?: string, h?: number) => ({ id, ...(window && { window }), ...(h && { h }) })
  const d = broken((d) => {
    d.workspaces[0].arrangement = [
      { rows: [place('p1', 'window:1', 2), place('p2', 'window:2'), place('p3', 'window:2'), place('p4', 'card:1'), place('p5', 'gone')] },
    ]
    d.workspaces[0].windows[0].box.w = 0
  })
  const before = structuredClone(d),
    result = parseDocument(d)
  assert.deepEqual(result.doc!.workspaces[0].arrangement, [
    { rows: [{ id: 'p1', h: 2 }, place('p2', 'window:2'), place('p3'), place('p4'), place('p5')] },
  ])
  assert.deepEqual(d, before)
  const clean = broken((d) => {
    d.workspaces[0].arrangement = [{ rows: [place('p1', 'gone')] }]
  })
  assert.deepEqual(parseDocument(clean).doc!.workspaces[0].arrangement, [{ rows: [place('p1')] }])
})

test("a place's id is one place's in the whole document, and no window's: an arrangement with one taken goes, its windows kept", () => {
  // Repeated, a window's id, a closed window's (here or in another workspace's history) or a workspace's.
  for (const ids of [
    ['p1', 'p1'],
    ['p1', 'window:1'],
    ['p1', 'closed:1'],
    ['p1', 'w9'],
  ]) {
    const result = parseDocument(
      broken((d) => {
        d.workspaces[0].arrangement = [{ rows: ids.map((id) => ({ id })) }]
        d.workspaces.push({ id: 'w9', home: [], windows: [], closed: [{ id: 'closed:1', item: { address: 'https://x.example/' }, minimised: false }] })
      }),
    )
    assert.equal(result.doc!.workspaces[0].arrangement, undefined, ids.join())
    assert.equal(result.doc!.workspaces[0].windows.length, doc().workspaces[0].windows.length)
  }
})

test('a broken arrangement is discarded without losing the workspace or its content', () => {
  for (const arrangement of [[], 'bad', [{ rows: [] }], [{ rows: [{ id: 'p', h: 0 }] }], [{ rows: [{}] }]]) {
    const result = parseDocument(
      broken((d) => {
        d.workspaces[0].arrangement = arrangement
      }),
    )
    assert.deepEqual(result.doc, doc())
    assert.ok(result.dropped.length)
  }
})

test("what is shown is what the host lists: an entry's icons and windows only while it is listed, a link always", () => {
  const saved: Document = {
    skin: {},
    dock: [{ kind: 'icon', id: 'dock:notes', entry: 'notes' }, { kind: 'icon', id: 'dock:terminal', entry: 'terminal' }, { kind: 'icon', id: 'dock:link', item: { address: 'https://link.example' } }],
    workspaces: [
      {
        id: 'w3',
        home: [
          { kind: 'icon', id: 'i1', item: { address: 'https://notes.example' }, entry: 'notes' },
          { kind: 'icon', id: 'i2', item: { address: 'terminal' }, entry: 'terminal' },
          { kind: 'icon', id: 'i3', item: { address: 'https://link.example' } },
        ],
        windows: [win(1, { entry: 'notes' }), win(2, { entry: 'terminal' }), win(3)],
        closed: [win(4, { entry: 'terminal' }), win(5, { entry: 'notes' })],
        previous: [win(6, { entry: 'terminal' })],
        arrangement: [{ rows: [{ id: 'p1', window: 'window:1' }, { id: 'p2', window: 'window:2' }] }],
      },
    ],
  }
  const ws = visibleWorkspace(saved.workspaces[0], (entry) => entry === 'notes')
  // One dock for the desktop: its icons of an entry listed, and its links.
  assert.deepEqual(visibleOf((entry) => entry === 'notes').document(saved).dock?.map((i) => i.id), ['dock:notes', 'dock:link'])
  assert.deepEqual(ws.home.map((i) => i.id), ['i1', 'i3'])
  assert.deepEqual(ws.windows.map((o) => o.id), ['window:1', 'window:3'])
  assert.deepEqual(ws.closed?.map((o) => o.id), ['window:5'])
  assert.deepEqual(ws.previous, [])
  // The hidden window is out of the arrangement shown, its place empty, as a closed window's is.
  assert.deepEqual(ws.arrangement, [{ rows: [{ id: 'p1', window: 'window:1' }, { id: 'p2' }] }])
  assert.equal(visibleWorkspace(saved.workspaces[0], () => true), saved.workspaces[0]) // all listed: the saved one itself
})

test('what is shown of a saved workspace is worked out once for one set of entries: the same object until the saved one changes', () => {
  const hidden: Document['workspaces'][number] = { id: 'w4', home: [{ kind: 'icon', id: 't', item: { address: 'terminal' }, entry: 'terminal' }], windows: [] }
  const other: Document['workspaces'][number] = { id: 'w5', home: [], windows: [] }
  const visible = visibleOf(() => false)
  const doc: Document = { skin: {}, workspaces: [hidden, other] }
  const shown = visible.document(doc).workspaces[0]
  assert.deepEqual(shown.home, [])
  assert.equal(visible.document(doc), visible.document(doc))
  // Another document holding the same saved workspaces: each worked out once.
  assert.deepEqual(visible.document({ ...doc, workspaces: [other, hidden] }).workspaces, [other, shown])
  assert.equal(visible.document({ ...doc, workspaces: [other, hidden] }).workspaces[1], shown)
  assert.equal(visibleOf(() => true).document(doc).workspaces[0], hidden) // another set of entries, worked out anew
})


test("an id is one thing's in the whole document: a window, card or icon whose id came before is dropped", () => {
  const { doc } = parseDocument({
    skin: {},
    workspaces: [
      {
        id: 'w6',
        home: [{ kind: 'icon', id: 'i', item: { address: 'a' } }],
        windows: [win(1), win(1, { item: { address: 'https://other.example' } })],
        // The same window may be both closed and previous; a closed one an open one has the id of is dropped.
        closed: [win(2), win(1)],
        previous: [win(2)],
      },
      { id: 'w7', home: [{ kind: 'icon', id: 'i', item: { address: 'b' } }], windows: [win(1), win(3)] },
    ],
  })
  const [first, second] = doc!.workspaces
  assert.deepEqual([first.windows.length, first.home.length, first.closed?.length, first.previous?.length], [1, 1, 1, 1])
  assert.deepEqual([second.windows.map((o) => o.id), second.home.length], [['window:3'], 0])
  // A closed window of another workspace whose id an open window has is dropped too.
  const across = parseDocument({
    skin: {},
    workspaces: [
      { id: 'a', home: [], windows: [win(7)] },
      { id: 'b', home: [], windows: [], closed: [win(7, { item: { address: 'https://other.example' } })] },
    ],
  })
  assert.deepEqual(across.doc!.workspaces[1].closed, [])
  // A window in one workspace's history is in no other's: the second is dropped.
  const twice = parseDocument({
    skin: {},
    workspaces: [
      { id: 'a', home: [], windows: [], closed: [win(8)] },
      { id: 'b', home: [], windows: [], closed: [win(8, { item: { address: 'https://other.example' } })] },
    ],
  })
  assert.deepEqual(twice.doc!.workspaces.map((w) => w.closed?.length), [1, 0])
  const repeated = parseDocument({ skin: {}, workspaces: [{ id: 'a', home: [], windows: [] }, { id: 'a', name: 'again', home: [], windows: [] }] })
  assert.deepEqual(repeated.doc!.workspaces.map((w) => w.name), [undefined]) // a workspace's id is one workspace's
})

test('a new id is made where crypto.randomUUID is not, as on a page served over plain HTTP', async () => {
  const { newId } = await import('./document.ts')
  const own = Object.getOwnPropertyDescriptor(crypto, 'randomUUID')
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
  try {
    const a = newId(),
      b = newId()
    assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    assert.notEqual(a, b)
  } finally {
    if (own) Object.defineProperty(crypto, 'randomUUID', own)
    else delete (crypto as { randomUUID?: unknown }).randomUUID
  }
})

test("one skin value a reload would drop, under a key of any letters, is dropped alone: the workspaces stay", () => {
  const value = { skin: { mode: 'dark', '--café': 3 }, workspaces: [{ id: 'w', home: [], windows: [] }] }
  const result = parseDocument(value)
  assert.ok(result.doc, JSON.stringify(result.dropped))
  assert.deepEqual(result.doc.workspaces.map((w) => w.id), ['w'])
  assert.equal(result.doc.skin.mode, 'dark')
  assert.equal(Object.hasOwn(result.doc.skin, '--café'), false)
})

test('a document from before Home and the dock held one kind of thing loads: its windows, and its cards on Home, without the icons and pins', () => {
  const old = {
    skin: { wallpaper: 'ink' },
    pinned: ['notes'],
    workspaces: [
      {
        id: 'w',
        open: [{ ...win(1), mode: 'window' }, { id: 'c', item: { address: 'a' }, mode: 'card', minimised: false }],
        closed: [{ ...win(2), mode: 'window' }],
        icons: [{ id: 'i', item: { address: 'a' } }],
      },
    ],
  }
  assert.deepEqual(parseDocument(old), {
    doc: { skin: { wallpaper: 'ink' }, workspaces: [{ id: 'w', windows: [win(1)], closed: [win(2)], home: [{ kind: 'card', id: 'c', item: { address: 'a' } }] }] },
    dropped: [],
  })
})
