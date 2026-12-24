import { act, render } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Desktop } from './desktop.tsx'
import { shells } from './shell.ts'
import { createDesktopStore } from './store.ts'
import { presets } from './wallpaper.ts'

vi.mock('./chrome.tsx', () => ({ Chrome: () => null }))
const entered = vi.hoisted(() => vi.fn())
// happy-dom rejects a cancelled animation's promise; reduced motion runs none (as phone.test.tsx does).
vi.mock('./animate.ts', async (real) => ({ ...(await real<typeof import('./animate.ts')>()), enter: entered, reduced: () => true }))

test("a skin cannot set the desktop's own property: the sidebars' room", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const store = createDesktopStore({ fallback: {
    skin: { '--sidebar-left': '900px' },
    workspaces: [{ id: 'w1', home: [], open: [] }],
  } })
  store.getState().setListed([])
  const { container } = render(<Desktop store={store} renderers={{}} shells={shells} />)
  const style = container.querySelector<HTMLElement>('[data-desktop]')!.style
  expect(style.getPropertyValue('--sidebar-left')).toBe('calc(0px)')
})

test("the wallpaper drawn is the host's one the skin names, else the host's first", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const seal = { name: 'seal', title: 'Seal', background: 'navy' }
  const drawn = (wallpaper: string) => {
    const store = createDesktopStore({ fallback: { skin: { wallpaper }, workspaces: [{ id: 'w2', home: [], open: [] }] } })
    const { container, unmount } = render(
      <Desktop store={store} renderers={{}} shells={shells} wallpapers={[seal, presets.find((w) => w.name === 'ink')!]} />,
    )
    const back = container.querySelector<HTMLElement>('[data-desktop] > [aria-hidden].fixed')!
    const found = { className: back.className, background: back.style.background }
    unmount()
    return found
  }
  expect(drawn('ink').className).toContain('wallpaper-ink')
  expect(drawn('seal').background).toBe('navy')
  expect(drawn('dawn').background).toBe('navy')
})

test('the desktop draws the icons of the entries it is given and every link, not those of an entry it is not given', () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const store = createDesktopStore({ fallback: {
    skin: {},
    workspaces: [
      {
        id: 'w3',
        open: [],
        home: [
          { kind: 'icon', id: 'i1', item: { address: 'https://notes.example/' }, entry: 'notes' },
          { kind: 'icon', id: 'i2', item: { address: 'terminal' }, entry: 'terminal' },
          { kind: 'icon', id: 'i3', item: { address: 'https://link.example/' } },
        ],
      },
    ],
  } })
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
  store.getState().setListed([notes])
  const { container } = render(<Desktop store={store} renderers={{}} shells={shells} />)
  const drawn = [...container.querySelectorAll<HTMLElement>('[data-icon-address]')].map((e) => e.dataset.iconAddress)
  expect(drawn.sort()).toEqual(['https://link.example/', 'https://notes.example/'])
})

