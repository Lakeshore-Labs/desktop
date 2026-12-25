import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromManifest, iconOpen, isApp, isThing, listedItem, nameOf, ofIcon, iconTile, within, type Entry } from './listed.ts'
import { emptyWorkspace, type Open } from './core/document.ts'
import { reduce } from './core/test-ids.ts'

test("an item is its entry's by address or scope, takes the entry's name, and keeps a name of its own", () => {
  const listed: Entry[] = [
    { id: 'catalog', name: 'Catalog', address: 'https://host.test/app/catalog/' },
    { id: 'reading', name: 'Reading', address: 'https://host.test/app/reading/' },
    { id: 'pane', name: 'Appearance', address: 'desktop:appearance' },
    { id: 'view', name: 'Budget', address: 'ui://budget/app.html#allocate' },
  ]
  const page = { address: 'https://host.test/app/catalog/books/123' }
  assert.equal(listedItem(listed, page), listed[0])
  assert.equal(nameOf(listed, { item: page }), 'Catalog')
  assert.equal(nameOf(listed, { item: { ...page, name: 'Dune' } }), 'Dune', 'a file or a link keeps its own name')
  assert.equal(listedItem(listed, { address: 'desktop:appearance' }), listed[2])
  assert.equal(listedItem(listed, { address: 'ui://budget/app.html#allocate' }), listed[3])
  assert.equal(listedItem(listed, { address: 'https://elsewhere.test/' }), undefined)
  assert.equal(nameOf([], { item: page }), 'host.test')
})

test('a saved shortcut without app metadata uses its host, without credentials or query strings', () => {
  assert.equal(
    nameOf([], { item: { address: 'https://alice:secret@books.example:8443/tasks?token=secret#notes' } }),
    'books.example:8443',
  )
  assert.equal(nameOf([], { item: { address: 'appearance' } }), 'appearance')
  assert.equal(nameOf([], { item: { address: 'https://books.example/' } }), 'books.example')
})

test('an address is in scope at the same origin under the scope\'s path, and nowhere else', () => {
  assert.equal(within('https://app.example/books/42?x=1', 'https://app.example/books/'), true)
  assert.equal(within('https://app.example/other', 'https://app.example/books/'), false)
  assert.equal(within('https://evil.example/books/', 'https://app.example/books/'), false)
  assert.equal(within('javascript:alert(1)', 'https://app.example/'), false)
})

test("a web app's manifest gives its entry, each address resolved as a browser resolves it", () => {
  const entry = fromManifest(
    {
      name: 'Books for everyone',
      short_name: 'Books',
      start_url: '/app/?source=pwa',
      background_color: '#223344',
      icons: [
        { src: 'icons/192.png', sizes: '192x192' },
        { src: 'https://[' },
        { src: 'icons/512.png', sizes: '512x512' },
        { src: 'icons/mask.png', sizes: '1024x1024', purpose: 'maskable' },
      ],
    },
    'https://books.example/static/manifest.webmanifest',
  )
  assert.deepEqual(entry, {
    id: 'https://books.example/app/?source=pwa',
    name: 'Books',
    icons: [
      { src: 'https://books.example/static/icons/192.png', sizes: '192x192' },
      { src: 'https://books.example/static/icons/512.png', sizes: '512x512' },
      { src: 'https://books.example/static/icons/mask.png', sizes: '1024x1024', purpose: 'maskable' },
    ],
    color: '#223344',
    address: 'https://books.example/app/?source=pwa',
    scope: 'https://books.example/app/',
  })
  assert.equal(fromManifest({ scope: '/' }, 'https://x.example/m.json').scope, 'https://x.example/')
  assert.equal(fromManifest({}, 'https://x.example/dir/m.json').name, 'x.example')
})

