import { expect, test } from 'vitest'
import { geometryOf, shellNamed, shells, withOwn } from './shell.ts'
import { view } from './view.ts'
import { reorder, resolveColumns, type Card } from './core/index.ts'
import { createDesktopStore, keyAt } from './store.ts'
import { registerTools } from './tools.ts'
import { presets } from './wallpaper.ts'

type Tool = { name: string; execute(a: object): string | Promise<string> }

test('each tool changes the store as the same click does, and is gone when the signal aborts', async () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, {
    modelContext: {
      registerTool(tool: Tool, { signal }: { signal: AbortSignal }) {
        tools.set(tool.name, tool)
        signal.addEventListener('abort', () => tools.delete(tool.name))
      },
    },
  })
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [] }] } })
  store.getState().setListed([notes])
  const registration = new AbortController()
  const amber = { name: 'amber', title: 'Amber', skin: { '--primary': 'orange', '--accent': 'gold' } }
  const seal = { name: 'seal', title: 'Seal', background: 'navy' }
  registerTools(
    store,
    { shells: () => withOwn(shells, store.getState().doc.shells), ownShells: true, themes: () => [amber], wallpapers: () => [seal, presets.find((w) => w.name === 'dawn')!] },
    registration.signal,
  )
  const run = (name: string, a: object = {}) => tools.get(name)!.execute(a)
  const open = (n: number) => store.getState().doc.workspaces[n]?.windows ?? []

  expect(await run('open_app', { app: 'notes' })).toMatch(/^- Notes, a window \(id [^)]+\), in front$/m)
  expect(open(0)).toHaveLength(1)
  // With arguments a new window is opened, and they are its saved state.
  await run('open_app', { app: 'notes', arguments: { month: 'May' } })
  expect(open(0).map((o) => o.state)).toEqual([undefined, { arguments: { month: 'May' } }])
  // Snapped to a half as a drag to that side does: the edge command's halves, the window in its half.
  run('snap_window', { side: 'left' })
  expect(store.getState().doc.workspaces[0].arrangement?.map((c) => c.rows.map((r) => r.window))).toEqual([[open(0).at(-1)!.id], [undefined]])
  run('close_window')
  await expect(run('open_app', { app: 'Mail' })).rejects.toThrow('No app is named "Mail"')

  run('move_window_to_workspace', { workspace: 2 })
  expect(open(0)).toHaveLength(0)
  expect(open(1)).toHaveLength(1)
  run('switch_workspace', { workspace: 2 })
  expect(store.getState().shown).toBe(1)
  expect(() => run('switch_workspace', { workspace: 3 })).toThrow('workspace is from 1 to 2')

  // The wallpapers are the host's: one it lists is chosen by name, any other refused.
  expect(run('list_windows')).toContain('Wallpapers: seal, dawn.')
  run('set_wallpaper', { wallpaper: 'dawn' })
  expect(store.getState().doc.skin.wallpaper).toBe('dawn')
  expect(() => run('set_wallpaper', { wallpaper: 'ink' })).toThrow('wallpaper is one of seal, dawn')
  // A theme replaces the last one's tokens and keeps the rest.
  run('set_theme', { skin: { '--ring': 'red' } })
  run('set_theme', { theme: 'amber', skin: { '--radius': '0rem' } })
  expect(store.getState().doc.skin).toEqual({ wallpaper: 'dawn', ...amber.skin, theme: 'amber', '--radius': '0rem' })
  // A shell of the user's own is kept in the document and drawn; one that breaks the schema is refused with its faults.
  const mine = { ...shells[0], name: 'mine', title: 'Mine', style: { '--bar-h': '44px' }, suggests: { mode: 'dark' } }
  expect(() => run('add_shell', { shell: { ...mine, style: { '--bar-h': 'tall' } } })).toThrow('That is no shell')
  expect(() => run('add_shell', { shell: { ...mine, name: shells[0].name } })).toThrow("one of the desktop's own")
  expect(run('add_shell', { shell: mine })).toContain('shell mine')
  expect(store.getState().doc.shells).toEqual([mine])
  // A shell is the whole desktop's: the skin names it, and no workspace has one of its own.
  expect(store.getState().doc.skin.shell).toBe('mine')
  expect(store.getState().doc.workspaces.every((w) => !('shell' in w))).toBe(true)
  run('set_shell', { shell: shells[1].name })
  expect(store.getState().doc.skin.shell).toBe(shells[1].name)
  // The host names a sidebar's app; no tool moves an app in or out, opens one or closes one.
  store.getState().setSidebars({ right: { address: notes.address } })
  expect(run('list_windows')).toContain('Right sidebar: Notes.')
  expect([...tools.keys()].filter((name) => name.includes('sidebar'))).toEqual([])
  // The app is the host's: the document keeps only what is the user's of the side.
  store.getState().setDocument((d) => ({ ...d, sidebars: { right: { width: 400 } } }))
  expect(store.getState().sidebars.right).toEqual({ item: { address: notes.address }, width: 400 })
  store.getState().setSidebars({})
  expect(store.getState().sidebars).toEqual({})
  run('close_window')
  expect(open(1)).toHaveLength(0)
  expect(() => run('close_window')).toThrow('Nothing of that is open')

  // Two entries in one folder are two apps: each tool works on its own app's window.
  const pair = [
    { id: 'books', name: 'Books', address: 'https://x.example/books' },
    { id: 'goals', name: 'Goals', address: 'https://x.example/goals' },
  ]
  const both = new AbortController()
  registration.abort()
  store.getState().setListed(pair)
  registerTools(store, { shells: () => shells, wallpapers: () => presets }, both.signal)
  await run('open_app', { app: 'books' })
  await run('open_app', { app: 'goals' })
  expect(open(1).map((o) => o.item.address)).toEqual(pair.map((l) => l.address))
  // What is opened by its address alone is captured by the entry that owns it, as a link is by an installed app.
  store.getState().dispatch(keyAt(store.getState(), 1), { type: 'open', item: { address: pair[1].address }, activate: true, viewport: { w: 800, h: 600 } })
  expect(open(1).map((o) => o.entry)).toEqual(['books', 'goals'])
  run('close_window', { app: 'books' })
  expect(open(1).map((o) => o.item.address)).toEqual([pair[1].address])
  both.abort()
  expect(tools.size).toBe(0)
})