test("a saved window of a listed entry is drawn where it was on the first render, not brought in as one just opened", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const open = { id: 'window:1', item: { address: 'notes' }, entry: 'notes', mode: 'window' as const, minimised: false, box: { x: 10, y: 10, w: 500, h: 400 } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w4', home: [], open: [open] }] } })
  const notes = { id: 'notes', name: 'Notes', address: 'notes', renderer: () => <p>notes</p> }
  entered.mockClear()
  // A desktop's size: happy-dom measures every element as nothing, which is a phone's.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  store.getState().setListed([notes])
  const { container } = render(<Desktop store={store} renderers={{}} shells={shells} />)
  expect(container.querySelector('[data-window-id="window:1"]')).toBeTruthy()
  expect(entered).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

test("an entry the host stops listing takes its windows with it in the same render: no other renderer draws them", async () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  const open = { id: 'window:1', item: { address: 'x-notes:1' }, entry: 'notes', mode: 'window' as const, minimised: false, box: { x: 10, y: 10, w: 500, h: 400 } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w5', home: [], open: [open] }] } })
  const notes = { id: 'notes', name: 'Notes', address: 'x-notes:1', renderer: () => null }
  const byScheme = vi.fn(() => null)
  store.getState().setListed([notes])
  const { container } = render(<Desktop store={store} renderers={{ 'x-notes:': byScheme }} shells={shells} />)
  expect(container.querySelector('[data-window-id="window:1"]')).toBeTruthy()
  act(() => store.getState().setListed([]))
  // Drawn going, its page left out, then gone.
  await vi.waitFor(() => expect(container.querySelector('[data-window-id="window:1"]')).toBeNull())
  expect(byScheme).not.toHaveBeenCalled()
  expect(store.getState().doc.workspaces[0].open).toEqual([open])
  vi.restoreAllMocks()
})

test("removing a workspace asks first when the saved one holds anything: a hidden entry's window, or a closed window's draft", async () => {
  const { fireEvent, screen } = await import('@testing-library/react')
  const { Workspaces } = await import('./arrange.tsx')
  const { DesktopContext } = await import('./store.ts')
  const hidden = { id: 'window:1', item: { address: 'terminal' }, entry: 'terminal', mode: 'window' as const, minimised: false, box: { x: 0, y: 0, w: 500, h: 400 } }
  const store = createDesktopStore({ fallback: {
    skin: {},
    workspaces: [{ id: 'w6', home: [], open: [] }, { id: 'w7', home: [], open: [hidden] }, { id: 'w8', home: [], open: [], closed: [{ ...hidden, id: 'window:2', entry: undefined }] }],
  } })
  for (const n of [1, 2]) {
    act(() => store.getState().show(n))
    const { unmount } = render(
      <DesktopContext value={{ store, renderers: {}, shells, wallpapers: [] }}>
        <Workspaces close={() => {}} />
      </DesktopContext>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove workspace' }))
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(store.getState().doc.workspaces).toHaveLength(3)
    unmount()
  }
})

test("an app's menu goes when the host stops listing the app, so nothing in it acts on an app no longer there", async () => {
  const { act, fireEvent, screen } = await import('@testing-library/react')
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  const notes = { id: 'notes', name: 'Notes', address: 'https://notes.example/' }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w9', home: [{ kind: 'icon', id: 'i1', item: { address: notes.address }, entry: 'notes' }], open: [] }] } })
  store.getState().setListed([notes])
  const { container } = render(<Desktop store={store} renderers={{}} shells={shells} />)
  const icon = container.querySelector<HTMLElement>('[data-app-icon="notes"]')!
  act(() => void fireEvent.contextMenu(icon, { clientX: 20, clientY: 20 }))
  expect(screen.queryByRole('button', { name: 'Notes options' }) ?? screen.queryByLabelText('Notes options')).toBeTruthy()
  act(() => store.getState().setListed([]))
  expect(screen.queryByLabelText('Notes options')).toBeNull()
  act(() => store.getState().setListed([notes])) // the same entries back: the menu stays closed
  expect(screen.queryByLabelText(/options/)).toBeNull()
  vi.restoreAllMocks()
})

test("another app in a sidebar is drawn afresh: the one before it stopping is not the new one's", async () => {
  const { screen } = await import('@testing-library/react')
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  const quiet = console.error
  console.error = () => {}
  const Breaks = () => {
    throw new Error('broken')
  }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w10', home: [], open: [] }] }, entries: [
    { id: 'chat', name: 'Assistant', address: 'desktop:chat', renderer: Breaks },
    { id: 'notes', name: 'Notes', address: 'desktop:notes', renderer: () => <p>notes</p> },
  ] })
  try {
    const { rerender } = render(<Desktop store={store} renderers={{}} shells={shells} sidebars={{ right: { address: 'desktop:chat' } }} />)
    expect(screen.getByText('Assistant stopped working.')).toBeTruthy()
    rerender(<Desktop store={store} renderers={{}} shells={shells} sidebars={{ right: { address: 'desktop:notes' } }} />)
    expect(screen.queryByText(/stopped working/)).toBeNull()
  } finally {
    console.error = quiet
    vi.restoreAllMocks()
  }
})

