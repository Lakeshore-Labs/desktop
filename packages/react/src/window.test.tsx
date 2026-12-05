import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Item, Open } from './core/index.ts'
import type { Entry } from './listed.ts'
import { shells } from './shell.ts'
import { createDesktopStore, DesktopContext, keyAt, WorkspaceContext } from './store.ts'
import { stretched, Window } from './window.tsx'

// Each mount of a window's content, by the address it was given: a reload mounts it again.
const mounts = vi.hoisted(() => [] as string[])
vi.mock('./content.tsx', async () => {
  const { useEffect } = await import('react')
  return {
    Content: ({ open }: { open: Open }) => {
      useEffect(() => void mounts.push(open.item.address), []) // eslint-disable-line react-hooks/exhaustive-deps
      return null
    },
  }
})

// The box each element was last placed at, at once or on a spring.
const placed = vi.hoisted(() => new Map<HTMLElement, { w: number }>())
vi.mock('./animate.ts', async (real) => {
  const actual = await real<typeof import('./animate.ts')>()
  const recorded =
    (f: typeof actual.jumpTo) =>
    (...a: Parameters<typeof actual.jumpTo>) => {
      placed.set(a[0], a[1])
      return f(...a)
    }
  return { ...actual, jumpTo: recorded(actual.jumpTo), springTo: recorded(actual.springTo) }
})

const books = 'http://books.shelf.example.com/'
const listed: Entry[] = [{ id: 'books', name: 'Books', address: books }]

/** A desktop showing one window of item, and its store. */
function desktop(item: Item) {
  const open: Open = { id: 'window:1', item, mode: 'window', minimised: false, box: { x: 40, y: 40, w: 600, h: 400 } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', icons: [], open: [open] }] } })
  store.getState().setListed(listed)
  render(
    <DesktopContext.Provider value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <WorkspaceContext.Provider value={{ n: 0, key: store.getState().doc.workspaces[0].id }}>
        <Window open={open} />
      </WorkspaceContext.Provider>
    </DesktopContext.Provider>,
  )
  return store
}

test("an app's window reloads, and opens in a new tab, the page it last showed", () => {
  const store = desktop({ address: books })
  act(() => store.getState().dispatch(keyAt(store.getState(), 0), { type: 'navigated', id: 'window:1', address: `${books}books/42` }))
  mounts.length = 0
  fireEvent.click(screen.getByRole('button', { name: 'Reload Books' }))
  expect(mounts).toEqual([`${books}books/42`])
  const link = screen.getByRole('link', { name: 'Open Books in a new tab' })
  expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual([`${books}books/42`, '_blank'])
})

test("a window at an address in a scheme of the host's own has neither button: its renderer has its own", () => {
  desktop({ address: 'browser:https://example.com/' })
  expect(screen.queryByRole('button', { name: /^Reload / })).toBeNull()
  expect(screen.queryByRole('link', { name: /in a new tab$/ })).toBeNull()
})

test('the window menu lists a window without its address', async () => {
  desktop({ address: books })
  fireEvent.keyDown(screen.getByRole('button', { name: 'Windows for Books' }), { key: 'Enter' })
  expect((await screen.findByRole('menu')).textContent).not.toContain(books)
})

test("while the grid is edited a window, faded away, takes no keyboard either: Tab never reaches it", () => {
  const store = desktop({ address: books })
  const section = screen.getByRole('dialog', { name: 'Books', hidden: true })
  expect(section.inert).toBe(false)
  act(() => store.getState().setEditing(true))
  expect(section.inert).toBe(true)
})

test('minimise and close change the document at once; the window is drawn going after', () => {
  const store = desktop({ address: books })
  fireEvent.click(screen.getByRole('button', { name: 'Minimise Books' }))
  expect(store.getState().doc.workspaces[0].open[0].minimised).toBe(true)
  act(() => store.getState().dispatch(keyAt(store.getState(), 0), { type: 'focus', id: 'window:1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close Books' }))
  expect(store.getState().doc.workspaces[0].open).toHaveLength(0)
})

test('an animation settles when another cuts in, with no timer to wait for', async () => {
  const { exitOverview, jumpTo } = await import('./animate.ts')
  const el = document.createElement('div'),
    b = { x: 0, y: 0, w: 100, h: 100 }
  document.body.append(el)
  jumpTo(el, b)
  const going = exitOverview(el, b, new DOMRect(500, 500, 10, 10))
  jumpTo(el, { ...b, x: 50 })
  const first = await Promise.race([going.then(() => 'settled'), new Promise((r) => setTimeout(() => r('waiting'), 100))])
  expect(first).toBe('settled')
})

test("an edge moved outward never shrinks a window the area is too small for: the least size does not override the room", () => {
  const short = { top: 0, bottom: 0, left: 0, width: 1280, height: 240 }
  const tall = { x: 0, y: 0, w: 600, h: 400 }
  expect(stretched(tall, 0, 16, short)).toEqual({ w: 600, h: 400 })
  // Nor does a press along the other axis change it.
  expect(stretched({ ...tall, w: 1400 }, 0, 16, short).w).toBe(1400)
  expect(stretched(tall, 0, -16, short).h).toBeLessThan(400)
})

// Keyboard Move and Resize, opened from the window's menu, on a desktop of the given size.
async function keyboard(how: 'Move' | 'Resize', size: { w: number; h: number }) {
  const { view } = await import('./view.ts')
  Object.assign(view, size)
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList) // reduced motion: placed at once
  const store = desktop({ address: books })
  fireEvent.keyDown(screen.getByRole('button', { name: 'Windows for Books' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: how }))
  return store
}
const press = (key: string) => act(() => void fireEvent.keyDown(window, { key }))