test("open_app for the app a sidebar shows says it showed the sidebar, and opens no window", async () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (tool: Tool) => tools.set(tool.name, tool) } })
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w2', home: [], windows: [] }] } })
  // As <Desktop> sets them from the host's entries.
  store.getState().setListed([notes])
  store.getState().setSidebars({ right: { address: notes.address } })
  registerTools(store, { shells: () => shells, ownShells: true, themes: () => [], wallpapers: () => presets }, new AbortController().signal)
  expect(await tools.get('open_app')!.execute({ app: 'notes' })).toContain('Showed Notes in its sidebar.')
  expect(store.getState().doc.workspaces[0].windows).toHaveLength(0)
  // A card of it on the workspace is no window: the sidebar is still what was shown.
  await tools.get('open_app')!.execute({ app: 'notes', card: true })
  expect(await tools.get('open_app')!.execute({ app: 'notes' })).toContain('Showed Notes in its sidebar.')
})

test("open_app's arguments are the saved state of what it opened, not of the window in front", async () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (tool: Tool) => tools.set(tool.name, tool) } })
  const a = { id: 'a', name: 'A', address: 'https://a.example/' },
    b = { id: 'b', name: 'B', address: 'https://b.example/' }
  const drafted = { id: 'x', item: { address: a.address }, entry: 'a', minimised: false, state: { draft: 'kept' } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], windows: [drafted] }] }, entries: [a, b] })
  registerTools(store, { shells: () => shells, wallpapers: () => presets }, new AbortController().signal)
  await tools.get('open_app')!.execute({ app: 'b', card: true, arguments: { q: 1 } })
  const { windows, home } = store.getState().doc.workspaces[0]
  expect(windows.find((o) => o.id === 'x')?.state).toEqual({ draft: 'kept' })
  expect(home).toMatchObject([{ kind: 'card', entry: 'b' }])
  expect((home[0] as Card).state).toEqual({ arguments: { q: 1 } })
})

test("open_app's arguments go to the card the store chose, though another of the same app and address is there", async () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (tool: Tool) => tools.set(tool.name, tool) } })
  const b = { id: 'b', name: 'B', address: 'https://b.example/' }
  const card = (id: string) => ({ kind: 'card' as const, id, item: { address: b.address }, entry: 'b' })
  const win = { id: 'w1', item: { address: 'https://a.example/' }, minimised: false }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [card('c1'), card('c2')], windows: [win] }] }, entries: [b] })
  registerTools(store, { shells: () => shells, wallpapers: () => presets }, new AbortController().signal)
  await tools.get('open_app')!.execute({ app: 'b', card: true, arguments: { q: 1 } })
  const [first, second] = store.getState().doc.workspaces[0].home as Card[]
  expect([first.id, first.state]).toEqual(['c1', { arguments: { q: 1 } }])
  expect(second.state).toBeUndefined()
})