test('an item is one entry\'s only: the one at its address, else the one whose scope is the most specific', () => {
  // Two views of one MCP server, and a pane: a scheme with no origin has no folder, so each owns its own address alone.
  const views: Entry[] = [
    { id: 't1', name: 'One', address: 'ui://srv/view#t1' },
    { id: 't2', name: 'Two', address: 'ui://srv/view#t2' },
    { id: 'pane', name: 'Appearance', address: 'desktop:appearance' },
  ]
  assert.equal(listedItem(views, { address: 'ui://srv/view#t2' }), views[1])
  assert.equal(listedItem(views, { address: 'ui://srv/other' }), undefined)
  assert.equal(listedItem(views, { address: 'desktop:appearance-anything' }), undefined)
  assert.equal(listedItem(views, { address: 'desktop:appearance?x=1' }), undefined)
  // A scope inside another's is the more specific, wherever it is listed.
  const nested: Entry[] = [
    { id: 'site', name: 'Site', address: 'https://x.test/' },
    { id: 'app', name: 'App', address: 'https://x.test/app/' },
  ]
  assert.equal(listedItem(nested, { address: 'https://x.test/app/page' }), nested[1])
  assert.equal(listedItem(nested, { address: 'https://x.test/about' }), nested[0])
  // Two entries in one folder: each has its own address, and what is at neither is the first's.
  const siblings: Entry[] = [
    { id: 'books', name: 'Books', address: 'https://x.test/books' },
    { id: 'goals', name: 'Goals', address: 'https://x.test/goals' },
  ]
  assert.equal(listedItem(siblings, { address: 'https://x.test/goals' }), siblings[1])
})

test("an icon of an app's own address brings its window forward; an icon of one of its items opens that item", () => {
  const listed: Entry[] = [
    // as databox's storageEntries lists a storage: everything in it is its
    { id: 'files:Home', name: 'Home', address: 'files:/Home', scope: 'files:/Home/', multiple: true },
    { id: 'notes', name: 'Notes', address: 'https://notes.test/' },
  ]
  const viewport = { w: 1000, h: 800 }
  const file = (name: string) => ({ address: `files:/Home/Desktop/${name}` })
  const open = { type: 'open', viewport } as const
  const home = { address: 'files:/Home' }
  assert.deepEqual(iconOpen(listed, [], { item: home }, viewport), { ...open, item: home, entry: 'files:Home', activate: true })
  assert.deepEqual(
    iconOpen(listed, [], { item: file('a.md') }, viewport),
    { ...open, item: file('a.md'), entry: 'files:Home', newWindow: true },
    'an item of an app with several windows opens in a window of its own',
  )
  const showingA: Open = { id: 'window:1', item: file('a.md'), entry: 'files:Home', minimised: false }
  assert.deepEqual(
    iconOpen(listed, [showingA], { item: file('a.md') }, viewport),
    { type: 'focus', id: 'window:1' },
    'a window already showing it comes forward',
  )
  assert.deepEqual(
    iconOpen(listed, [showingA], { item: file('b.md') }, viewport),
    { ...open, item: file('b.md'), entry: 'files:Home', newWindow: true },
    "another item of the app is another window, not the app's first one",
  )
  const page = { address: 'https://notes.test/page/2' }
  assert.deepEqual(
    iconOpen(listed, [], { item: page }, viewport),
    { ...open, item: page, entry: 'notes' },
    'an item of an app with one window: that window goes to it',
  )
  const other = { address: 'https://elsewhere.test/' }
  assert.deepEqual(iconOpen(listed, [], { item: other }, viewport), { ...open, item: other, activate: true }, 'no app: as before')
})

test("an icon's click, through the workspace: each file its own window, and an open file's window, minimised, comes back", () => {
  const listed: Entry[] = [{ id: 'files:Home', name: 'Home', address: 'files:/Home', scope: 'files:/Home/', multiple: true }]
  const viewport = { w: 1000, h: 800 }
  const file = (name: string) => ({ address: `files:/Home/Desktop/${name}` })
  const click = (ws: ReturnType<typeof emptyWorkspace>, name: string) => reduce(ws, iconOpen(listed, ws.windows, { item: file(name) }, viewport))
  let ws = click(click(emptyWorkspace('w0'), 'a.md'), 'b.md')
  assert.deepEqual(ws.windows.map((o) => o.item.address), [file('a.md').address, file('b.md').address])
  const a = ws.windows[0].id
  ws = reduce(ws, { type: 'minimise', id: a })
  ws = click(ws, 'a.md')
  assert.equal(ws.windows.length, 2, 'not opened again')
  const shown = ws.windows.find((o) => o.id === a)
  assert.equal(shown?.minimised, false, 'its window is back')
  assert.equal(ws.windows.at(-1)?.id, a, 'and in front')
})

