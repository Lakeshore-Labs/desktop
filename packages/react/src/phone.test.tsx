import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Open } from './core/index.ts'
import type { Entry } from './listed.ts'
import { HomeContext } from './home.tsx'
import { Phone } from './phone.tsx'
import { shells } from './shell.ts'
import { createDesktopStore, DesktopContext, keyAt } from './store.ts'

// Each mount of an app's content, by the address it was given: a reload mounts it again.
const mounts = vi.hoisted(() => [] as string[])
// The dispatch the content was last given: what a renderer tells its window through.
const told = vi.hoisted(() => ({ dispatch: (_: unknown) => {} }))
vi.mock('./content.tsx', async () => {
  const { useEffect } = await import('react')
  return {
    Content: ({ open, dispatch }: { open: Open; dispatch(a: unknown): void }) => {
      told.dispatch = dispatch
      useEffect(() => void mounts.push(open.item.address), []) // eslint-disable-line react-hooks/exhaustive-deps
      return null
    },
  }
})

// happy-dom rejects a cancelled animation's promise; reduced motion runs no animation.
vi.mock('./animate.ts', async (real) => ({ ...(await real<object>()), reduced: () => true }))

const books = 'http://books.shelf.example.com/'
const listed: Entry[] = [{ id: 'books', name: 'Books', address: books }]

test('an app open on a phone reloads, and opens in a new tab, the page it last showed', () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const open: Open = {
    id: 'window:1',
    item: { address: books },
    minimised: false,
    box: { x: 0, y: 0, w: 400, h: 600 },
  }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [open] }] } })
  store.getState().setListed(listed)
  store.getState().setFull({ windowId: open.id, workspace: store.getState().doc.workspaces[0].id })
  render(
    <DesktopContext.Provider value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <HomeContext.Provider value={{ drawer: false, apps: () => {}, grid: { current: undefined }, dragging: false, openFolder: () => {}, announce: () => {}, addCard: () => {} }}>
        <div data-desktop>
          <Phone />
        </div>
      </HomeContext.Provider>
    </DesktopContext.Provider>,
  )
  act(() => store.getState().dispatch(keyAt(store.getState(), 0), { type: 'navigated', id: 'window:1', address: `${books}books/42` }))
  mounts.length = 0
  fireEvent.click(screen.getByRole('button', { name: 'Reload Books' }))
  expect(mounts).toEqual([`${books}books/42`])
  const link = screen.getByRole('link', { name: 'Open Books in a new tab' })
  expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual([`${books}books/42`, '_blank'])
})