test('a tool says what it did, or throws: one that changed nothing, is not allowed, or names no window', async () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (tool: Tool) => tools.set(tool.name, tool) } })
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w3', home: [], windows: [] }] }, entries: [notes] })
  registerTools(store, { shells: () => shells, wallpapers: () => presets }, new AbortController().signal)
  const run = (name: string, a: object = {}) => tools.get(name)!.execute(a)
  // A card alone on the workspace is no window: minimise, zoom and focus with no app named do nothing to it.
  await run('open_app', { app: 'notes', card: true })
  expect(() => run('minimize_window')).toThrow('Nothing of that is open')
  expect(run('list_windows')).toMatch(/- Notes, a card \(id [^)]+\)/)
  // It is closed as a window is, by its id or its app's name.
  run('close_window', { app: 'notes' })
  expect(store.getState().doc.workspaces[0].home).toEqual([])
  // Minimised already: nothing changed, and it says so.
  await run('open_app', { app: 'notes' })
  run('minimize_window', { app: 'notes' })
  expect(() => run('minimize_window', { app: 'notes' })).toThrow('changed nothing')
  // No overview is drawn on a phone: it is not shown, and the tool says so.
  store.getState().setNarrow(true)
  expect(() => run('show_overview')).toThrow('phone')
  expect(store.getState().overview).toBe(false)
})

test('a window is addressed by the id list_windows gives, though another of the same app is in front', async () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (tool: Tool) => tools.set(tool.name, tool) } })
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
  const win = (id: string) => ({ id, item: { address: notes.address }, entry: 'notes', minimised: false, box: { x: 0, y: 0, w: 400, h: 300 } })
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], windows: [win('first'), win('second')] }] }, entries: [notes] })
  registerTools(store, { shells: () => shells, wallpapers: () => presets }, new AbortController().signal)
  const listed = await tools.get('list_windows')!.execute({})
  expect(listed).toContain('- Notes, a window (id first)')
  expect(listed).toContain('- Notes, a window (id second), in front')
  await tools.get('close_window')!.execute({ id: 'first' })
  expect(store.getState().doc.workspaces[0].windows.map((o) => o.id)).toEqual(['second'])
  expect(() => tools.get('close_window')!.execute({ id: 'first' })).toThrow('Nothing of that is open')
})

test("open_app with arguments runs the host's call and opens the window with its result, in one change", async () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (tool: Tool) => tools.set(tool.name, tool) } })
  const weather = { id: 'weather', name: 'Weather', address: 'mcp://weather' }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], windows: [] }] }, entries: [weather] })
  const calls: unknown[] = []
  const call = async (app: string, args: Record<string, unknown>) => (
    calls.push([app, args]), { address: weather.address, name: 'Weather', result: { content: [{ type: 'text', text: 'sunny' }] } }
  )
  registerTools(store, { shells: () => shells, wallpapers: () => presets, call }, new AbortController().signal)
  const docs: unknown[] = []
  store.subscribe((s, was) => s.doc !== was.doc && docs.push(s.doc))
  await tools.get('open_app')!.execute({ app: 'weather', arguments: { city: 'Oslo' } })
  expect(calls).toEqual([['weather', { city: 'Oslo' }]])
  expect(docs).toHaveLength(1)
  expect(store.getState().doc.workspaces[0].windows[0].state).toEqual({ arguments: { city: 'Oslo' }, result: { content: [{ type: 'text', text: 'sunny' }] } })
})

test('a registration ended by its signal is no error; any other failure is reported', async () => {
  const errors: unknown[] = []
  const was = console.error
  console.error = (e: unknown) => errors.push(e)
  try {
    const failure = new Error('refused')
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    let n = 0
    Object.assign(document, { modelContext: { registerTool: () => Promise.reject(n++ ? abort : failure) } })
    const store = createDesktopStore()
    registerTools(store, { shells: () => shells, wallpapers: () => presets }, new AbortController().signal)
    await new Promise((r) => setTimeout(r))
    expect(errors).toEqual([failure])
  } finally {
    console.error = was
  }
})