test("a phone's icon opens as a desktop's does: the window showing its item, not its app's last", async () => {
  const { fireEvent, screen } = await import('@testing-library/react')
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const site = { id: 'site', name: 'Site', address: 'https://x.example/', multiple: true }
  const box = { x: 0, y: 0, w: 400, h: 600 }
  const showing = { id: 'a', item: { address: 'https://x.example/a' }, entry: 'site', mode: 'window' as const, minimised: false, box }
  const last = { id: 'b', item: { address: 'https://x.example/b' }, entry: 'site', mode: 'window' as const, minimised: false, box }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w11', home: [{ kind: 'icon', id: 'i', item: { address: 'https://x.example/a', name: 'Page A' }, entry: 'site' }], open: [showing, last] }] }, entries: [site] })
  render(<Desktop store={store} renderers={{}} shells={shells} />)
  fireEvent.click(screen.getByRole('button', { name: 'Open Page A' }))
  expect(store.getState().full?.windowId).toBe('a')
})

test("what a sidebar's app saved is kept under that app's key: another at the same address starts without it, and a late save writes only its own", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  let late: ((a: unknown) => void) | undefined, b: ((a: unknown) => void) | undefined
  const seen: unknown[] = []
  const A = (p: { open: { state?: unknown }; dispatch(a: unknown): void }) => ((late = p.dispatch), seen.push(p.open.state), null)
  const B = (p: { open: { state?: unknown }; dispatch(a: unknown): void }) => ((b = p.dispatch), seen.push(p.open.state), null)
  const address = 'desktop:pane'
  const a = { id: 'a', name: 'A', address, renderer: A }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], open: [] }] }, entries: [a] })
  const apps = () => store.getState().doc.sidebars?.right?.apps
  const { rerender } = render(<Desktop store={store} renderers={{}} shells={shells} sidebars={{ right: { address } }} />)
  act(() => late!({ type: 'state', id: 'sidebar:right', state: { draft: 'of A' }, title: 'A title' }))
  expect(apps()?.['entry:a']).toEqual({ state: { draft: 'of A' }, title: 'A title' })
  act(() => store.getState().setListed([{ id: 'b', name: 'B', address, renderer: B }]))
  expect(seen.at(-1)).toBeUndefined()
  expect(document.querySelector('[data-sidebar=right]')?.getAttribute('aria-label')).toBe('B, in the right sidebar')
  act(() => b!({ type: 'state', id: 'sidebar:right', title: 'B title' }))
  expect(seen.at(-1)).toBeUndefined()
  expect(apps()?.['entry:b']).toEqual({ title: 'B title' })
  // A, gone from the side, saves and closes late: the save is A's own, and the side stays open.
  act(() => late!({ type: 'state', id: 'sidebar:right', state: { draft: 'late from A' } }))
  act(() => late!({ type: 'close', id: 'sidebar:right' }))
  expect(apps()?.['entry:b']).toEqual({ title: 'B title' })
  expect(apps()?.['entry:a']?.state).toEqual({ draft: 'late from A' })
  expect(store.getState().doc.sidebars?.right?.closed).toBeFalsy()
  // A back in the side has its own again.
  act(() => store.getState().setListed([a]))
  expect(seen.at(-1)).toEqual({ draft: 'late from A' })
  rerender(<Desktop store={store} renderers={{}} shells={shells} />)
  expect(store.getState().sidebars.right).toBeUndefined()
  vi.restoreAllMocks()
})

test("a phone's full-screen window whose app the host stops listing is drawn by no renderer after", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const drawn: unknown[] = []
  const Notes = (p: { open: { entry?: string } }) => (drawn.push(p.open.entry), null)
  const open = { id: 'n', item: { address: 'desktop:notes' }, entry: 'notes', mode: 'window' as const, minimised: false, box: { x: 0, y: 0, w: 400, h: 600 } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], open: [open] }] }, entries: [
    { id: 'notes', name: 'Notes', address: 'desktop:notes', renderer: Notes },
  ] })
  store.getState().setFull({ windowId: 'n', workspace: 'w' })
  render(<Desktop store={store} renderers={{ 'desktop:': Notes }} shells={shells} />)
  expect(drawn).toContain('notes')
  drawn.length = 0
  act(() => store.getState().setListed([]))
  expect(drawn).toEqual([])
})

