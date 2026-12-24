import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, expect, test } from 'vitest'
import { Appearance } from './appearance.tsx'
import { DesktopContext, createDesktopStore } from '../store.ts'
import { shells } from '../shell.ts'
import { presets } from '../wallpaper.ts'

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})

const draw = (
  themes: { name: string; title: string; skin: Record<string, string> }[] = [
    { name: 'ocean', title: 'Ocean', skin: { '--primary': '#06c' } },
    { name: 'forest', title: 'Forest', skin: { '--primary': '#060' } },
  ],
  skin: Record<string, string> = {},
) => {
  const store = createDesktopStore({ fallback: { skin, workspaces: [{ id: 'w', home: [], windows: [] }] } })
  render(
    <DesktopContext value={{ store, renderers: {}, shells, wallpapers: presets, themes }}>
      <Appearance />
    </DesktopContext>,
  )
  return store
}

test('each choice of the pane is a radio group: one stop for Tab, the arrow keys move the choice and make it', async () => {
  const store = draw()
  const mode = screen.getByRole('radiogroup', { name: 'Mode' })
  const radios = [...mode.querySelectorAll<HTMLElement>('[role=radio]')]
  // One stop for Tab (a roving tab index): the group, or the chosen radio, never each radio.
  expect([mode, ...radios].filter((e) => e.tabIndex === 0)).toHaveLength(1)
  act(() => radios[0].focus())
  await act(async () => {
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' })
    await new Promise((r) => setTimeout(r, 0))
  })
  expect(store.getState().doc.skin.mode).toBe('light')
  expect(document.activeElement).toBe(radios[1])
})

test('the themes are a searchable list: typed, the arrow keys and Enter choose one', () => {
  const store = draw()
  fireEvent.click(screen.getByRole('button', { name: 'Choose a theme' }))
  const search = screen.getByLabelText('Search themes')
  expect(search.getAttribute('role')).toBe('combobox')
  fireEvent.change(search, { target: { value: 'for' } })
  const list = document.querySelector<HTMLElement>('[cmdk-list]')!
  expect([...list.querySelectorAll('[role=option]')].map((o) => o.textContent)).toEqual(['Forest'])
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(store.getState().doc.skin.theme).toBe('forest')
})

const choose = (title: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Choose a theme' }))
  fireEvent.change(screen.getByLabelText('Search themes'), { target: { value: title } })
  fireEvent.keyDown(screen.getByLabelText('Search themes'), { key: 'Enter' })
}

test("Restore defaults takes away the look a theme and a colour gave, and keeps the user's other settings", () => {
  const store = draw([{ name: 'ocean', title: 'Ocean', skin: { '--bar-h': '100px' } }], { mode: 'dark' })
  choose('Ocean')
  fireEvent.change(screen.getByLabelText('Primary'), { target: { value: '#ff0000' } })
  expect(store.getState().doc.skin).toMatchObject({ theme: 'ocean', 'color-primary': '#ff0000', '--bar-h': '100px' })
  fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }))
  expect(store.getState().doc.skin).toEqual({ mode: 'dark' })
})

test("a colour picked names no theme: a host's theme called custom is not chosen by it", () => {
  const store = draw([{ name: 'custom', title: 'Custom', skin: { '--primary': '#000' } }])
  fireEvent.change(screen.getByLabelText('Primary'), { target: { value: '#ff0000' } })
  expect(store.getState().doc.skin.theme).toBeUndefined()
  expect(screen.getByRole('button', { name: 'Choose a theme' }).textContent).not.toContain('Custom')
})