// The tools registered on a store of the entries given, with the host's call.
const registered = (entries: object[], call?: Parameters<typeof registerTools>[1]['call'], doc?: object) => {
  const tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (tool: Tool) => tools.set(tool.name, tool) } })
  const store = createDesktopStore({ fallback: (doc ?? { skin: {}, workspaces: [{ id: 'w', home: [], windows: [] }] }) as never, entries: entries as never })
  registerTools(store, { shells: () => shells, wallpapers: () => presets, call }, new AbortController().signal)
  return { store, run: (name: string, a: object = {}) => tools.get(name)!.execute(a) }
}

test('open_app opens the view of a tool with side effects that no entry lists, by its name, with the result the host ran it for', async () => {
  const call = (app: string, args: Record<string, unknown>) =>
    app === 'book_visit'
      ? Promise.resolve({ address: 'ui://clinic#book_visit', name: 'Book visit', result: { content: [{ type: 'text', text: `booked ${args.day}` }] } })
      : undefined
  const { store, run } = registered([], call)
  await run('open_app', { app: 'book_visit', arguments: { day: 'Monday' } })
  const o = store.getState().doc.workspaces[0].windows[0]
  expect(o.item.address).toBe('ui://clinic#book_visit')
  expect(o.state).toEqual({ arguments: { day: 'Monday' }, result: { content: [{ type: 'text', text: 'booked Monday' }] } })
  await expect(run('open_app', { app: 'nothing', arguments: {} })).rejects.toThrow('No app is named "nothing"')
})

test('open_app opens where the agent asked, though the user turns to another workspace while the tool runs', async () => {
  const weather = { id: 'weather', name: 'Weather', address: 'mcp://weather' }
  let answer!: (r: object) => void
  const call = () => new Promise<{ address: string; name: string; result: unknown }>((ok) => (answer = (result) => ok({ address: weather.address, name: 'Weather', result })))
  const doc = { skin: {}, workspaces: [{ id: 'a', home: [], windows: [] }, { id: 'b', home: [], windows: [] }] }
  const { store, run } = registered([weather], call, doc)
  const done = run('open_app', { app: 'weather', arguments: { city: 'Oslo' } })
  store.getState().show(1)
  answer({ content: [] })
  await done
  expect(store.getState().doc.workspaces.map((w) => w.windows.length)).toEqual([1, 0])
})

test('snap_window to the other half after one window is snapped puts the second there, as the keys do', async () => {
  const a = { id: 'a', name: 'A', address: 'https://a.example/' },
    b = { id: 'b', name: 'B', address: 'https://b.example/' }
  const { store, run } = registered([a, b])
  await run('open_app', { app: 'a' })
  await run('open_app', { app: 'b' })
  const [ida, idb] = store.getState().doc.workspaces[0].windows.map((o) => o.id)
  run('snap_window', { id: ida, side: 'left' })
  run('snap_window', { id: idb, side: 'right' })
  expect(store.getState().doc.workspaces[0].arrangement?.map((c) => c.rows.map((r) => r.window))).toEqual([[ida], [idb]])
})

test('on a phone, open_app and focus_window show the window full screen, as a tap does', async () => {
  const a = { id: 'a', name: 'A', address: 'https://a.example/' },
    b = { id: 'b', name: 'B', address: 'https://b.example/' }
  const { store, run } = registered([a, b])
  store.getState().setNarrow(true)
  await run('open_app', { app: 'a' })
  const ida = store.getState().doc.workspaces[0].windows[0].id
  expect(store.getState().full?.windowId).toBe(ida)
  await run('open_app', { app: 'b' })
  expect(store.getState().full?.windowId).not.toBe(ida)
  run('focus_window', { id: ida })
  expect(store.getState().full?.windowId).toBe(ida)
})


test('a window no entry lists is found by the name list_windows shows for it', async () => {
  const call = () => Promise.resolve({ address: 'ui://clinic#book_visit', name: 'book_visit', result: { content: [] } })
  const { store, run } = registered([], call)
  await run('open_app', { app: 'book_visit', arguments: { day: 'Monday' } })
  await run('open_app', { app: 'book_visit', arguments: { day: 'Tuesday' } })
  const [first] = store.getState().doc.workspaces[0].windows.map((o) => o.id)
  expect(await run('list_windows')).toContain('- book_visit, a window')
  // Its last window, as for a listed app.
  run('close_window', { app: 'book_visit' })
  expect(store.getState().doc.workspaces[0].windows.map((o) => o.id)).toEqual([first])
  expect(run('focus_window', { app: 'Book_Visit' })).toContain('Brought to the front: book_visit.')
  expect(() => run('close_window', { app: 'nothing' })).toThrow('No app is named "nothing"')
})

