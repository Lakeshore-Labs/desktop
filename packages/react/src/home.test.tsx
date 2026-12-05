import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Desktop } from './desktop.tsx'
import { shells } from './shell.ts'
import { createDesktopStore } from './store.ts'

const desktop = (home?: string) => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  // A desktop's size, so it draws its bar and not the phone's layout (jsdom lays nothing out)
  HTMLElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 1440, height: 900, right: 1440, bottom: 900, toJSON() {} }) as DOMRect
  // Classic: the bar at the top and the dock at the bottom, so the name stands beside the mark
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', icons: [], open: [] }] } })
  return render(<Desktop store={store} renderers={{}} shells={shells} name="Acme" home={home} />)
}

test('with nothing in front and the name beside the mark, the bar says "Desktop"', () => {
  desktop()
  expect(screen.getAllByText('Desktop').length).toBeGreaterThan(0)
})

test("with nothing in front, the bar says the host's home instead of \"Desktop\"", () => {
  desktop('Home')
  expect(screen.getAllByText('Home').length).toBeGreaterThan(0)
  expect(screen.queryByText('Desktop')).toBeNull()
})

test("a card with no size placed first on a three-column desktop is saved at the default card size, not the narrower fit", async () => {
  const { vi } = await import('vitest')
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1440, 900))
  // The grid's own width (react-grid-layout reads clientWidth): three columns.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
  const card = { id: 'c', item: { address: 'desktop:notes' }, mode: 'card' as const, minimised: false }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w1', icons: [], open: [card] }] } })
  render(<Desktop store={store} renderers={{ 'desktop:': () => null }} shells={shells} />)
  expect(store.getState().doc.workspaces[0].open[0].cells?.desktop).toMatchObject({ x: 0, y: 0, w: 4, h: 3 })
  vi.restoreAllMocks()
})