test("removing a workspace removes the one asked about, though another tab moved the workspaces before it was confirmed", async () => {
  const { fireEvent, screen } = await import('@testing-library/react')
  const { Workspaces } = await import('./arrange.tsx')
  const { DesktopContext } = await import('./store.ts')
  const draft = (id: string) => ({ id, item: { address: `https://${id}.example/` }, mode: 'window' as const, minimised: false, box: { x: 0, y: 0, w: 400, h: 300 } })
  const a = { id: 'a', name: 'A', home: [], open: [draft('x')] },
    b = { id: 'b', name: 'B', home: [], open: [draft('y')] }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [a, b] } })
  render(
    <DesktopContext value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <Workspaces close={() => {}} />
    </DesktopContext>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Remove workspace' }))
  act(() => store.getState().replace({ skin: {}, workspaces: [b, a] }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove workspace' }).at(-1)!)
  expect(store.getState().doc.workspaces.map((w) => w.id)).toEqual(['b'])
})

test("a sidebar is called by the app it shows now, though the one that saved a title there is still listed", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  let save: ((a: unknown) => void) | undefined
  const A = (p: { dispatch(a: unknown): void }) => ((save = p.dispatch), null)
  const a = { id: 'a', name: 'A', address: 'https://x.example/', renderer: A },
    b = { id: 'b', name: 'B', address: 'https://x.example/pane', renderer: () => null }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], open: [] }] }, entries: [a] })
  render(<Desktop store={store} renderers={{}} shells={shells} sidebars={{ right: { address: b.address } }} />)
  act(() => save!({ type: 'state', id: 'sidebar:right', title: 'A title' }))
  expect(document.querySelector('[data-sidebar=right]')?.getAttribute('aria-label')).toBe('A title, in the right sidebar')
  act(() => store.getState().setListed([a, b]))
  expect(document.querySelector('[data-sidebar=right]')?.getAttribute('aria-label')).toBe('B, in the right sidebar')
  vi.restoreAllMocks()
})

test('one shell draws the whole desktop, as one menu bar and one dock do across every Space: the skin names it, and every workspace is drawn with it', () => {
  const store = createDesktopStore({ fallback: {
    skin: { shell: 'island' },
    workspaces: [
      { id: 'a', home: [], open: [] },
      { id: 'b', home: [], open: [] },
    ],
  } })
  const { container } = render(<Desktop store={store} renderers={{}} shells={shells} />)
  const drawn = () => container.querySelector<HTMLElement>('[data-desktop]')!.dataset.shell
  expect(drawn()).toBe('island')
  act(() => store.getState().show(1))
  expect(drawn()).toBe('island')
  act(() => store.getState().setSkin({ ...store.getState().doc.skin, shell: 'bar' }))
  expect(drawn()).toBe('bar')
  act(() => store.getState().show(0))
  expect(drawn()).toBe('bar')
})

test("a window that comes from another tab is drawn as any window is, its page loaded, with nothing to click first", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w9', home: [], open: [] }] } })
  const page = vi.fn(() => <p>page</p>)
  store.getState().setListed([])
  const { container } = render(<Desktop store={store} renderers={{ 'https:': page }} shells={shells} />)
  const open = { id: 'window:1', item: { address: 'https://example.com/' }, mode: 'window' as const, minimised: false, box: { x: 10, y: 10, w: 500, h: 400 } }
  act(() => store.getState().replace({ skin: {}, workspaces: [{ id: 'w9', home: [], open: [open] }] }))
  expect(container.querySelector('[data-window-id="window:1"]')?.textContent).toContain('page')
  expect(container.querySelector('[data-window-id="window:1"] button')?.textContent ?? '').not.toMatch(/^Load/)
  vi.restoreAllMocks()
})

test("two sidebar apps of no listed entry are two apps: the second does not take the first's saved state", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  let save: ((a: unknown) => void) | undefined
  const seen: unknown[] = []
  const R = (p: { open: { state?: unknown }; dispatch(a: unknown): void }) => ((save = p.dispatch), seen.push(p.open.state), null)
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], open: [] }] } })
  const { rerender } = render(<Desktop store={store} renderers={{ 'pane:': R }} shells={shells} sidebars={{ right: { address: 'pane:a' } }} />)
  act(() => save!({ type: 'state', id: 'sidebar:right', state: { draft: 'of A' } }))
  expect(seen.at(-1)).toEqual({ draft: 'of A' })
  rerender(<Desktop store={store} renderers={{ 'pane:': R }} shells={shells} sidebars={{ right: { address: 'pane:b' } }} />)
  expect(seen.at(-1)).toBeUndefined()
  vi.restoreAllMocks()
})