test('open_app asked on the blank page past the last opens on the workspace made there while the tool ran, not on another', async () => {
  const weather = { id: 'weather', name: 'Weather', address: 'mcp://weather' },
    notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
  let answer!: () => void
  const call = () => new Promise<{ address: string; name: string; result: unknown }>((ok) => (answer = () => ok({ address: weather.address, name: 'Weather', result: { content: [] } })))
  const { store, run } = registered([weather, notes], call)
  store.getState().show(1)
  const done = run('open_app', { app: 'weather', arguments: { city: 'Oslo' } })
  // The user opens an app on that same blank page, which makes it a workspace.
  store.getState().dispatch(keyAt(store.getState(), 1), { type: 'open', item: { address: notes.address }, activate: true, viewport: { w: 800, h: 600 } })
  answer()
  await done
  expect(store.getState().doc.workspaces.map((w) => w.windows.map((o) => o.entry))).toEqual([[], ['notes', 'weather']])
})

test('open_app asked on the blank page follows the workspace made there, though it is then moved before another', async () => {
  const weather = { id: 'weather', name: 'Weather', address: 'mcp://weather' },
    notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
  let answer!: () => void
  const call = () => new Promise<{ address: string; name: string; result: unknown }>((ok) => (answer = () => ok({ address: weather.address, name: 'Weather', result: { content: [] } })))
  const { store, run } = registered([weather, notes], call, { skin: {}, workspaces: [{ id: 'a', home: [], windows: [] }] })
  store.getState().show(1)
  const done = run('open_app', { app: 'weather', arguments: { city: 'Oslo' } })
  store.getState().dispatch(store.getState().next.id, { type: 'open', item: { address: notes.address }, activate: true, viewport: { w: 800, h: 600 } })
  store.getState().setDocument((d) => reorder(d, 1, 0))
  answer()
  await done
  expect(store.getState().doc.workspaces.map((w) => w.windows.map((o) => o.entry))).toEqual([['notes', 'weather'], []])
})

test("open_app's latest call on a card wins, though an earlier one answers last", async () => {
  const weather = { id: 'weather', name: 'Weather', address: 'mcp://weather' }
  const answers = new Map<string, () => void>()
  const result = (city: string) => ({ content: [{ type: 'text', text: city }] })
  // The host's call runs the tool of its entry's id alone.
  const call = (app: string, args: Record<string, unknown>) =>
    app === weather.id
      ? new Promise<{ address: string; name: string; result: unknown }>((ok) =>
          answers.set(args.city as string, () => ok({ address: weather.address, name: 'Weather', result: result(args.city as string) })),
        )
      : undefined
  const { store, run } = registered([weather], call)
  const boston = run('open_app', { app: 'weather', card: true, arguments: { city: 'Boston' } })
  const oslo = run('open_app', { app: 'Weather', card: true, arguments: { city: 'Oslo' } })
  answers.get('Oslo')!()
  await oslo
  answers.get('Boston')!()
  await expect(boston).rejects.toThrow('A later open_app of Weather')
  expect(store.getState().doc.workspaces[0].home.map((o) => (o as Card).state)).toEqual([{ arguments: { city: 'Oslo' }, result: result('Oslo') }])
})

test("open_app runs the tool of the exact name it is given before an app listed under that title", async () => {
  const weather = { id: 'ui://x#weather', name: 'Overview', address: 'ui://x#weather' }
  const calls: string[] = []
  const call = (app: string) =>
    app === 'Overview' || app === weather.id
      ? (calls.push(app), Promise.resolve({ address: `ui://x#${app === 'Overview' ? 'Overview' : 'weather'}`, name: app, result: { content: [] } }))
      : undefined
  const { store, run } = registered([weather], call)
  await run('open_app', { app: 'Overview', arguments: { date: 'today' } })
  expect(calls).toEqual(['Overview'])
  expect(store.getState().doc.workspaces[0].windows.map((o) => o.item.address)).toEqual(['ui://x#Overview'])
})