test('keyboard Resize along one axis of a window fitted into a smaller area keeps its own size on the other axis', async () => {
  const store = await keyboard('Resize', { w: 1280, h: 300 })
  press('ArrowRight')
  press('Enter')
  expect(store.getState().doc.workspaces[0].open[0].box).toEqual({ x: 40, y: 40, w: 616, h: 400 })
  vi.restoreAllMocks()
})

test('Escape from keyboard Move after the host was resized puts the window where the document has it now', async () => {
  const { watch } = await import('./view.ts')
  await keyboard('Move', { w: 1280, h: 800 })
  // The desktop's box, measured as <Desktop> measures it.
  const box = document.createElement('div'),
    rect = vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 800)),
    stop = watch(box)
  const section = screen.getByRole('dialog', { name: 'Books', hidden: true })
  press('ArrowRight')
  act(() => {
    // The host made the desktop narrower: its box measured again, as a resize does.
    rect.mockReturnValue(new DOMRect(0, 0, 500, 800))
    dispatchEvent(new Event('resize'))
  })
  press('Escape')
  // Fitted into the narrower area, as the window is drawn with no gesture: not the box from before the resize.
  expect(placed.get(section)?.w).toBe(500)
  stop()
  vi.restoreAllMocks()
})

test("the zoom light says it opens the window arrangements, as the layouts menu marks it", () => {
  desktop({ address: books })
  const zoom = screen.getByRole('button', { name: 'Zoom Books', hidden: true })
  expect(zoom.getAttribute('aria-haspopup')).toBe('dialog')
  expect(zoom.getAttribute('aria-expanded')).toBe('false')
})

test('keyboard Move steps from where the last press left it, back over its start and past it', async () => {
  const store = await keyboard('Move', { w: 1280, h: 800 })
  press('ArrowRight')
  press('ArrowLeft')
  press('ArrowLeft')
  press('Enter')
  expect(store.getState().doc.workspaces[0].open[0].box).toMatchObject({ x: 24, y: 40 })
  vi.restoreAllMocks()
})