test("a listed app whose id reads as an unlisted app's address does not take that app's saved state or title", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  let save: ((a: unknown) => void) | undefined
  const seen: unknown[] = []
  const R = (p: { dispatch(a: unknown): void }) => ((save = p.dispatch), null)
  const B = (p: { open: { state?: unknown } }) => (seen.push(p.open.state), null)
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], open: [] }] } })
  const { rerender } = render(<Desktop store={store} renderers={{ 'pane:': R }} shells={shells} sidebars={{ right: { address: 'pane:a' } }} />)
  act(() => save!({ type: 'state', id: 'sidebar:right', state: { draft: 'of A' }, title: 'A title' }))
  act(() => store.getState().setListed([{ id: 'address:pane:a', name: 'B', address: 'desktop:b', renderer: B }]))
  rerender(<Desktop store={store} renderers={{ 'pane:': R }} shells={shells} sidebars={{ right: { address: 'desktop:b' } }} />)
  expect(seen.length).toBeGreaterThan(0)
  expect(seen.at(-1)).toBeUndefined()
  expect(document.querySelector('[data-sidebar=right]')?.getAttribute('aria-label')).toBe('B, in the right sidebar')
  vi.restoreAllMocks()
})

test("another unlisted app in a sidebar, drawn by the same renderer, starts afresh: it is not the one before's mounted page", async () => {
  const { fireEvent, screen } = await import('@testing-library/react')
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800))
  const R = () => <input aria-label="draft" />
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', home: [], open: [] }] } })
  const { rerender } = render(<Desktop store={store} renderers={{ 'pane:': R }} shells={shells} sidebars={{ right: { address: 'pane:a' } }} />)
  fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'of A' } })
  rerender(<Desktop store={store} renderers={{ 'pane:': R }} shells={shells} sidebars={{ right: { address: 'pane:b' } }} />)
  expect((screen.getByLabelText('draft') as HTMLInputElement).value).toBe('')
  vi.restoreAllMocks()
})

test("a renderer's effect may return what dispatch returns: dispatch returns nothing, so React is given no cleanup", async () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const { useEffect } = await import('react')
  const { useWorkspace } = await import('./store.ts')
  const seen: unknown[] = []
  // As databox's Files sets its title: an effect whose body is the dispatch.
  const Titled = ({ open, dispatch }: { open: { id: string }; dispatch(a: unknown): void }) => {
    const w = useWorkspace()
    useEffect(() => dispatch({ type: 'state', id: open.id, title: 'Files' }), [dispatch, open.id])
    useEffect(() => w.dispatch({ type: 'state', id: open.id, detail: 'one' }), [open.id]) // eslint-disable-line react-hooks/exhaustive-deps
    seen.push(dispatch({ type: 'state', id: open.id, detail: 'two' }), w.dispatch({ type: 'focus', id: open.id }))
    return null
  }
  const store = createDesktopStore({
    fallback: {
      skin: {},
      workspaces: [{ id: 'w1', home: [], open: [{ id: 'f', item: { address: 'files:/' }, entry: 'files', mode: 'window', minimised: false, box: { x: 0, y: 0, w: 400, h: 300 } }] }],
    },
    entries: [{ id: 'files', name: 'Files', address: 'files:/' }],
  })
  store.getState().setFull({ windowId: 'f', workspace: 'w1' })
  const errors: unknown[] = []
  const was = console.error
  console.error = (...a: unknown[]) => errors.push(a)
  try {
    const { unmount } = render(<Desktop store={store} renderers={{ 'files:': Titled as never }} shells={shells} />)
    unmount()
  } finally {
    console.error = was
  }
  expect(seen.length).toBeGreaterThan(0)
  expect(seen.every((v) => v === undefined)).toBe(true)
  expect(errors.filter((e) => String(e).includes('is not a function'))).toEqual([])
})