test("an app's exact id is found before another app's name that equals it", async () => {
  const first = { id: 'first', name: 'Second', address: 'https://first.example/' },
    second = { id: 'second', name: 'Other', address: 'https://second.example/' }
  const { store, run } = registered([first, second])
  await run('open_app', { app: 'second' })
  expect(store.getState().doc.workspaces[0].windows.map((o) => o.entry)).toEqual(['second'])
})

test('a name finds the open window list_windows shows under it, though an app not open is listed under it too', async () => {
  const report = { id: 'report', name: 'Report', address: 'https://report.example/' }
  const call = (app: string) => (app === 'monthly' ? Promise.resolve({ address: 'ui://x#monthly', name: 'Report', result: { content: [] } }) : undefined)
  const { run } = registered([report], call)
  await run('open_app', { app: 'monthly', arguments: { month: 'May' } })
  expect(await run('list_windows')).toContain('- Report, a window')
  expect(run('focus_window', { app: 'Report' })).toContain('Brought to the front: Report.')
})

test('on a phone, a window open_app opens after the user turned to another workspace is not shown over it', async () => {
  const weather = { id: 'weather', name: 'Weather', address: 'mcp://weather' }
  let answer!: () => void
  const call = () => new Promise<{ address: string; name: string; result: unknown }>((ok) => (answer = () => ok({ address: weather.address, name: 'Weather', result: { content: [] } })))
  const doc = { skin: {}, workspaces: [{ id: 'a', home: [], windows: [] }, { id: 'b', home: [], windows: [] }] }
  const { store, run } = registered([weather], call, doc)
  store.getState().setNarrow(true)
  const done = run('open_app', { app: 'weather', arguments: { city: 'Oslo' } })
  store.getState().show(1)
  answer()
  await done
  expect(store.getState().doc.workspaces[0].windows).toHaveLength(1)
  expect(store.getState().full).toBeUndefined()
})

test('snap_window in a layout keeps the window in its row, as Ctrl+Alt with an arrow does', async () => {
  const win = (id: string) => ({ id, item: { address: `https://${id}.example/` }, minimised: false, box: { x: 0, y: 0, w: 400, h: 300 } })
  const arrangement = [
    { rows: [{ id: 'pa', window: 'A' }, { id: 'pb', window: 'B' }] },
    { rows: [{ id: 'pc', window: 'C' }, { id: 'pd', window: 'D' }] },
  ]
  const doc = { skin: {}, workspaces: [{ id: 'w', home: [], windows: ['A', 'B', 'C', 'D'].map(win), arrangement }] }
  const { store, run } = registered([], undefined, doc)
  run('snap_window', { id: 'B', side: 'right' })
  expect(store.getState().doc.workspaces[0].arrangement?.map((c) => c.rows.map((r) => r.window))).toEqual([['A', 'D'], ['C', 'B']])
})

test('snap_window in the automatic arrangement does what Ctrl+Alt with an arrow does: swaps with the window beside it', async () => {
  const was = { w: view.w, h: view.h }
  Object.assign(view, { w: 1600, h: 900 })
  try {
    const win = (id: string) => ({ id, item: { address: `https://${id}.example/` }, minimised: false, box: { x: 0, y: 0, w: 400, h: 300 } })
    const doc = { skin: { shell: 'island' }, workspaces: [{ id: 'w', home: [], windows: ['A', 'B', 'C', 'D'].map(win), order: ['A', 'B', 'C', 'D'] }] }
    const { store, run } = registered([], undefined, doc)
    const geometry = geometryOf(shellNamed(shells, { shell: 'island' }))
    const columns = () => resolveColumns(store.getState().doc.workspaces[0], geometry.area, geometry.gap, true)?.map((c) => c.rows.map((r) => r.window))
    expect(columns()).toEqual([['A', 'B'], ['C', 'D']])
    run('snap_window', { id: 'A', side: 'right' })
    expect(store.getState().doc.workspaces[0].arrangement).toBeUndefined()
    expect(columns()).toEqual([['C', 'B'], ['A', 'D']])
  } finally {
    Object.assign(view, was)
  }
})

const withTools = () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, {
    modelContext: {
      registerTool(tool: Tool, { signal }: { signal: AbortSignal }) {
        tools.set(tool.name, tool)
        signal.addEventListener('abort', () => tools.delete(tool.name))
      },
    },
  })
  return tools
}