test("an icon that keeps its entry opens as that entry, though another listed one's narrower scope holds its address", () => {
  const site = { id: 'site', name: 'Site', address: 'https://x.example/' }
  const docs = { id: 'docs', name: 'Docs', address: 'https://x.example/docs/' }
  const item = { address: 'https://x.example/docs/a' }
  const viewport = { w: 800, h: 600 }
  const opened = iconOpen([site, docs], [], { item, entry: 'site' }, viewport)
  assert.equal(opened.type === 'open' && opened.entry, 'site')
  const guessed = iconOpen([site, docs], [], { item }, viewport)
  assert.equal(guessed.type === 'open' && guessed.entry, 'docs') // no entry kept: the one owning its address
})

test("an icon of one entry brings forward a window of that entry at its address, not another entry's", () => {
  const site = { id: 'site', name: 'Site', address: 'https://x.example/' }
  const docs = { id: 'docs', name: 'Docs', address: 'https://x.example/docs/' }
  const item = { address: 'https://x.example/docs/a' }
  const box = { x: 0, y: 0, w: 400, h: 300 }
  const docsWindow = { id: 'window:1', item, entry: 'docs', minimised: false, box }
  const opened = iconOpen([site, docs], [docsWindow], { item, entry: 'site' }, { w: 800, h: 600 })
  assert.equal(opened.type, 'open')
  const siteWindow = { ...docsWindow, id: 'window:2', entry: 'site' }
  assert.deepEqual(iconOpen([site, docs], [docsWindow, siteWindow], { item, entry: 'site' }, { w: 800, h: 600 }), { type: 'focus', id: 'window:2' })
})

test("an icon of an entry alone opens at the entry's address as it is now; one with an item at the item's", () => {
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/new' }
  assert.deepEqual(ofIcon([notes], { entry: 'notes' }), { entry: 'notes', item: { address: 'https://notes.example/new' } })
  assert.deepEqual(ofIcon([notes], { item: { address: 'files:/a' } }), { item: { address: 'files:/a' } })
  assert.equal(ofIcon([], { entry: 'notes' }), undefined)
  assert.deepEqual([{ entry: 'notes' }, { entry: 'notes', item: { address: 'x' } }, { item: { address: 'x' } }].map((i) => isApp([notes], i)), [true, false, false])
})

test("an app's icon is one icon however it is written: by its entry alone, or with its entry's own address", () => {
  const listed: Entry[] = [{ id: 'notes', name: 'Notes', address: 'desktop:notes' }]
  const app = { kind: 'icon' as const, entry: 'notes' },
    written = { ...app, id: 'i', item: { address: 'desktop:notes' } },
    file = { ...app, id: 'f', item: { address: 'desktop:notes/plan' } }
  assert.equal(isThing(listed, written, app), true)
  assert.equal(isThing(listed, { ...app, id: 'j' }, written), true)
  assert.equal(isThing(listed, file, app), false)
  assert.equal(isThing(listed, file, { ...app, item: file.item }), true)
})