test("an app's window stays full screen on a phone when it goes to an address outside the app's scope", () => {
  const open: Open = { id: 'window:1', entry: 'books', item: { address: books }, minimised: false, box: { x: 0, y: 0, w: 400, h: 600 } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w2', home: [], windows: [open] }] } })
  store.getState().setListed(listed)
  store.getState().setFull({ windowId: open.id, workspace: store.getState().doc.workspaces[0].id })
  render(
    <DesktopContext.Provider value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <HomeContext.Provider value={{ drawer: false, apps: () => {}, grid: { current: undefined }, dragging: false, openFolder: () => {}, announce: () => {}, addCard: () => {} }}>
        <div data-desktop>
          <Phone />
        </div>
      </HomeContext.Provider>
    </DesktopContext.Provider>,
  )
  // The page inside says where it went, as a renderer does.
  act(() => told.dispatch({ type: 'navigated', id: 'window:1', address: 'https://elsewhere.test/page' }))
  expect(store.getState().full?.windowId).toBe('window:1')
})

test("the phone draws no window of an entry the host does not list, though it is the one full screen; a link it does", () => {
  const hidden: Open = { id: 'window:1', item: { address: `${books}x` }, entry: 'hidden', minimised: false, box: { x: 0, y: 0, w: 400, h: 600 } }
  const link: Open = { id: 'window:2', item: { address: 'https://link.example/' }, minimised: false, box: { x: 0, y: 0, w: 400, h: 600 } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w3', home: [], windows: [hidden, link] }] } })
  const draw = (list: typeof listed) => (
    act(() => store.getState().setListed(list)),
    <DesktopContext.Provider value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <HomeContext.Provider value={{ drawer: false, apps: () => {}, grid: { current: undefined }, dragging: false, openFolder: () => {}, announce: () => {}, addCard: () => {} }}>
        <div data-desktop>
          <Phone />
        </div>
      </HomeContext.Provider>
    </DesktopContext.Provider>
  )
  store.getState().setFull({ windowId: hidden.id, workspace: store.getState().doc.workspaces[0].id })
  mounts.length = 0
  const { rerender } = render(draw(listed))
  expect(mounts).toEqual([])
  // A link full screen stays so while an entry owning its address comes and goes.
  act(() => store.getState().setFull({ windowId: link.id, workspace: store.getState().doc.workspaces[0].id }))
  const linked = [...listed, { id: 'site', name: 'Site', address: 'https://link.example/' }]
  rerender(draw(linked))
  rerender(draw(listed))
  expect(store.getState().full?.windowId).toBe('window:2')
  expect(mounts).toContain('https://link.example/')
})

test("a window's late call, once its app is no longer listed, is refused and brings no other app full screen", () => {
  const box = { x: 0, y: 0, w: 400, h: 600 }
  const notes: Open = { id: 'n', item: { address: `${books}notes` }, entry: 'notes', minimised: false, box }
  const other: Open = { id: 'o', item: { address: `${books}other` }, entry: 'books', minimised: false, box }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w4', home: [], windows: [other, notes] }] } })
  const entries = [...listed, { id: 'notes', name: 'Notes', address: `${books}notes`, multiple: true }]
  store.getState().setListed(entries)
  store.getState().setFull({ windowId: 'n', workspace: store.getState().doc.workspaces[0].id })
  render(
    <DesktopContext.Provider value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <HomeContext.Provider value={{ drawer: false, apps: () => {}, grid: { current: undefined }, dragging: false, openFolder: () => {}, announce: () => {}, addCard: () => {} }}>
        <div data-desktop>
          <Phone />
        </div>
      </HomeContext.Provider>
    </DesktopContext.Provider>,
  )
  const late = told.dispatch
  act(() => store.getState().setListed(listed))
  act(() => late({ type: 'open', item: { address: `${books}notes/2` }, entry: 'notes', newWindow: true, viewport: { w: 400, h: 600 } }))
  expect(store.getState().full?.windowId).not.toBe('o')
  expect(store.getState().doc.workspaces[0].windows.map((o) => o.id)).toEqual(['o', 'n'])
})

test("a window full screen whose app the host stops listing leaves the screen, its content no longer drawn", () => {
  const open: Open = { id: 'window:1', item: { address: books }, entry: 'books', minimised: false, box: { x: 0, y: 0, w: 400, h: 600 } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w5', home: [], windows: [open] }] }, entries: listed })
  store.getState().setFull({ windowId: open.id, workspace: store.getState().doc.workspaces[0].id })
  render(
    <DesktopContext.Provider value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <HomeContext.Provider value={{ drawer: false, apps: () => {}, grid: { current: undefined }, dragging: false, openFolder: () => {}, announce: () => {}, addCard: () => {} }}>
        <div data-desktop>
          <Phone />
        </div>
      </HomeContext.Provider>
    </DesktopContext.Provider>,
  )
  expect(screen.getByRole('button', { name: 'Reload Books' })).toBeTruthy()
  act(() => store.getState().setListed([]))
  expect(screen.queryByRole('button', { name: /^Reload/ })).toBeNull()
})

test("the host's status slot is drawn on a phone, beside the pages' controls", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [] }] } })
  render(
    <DesktopContext.Provider value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <HomeContext.Provider value={{ drawer: false, apps: () => {}, grid: { current: undefined }, dragging: false, openFolder: () => {}, announce: () => {}, addCard: () => {} }}>
        <div data-desktop>
          <Phone status={<button type="button">Account</button>} />
        </div>
      </HomeContext.Provider>
    </DesktopContext.Provider>,
  )
  const account = screen.getByRole('button', { name: 'Account' })
  expect(account.closest('.phone-pages')?.querySelector('[aria-label="Workspaces"]')).toBeTruthy()
})

test('an entry that is a page of its own is gone to on a phone, and nothing is opened over the desktop', () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [] }], dock: [{ kind: 'icon', id: 'dock:books', entry: 'books' }] } })
  store.getState().setListed([{ id: 'books', name: 'Books', address: books, page: true }])
  store.getState().setNarrow(true)
  const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
  render(
    <DesktopContext.Provider value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <HomeContext.Provider value={{ drawer: false, apps: () => {}, grid: { current: undefined }, dragging: false, openFolder: () => {}, announce: () => {}, addCard: () => {} }}>
        <div data-desktop>
          <Phone />
        </div>
      </HomeContext.Provider>
    </DesktopContext.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Books' }))
  expect(assign).toHaveBeenCalledWith(books)
  expect([store.getState().full, store.getState().doc.workspaces[0].windows]).toEqual([undefined, []])
})