test('two apps opened at once from the blank page land on the one workspace made there', async () => {
  const tools = withTools()
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' },
    calendar = { id: 'calendar', name: 'Calendar', address: 'https://calendar.example/' }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [] }] } })
  store.getState().setListed([notes, calendar])
  store.getState().show(1)
  const registration = new AbortController()
  registerTools(store, { shells: () => shells, wallpapers: () => presets }, registration.signal)
  await Promise.all([tools.get('open_app')!.execute({ app: 'notes' }), tools.get('open_app')!.execute({ app: 'calendar' })])
  expect(store.getState().doc.workspaces.map((w) => w.windows.map((o) => o.entry))).toEqual([[], ['notes', 'calendar']])
  registration.abort()
})

test("an app's listed name finds its window though the window is a shortcut with a name of its own", async () => {
  const tools = withTools()
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' },
    calendar = { id: 'calendar', name: 'Calendar', address: 'https://calendar.example/' }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [] }] } })
  store.getState().setListed([notes, calendar])
  const registration = new AbortController()
  registerTools(store, { shells: () => shells, wallpapers: () => presets }, registration.signal)
  // A shortcut of Notes to one of its documents, named for it.
  store.getState().dispatch(keyAt(store.getState(), 0), {
    type: 'open',
    item: { address: 'https://notes.example/shopping', name: 'Shopping list' },
    entry: 'notes',
    viewport: { w: 1280, h: 800 },
  })
  const id = store.getState().doc.workspaces[0].windows[0].id
  await tools.get('open_app')!.execute({ app: 'calendar' })
  await tools.get('focus_window')!.execute({ app: 'Notes' })
  expect(store.getState().doc.workspaces[0].windows.at(-1)?.id).toBe(id)
  registration.abort()
})

test("open_app records the window of a tool it ran as the entry of the tool's view, not a native app whose id is the tool's name", async () => {
  const notes = { id: 'show_weather', name: 'Notes', address: 'https://notes.example/' }
  const call = (app: string) =>
    app === 'show_weather' ? Promise.resolve({ address: 'ui://x#show_weather', name: 'Weather', result: { content: [] } }) : undefined
  const { store, run } = registered([notes], call)
  await run('open_app', { app: 'show_weather', arguments: { city: 'Oslo' } })
  const [o] = store.getState().doc.workspaces[0].windows
  expect([o.item.address, o.entry]).toEqual(['ui://x#show_weather', undefined])
})

// A host's call of one view's tool, by its name or its view's address, answered when the test says.
const weatherView = () => {
  const answers = new Map<string, () => void>()
  const result = (city: string) => ({ content: [{ type: 'text', text: city }] })
  const call = (app: string, args: Record<string, unknown>) =>
    app === 'show' || app === 'ui://x#show'
      ? new Promise<{ address: string; name: string; result: unknown }>((ok) =>
          answers.set(args.city as string, () => ok({ address: 'ui://x#show', name: 'Weather', result: result(args.city as string) })),
        )
      : undefined
  return { answers, result, call, entry: { id: 'ui://x#show', name: 'Weather', address: 'ui://x#show' } }
}

test("open_app's latest call on a card wins, though the two calls spell the app differently", async () => {
  const { answers, result, call, entry } = weatherView()
  const { store, run } = registered([entry], call)
  const boston = run('open_app', { app: 'show', card: true, arguments: { city: 'Boston' } })
  const oslo = run('open_app', { app: 'Weather', card: true, arguments: { city: 'Oslo' } })
  answers.get('Oslo')!()
  await oslo
  answers.get('Boston')!()
  await expect(boston).rejects.toThrow('A later open_app of Weather')
  expect(store.getState().doc.workspaces[0].home.map((o) => (o as Card).state)).toEqual([{ arguments: { city: 'Oslo' }, result: result('Oslo') }])
})

test("open_app's latest call on a card wins, though <Desktop> registered the tools again between the two", async () => {
  const { answers, result, call, entry } = weatherView()
  const first = registered([entry], call)
  const store = first.store,
    tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (tool: Tool) => tools.set(tool.name, tool) } })
  registerTools(store, { shells: () => shells, wallpapers: () => presets, call }, new AbortController().signal)
  const boston = first.run('open_app', { app: 'Weather', card: true, arguments: { city: 'Boston' } })
  const oslo = tools.get('open_app')!.execute({ app: 'Weather', card: true, arguments: { city: 'Oslo' } })
  answers.get('Oslo')!()
  await oslo
  answers.get('Boston')!()
  await expect(boston).rejects.toThrow('A later open_app of Weather')
  expect(store.getState().doc.workspaces[0].home.map((o) => (o as Card).state)).toEqual([{ arguments: { city: 'Oslo' }, result: result('Oslo') }])
})

