import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeAll, expect, test } from 'vitest'
import { Desktop } from './desktop.tsx'
import { shells } from './shell.ts'
import { createDesktopStore } from './store.ts'
import { presets, type Wallpaper } from './wallpaper.ts'

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  // jsdom lays nothing out: a desktop's width, so the bar is drawn rather than the phone.
  HTMLElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 1280, height: 800 }) as DOMRect
})

const draw = (bar: string, p: { controlCenter?: ReactNode; wallpapers?: Wallpaper[] } = {}) =>
  render(
    <Desktop
      store={createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', icons: [], open: [] }] } })}
      renderers={{}}
      shells={shells.filter((s) => s.layout.bar === bar)}
      {...p}
    />,
  )

test("the host decides the Control Center: none, or a panel of its own in place of the library's", async () => {
  // A bar along the top, and the island, which draws the Control Center in itself.
  for (const bar of ['top', 'island']) {
    const none = draw(bar, { controlCenter: null })
    expect(screen.queryByLabelText('Control Center')).toBeNull()
    none.unmount()
    const own = draw(bar, { controlCenter: <p>the host's own</p> })
    fireEvent.click(screen.getByLabelText('Control Center'))
    expect(await screen.findByText("the host's own")).toBeTruthy()
    expect(screen.queryByText('Workspace')).toBeNull()
    own.unmount()
  }
})

test('the Control Center offers the wallpapers the host lists, and none where it lists one', async () => {
  const several = draw('top', { wallpapers: [presets[0], { name: 'seal', title: 'Seal', background: 'navy' }] })
  fireEvent.click(screen.getByLabelText('Control Center'))
  expect(await screen.findByLabelText('Seal wallpaper')).toBeTruthy()
  expect(screen.queryByLabelText('Ink wallpaper')).toBeNull()
  several.unmount()
  draw('top', { wallpapers: [presets[0]] })
  fireEvent.click(screen.getByLabelText('Control Center'))
  await screen.findByText('Workspace')
  expect(screen.queryByText('Wallpaper')).toBeNull()
})

test("the dock opens an app as its Home icon does: one with one window that a sidebar shows is that sidebar, shown", () => {
  const notes = { id: 'notes', name: 'Notes', address: 'desktop:notes' }
  const box = { x: 0, y: 0, w: 400, h: 300 }
  const window = { id: 'n', item: { address: 'desktop:notes' }, entry: 'notes', mode: 'window' as const, minimised: false, box }
  const store = createDesktopStore({
    fallback: { skin: {}, sidebars: { right: { closed: true } }, workspaces: [{ id: 'w1', icons: [], open: [window] }] },
    entries: [notes],
  })
  render(<Desktop store={store} renderers={{}} shells={shells.filter((s) => s.layout.bar === 'top')} sidebars={{ right: { address: 'desktop:notes' } }} />)
  fireEvent.click(screen.getAllByRole('button', { name: 'Notes, running' })[0])
  expect(store.getState().doc.sidebars?.right?.closed).toBe(false)
})

test('a workspace added is the one kept ready past the last, so what was aimed at that page lands on it', async () => {
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', icons: [], open: [] }] } })
  render(<Desktop store={store} renderers={{}} shells={shells.filter((s) => s.layout.bar === 'top')} />)
  const ready = store.getState().next.id
  fireEvent.click(screen.getByRole('button', { name: 'Control Center' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Add a workspace' }))
  expect(store.getState().doc.workspaces.map((w) => w.id)).toEqual(['w1', ready])
  expect(store.getState().next.id).not.toBe(ready)
})

test("a shell's look is offered where the skin is not already it, and applied in one click", async () => {
  const shell = shells.find((s) => s.suggests?.wallpaper === 'dawn')!
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', icons: [], open: [] }] } })
  render(<Desktop store={store} renderers={{}} shells={[shell]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Control Center' }))
  fireEvent.click(await screen.findByRole('button', { name: `Apply ${shell.title}'s look` }))
  expect(store.getState().doc.skin.wallpaper).toBe('dawn')
  expect(screen.queryByRole('button', { name: `Apply ${shell.title}'s look` })).toBeNull()
})

test('the dock holds a file or a link too: named as it names itself, opened at its address, and never shown as its app running', () => {
  const files = { id: 'files', name: 'Files', address: 'files:/', scope: 'files:/' }
  const store = createDesktopStore({
    fallback: {
      skin: {},
      dock: [{ kind: 'icon', id: 'a', entry: 'files' }, { kind: 'icon', id: 'f', entry: 'files', item: { address: 'files:/plan.txt', name: 'Plan' } }, { kind: 'icon', id: 'l', item: { address: 'https://x.example/', name: 'X' } }],
      workspaces: [{ id: 'w1', icons: [], open: [] }],
    },
    entries: [files],
  })
  render(<Desktop store={store} renderers={{}} shells={shells.filter((s) => s.layout.bar === 'top')} />)
  fireEvent.click(screen.getByRole('button', { name: 'X' }))
  fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
  expect(store.getState().doc.workspaces[0].open.map((o) => [o.entry, o.item.address])).toEqual([[undefined, 'https://x.example/'], ['files', 'files:/plan.txt']])
  expect(screen.getByRole('button', { name: 'Files, running' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Plan' })).toBeTruthy()
})