test("a shortcut's icon is named and drawn as the host gives it, is not the app itself, and is none once it is not offered", () => {
  const run = () => {}
  const notes: Entry = { id: 'notes', name: 'Notes', address: 'https://notes.test/', shortcuts: [{ id: 'new', name: 'New note', icon: 'new.png', address: 'https://notes.test/new' }, { id: 'sync', name: 'Sync', run }] }
  const icon = (shortcut: string) => ({ kind: 'icon' as const, id: shortcut, entry: 'notes', shortcut })
  assert.deepEqual(ofIcon([notes], icon('new')), { entry: 'notes', item: { address: 'https://notes.test/new', name: 'New note', icon: 'new.png' } })
  assert.equal(ofIcon([notes], icon('sync'))?.item.name, 'Sync')
  assert.equal(ofIcon([notes], icon('gone')), undefined)
  // Its own picture, else its app's: the app's letter and colour where that has no artwork.
  const tile = (id: string) => iconTile([notes], icon(id), ofIcon([notes], icon(id))!)
  assert.deepEqual([tile('new').name, tile('new').tile], ['New note', 'new.png'])
  assert.deepEqual([tile('sync').name, tile('sync').tile], ['Notes', undefined])
  // A glyph of its own is drawn on its app's colour, in place of the app's artwork.
  const drawn = [{ ...notes, color: 'gold', tile: 'notes.png', shortcuts: [{ id: 'new', name: 'New note', icon: 7, address: 'x:new' }] }]
  const glyph = iconTile(drawn, icon('new'), ofIcon(drawn, icon('new'))!)
  assert.deepEqual([glyph.color, glyph.icon, glyph.tile], ['gold', 7, undefined])
  assert.equal(isApp([notes], icon('new')), false)
  assert.equal(isThing([notes], icon('new'), { kind: 'icon', entry: 'notes', shortcut: 'new' }), true)
  assert.equal(isThing([notes], icon('new'), icon('sync')), false)
  assert.equal(isThing([notes], icon('new'), { kind: 'icon', entry: 'notes' }), false)
})

test("a shortcut's relative address is read from its app's, as a manifest's is; any other is as given", () => {
  const at = (app: string, address: string) =>
    ofIcon([{ id: 'a', name: 'A', address: app, shortcuts: [{ id: 's', name: 'S', address }] }], { entry: 'a', shortcut: 's' })!.item.address
  assert.equal(at('https://notes.test/app/', '/notes/new'), 'https://notes.test/notes/new')
  assert.equal(at('https://notes.test/app/', 'new?x=1'), 'https://notes.test/app/new?x=1')
  assert.equal(at('https://notes.test/app/', 'desktop:new'), 'desktop:new')
  assert.equal(at('desktop:notes', '/new'), '/new')
})

test('a file saved with no entry is the one saved with the entry that owns it', () => {
  const listed: Entry[] = [{ id: 'files:Home', name: 'Home', address: 'files:/Home', scope: 'files:/Home/' }]
  const file = { kind: 'icon' as const, id: 'i', item: { address: 'files:/Home/a.txt', name: 'a.txt' } }
  assert.equal(isThing(listed, file, { ...file, entry: 'files:Home' }), true)
  assert.equal(isThing(listed, { ...file, entry: 'files:Home' }, file), true)
  assert.equal(isThing(listed, file, { ...file, entry: 'other' }), false)
  // A link at the app's own address is the app itself.
  const link = { kind: 'icon' as const, id: 'l', item: { address: 'files:/Home' } }
  assert.equal(isThing(listed, link, { kind: 'icon', entry: 'files:Home' }), true)
  assert.equal(isThing(listed, { kind: 'icon', id: 'a', entry: 'files:Home' }, link), true)
})

test("a link to an app's own address under its own name or picture is another thing than the app, and opens it still", () => {
  const listed: Entry[] = [{ id: 'notes', name: 'Notes', address: 'desktop:notes' }]
  const app = { kind: 'icon' as const, id: 'n', entry: 'notes' }
  const link = (more: object, entry?: string) => ({ kind: 'icon' as const, id: 'l', ...(entry && { entry }), item: { address: 'desktop:notes', ...more } })
  for (const own of [link({ name: 'Mine' }), link({ name: 'Mine' }, 'notes'), link({ icon: 'mine.png' }, 'notes')]) {
    assert.equal(isThing(listed, own, app), false)
    assert.equal(isThing(listed, app, own), false)
    assert.equal(isThing(listed, { ...own, id: 'again' }, own), true)
  }
  assert.equal(isApp(listed, link({ name: 'Mine' }, 'notes')), true)
  // Under the app's own name it is the app.
  assert.equal(isThing(listed, link({ name: 'Notes' }), app), true)
})