test('icons are listed, grouped, moved, renamed, taken apart and removed by their ids, as the drags do; a change of nothing is an error', async () => {
  const tools = new Map<string, Tool>()
  Object.assign(document, { modelContext: { registerTool: (t: Tool) => void tools.set(t.name, t) } })
  const listed = ['Notes', 'Chat', 'Books'].map((name) => ({ id: name.toLowerCase(), name, address: `desktop:${name}`, ...(name === 'Books' && { shortcuts: [{ id: 'new', name: 'New book', address: 'desktop:Books?new' }] }) }))
  const icon = (entry: string) => ({ kind: 'icon' as const, id: `i-${entry}`, entry })
  const hidden = icon('hidden')
  const store = createDesktopStore({
    fallback: { skin: {}, dock: [icon('books')], workspaces: [{ id: 'w1', windows: [], home: [icon('notes'), icon('chat'), hidden] }] },
    entries: listed,
  })
  let folders = true
  registerTools(store, { shells: () => shells, wallpapers: () => [], folders: () => folders }, new AbortController().signal)
  const run = async (name: string, a: object = {}) => tools.get(name)!.execute(a)
  const home = () => store.getState().doc.workspaces[0].home
  const inDock = () => store.getState().doc.dock!.map((t) => t.id)

  const all = await run('list_home')
  expect(all).toContain('Home:\n- Notes, an icon (id i-notes)\n- Chat, an icon (id i-chat)\nDock:\n- Books, an icon (id i-books)')
  expect(all).not.toContain('hidden')
  expect(await run('group_icons', { id: 'i-notes', onto: 'i-chat', name: 'Work' })).toMatch(/^Grouped Notes with Chat\.[^]*- Work, a folder \(id [^)]+\)\n  - Chat, an icon[^]*  - Notes/)
  const folder = home().find((t) => t.kind === 'folder')!.id
  await run('move_icon', { id: 'i-books', to: folder, before: 'i-notes' })
  expect(home().find((t) => t.id === folder)).toMatchObject({ icons: [icon('chat'), icon('books'), icon('notes')] })
  await run('rename_folder', { id: folder, name: 'Reading' })
  await run('move_icon', { id: folder, to: 'dock' })
  expect(inDock()).toEqual([folder])
  await run('ungroup_folder', { id: folder })
  expect(inDock()).toEqual(['i-chat', 'i-books', 'i-notes'])
  await run('move_icon', { id: 'i-notes', to: 'home', workspace: 2 })
  expect(store.getState().doc.workspaces[1].home.map((t) => t.id)).toEqual(['i-notes'])
  expect(await run('remove_icon', { id: 'i-chat' })).toContain('Removed Chat from the dock.')

  await expect(run('move_icon', { id: 'i-books', to: 'dock' })).rejects.toThrow('changed nothing')
  await expect(run('move_icon', { id: 'i-books', to: 'dock', before: 'i-notes' })).rejects.toThrow('the dock has no "i-notes"')
  store.getState().home({ type: 'add', to: { workspace: 'w1' }, thing: { kind: 'icon', id: 'again', entry: 'books' } })
  await expect(run('move_icon', { id: 'again', to: 'dock' })).rejects.toThrow('Books is in the dock already')
  // A shortcut's icon is that shortcut's, not its app's.
  for (const [id, to] of [['s1', { dock: true }], ['s2', { workspace: 'w1' }]] as const)
    store.getState().home({ type: 'add', to, thing: { kind: 'icon', id, entry: 'books', shortcut: 'new' } })
  await expect(run('move_icon', { id: 's2', to: 'dock' })).rejects.toThrow('in the dock already')
  await run('remove_icon', { id: 's1' })
  await run('move_icon', { id: 's2', to: 'dock' })
  expect(inDock()).toContain('s2')
  await expect(run('remove_icon', { id: 'i-hidden' })).rejects.toThrow('No icon has the id')
  await expect(run('ungroup_folder', { id: 'i-books' })).rejects.toThrow('No folder has the id')
  folders = false
  await expect(run('group_icons', { id: 'i-books', onto: 'i-notes' })).rejects.toThrow('no folders')
  store.getState().home({ type: 'group', icon: 'again', onto: 'i-books', folder: 'f' })
  await expect(run('move_icon', { id: 'i-notes', to: 'f' })).rejects.toThrow('no folders')
})
