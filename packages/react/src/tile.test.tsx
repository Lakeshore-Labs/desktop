import { fireEvent, render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { IconsContext, Tile } from './tile.tsx'

const srcs = (c: HTMLElement) => [...c.querySelectorAll('img')].map((i) => i.getAttribute('src'))
const icons = [
  { src: '/any.png', sizes: '512x512' },
  { src: '/mask.png', sizes: '192x192', purpose: 'maskable' },
]

test('artwork is the maskable icon over the one of purpose any', () => {
  const { container } = render(<Tile name="Books" icons={icons} size="size-10" />)
  expect(srcs(container)).toEqual(['/mask.png'])
})

test('a tile is drawn before any icon', () => {
  const { container } = render(<Tile name="Books" tile="/tile.png" icons={icons} size="size-10" />)
  expect(srcs(container)).toEqual(['/tile.png'])
})

test('the glyph is drawn over the artwork where the shell asks for glyphs', () => {
  const { container } = render(
    <IconsContext value="glyph">
      <Tile name="Books" icons={icons} icon={<svg data-glyph />} size="size-10" />
    </IconsContext>,
  )
  expect(container.querySelector('[data-glyph]')).not.toBeNull()
  expect(srcs(container)).toEqual([])
})

test('a monochrome icon is drawn as a mask where there is no glyph', () => {
  const { container } = render(
    <IconsContext value="glyph">
      <Tile name="Books" icons={[...icons, { src: '/mono.svg', purpose: 'monochrome' }]} size="size-10" />
    </IconsContext>,
  )
  expect(container.querySelector<HTMLElement>('.bg-current')?.getAttribute('style')).toContain('/mono.svg')
  const probe = container.querySelector('img')!
  expect(probe.crossOrigin).toBe('anonymous')
  fireEvent.error(probe)
  expect(srcs(container)).toEqual(['/mask.png'])
})

test('icons of a mode are two images, each marked, where the modes differ', () => {
  const { container } = render(
    <Tile name="Books" icons={[{ src: '/l.png', theme: 'light' }, { src: '/d.png', theme: 'dark' }]} size="size-10" />,
  )
  expect([...container.querySelectorAll('img')].map((i) => [i.getAttribute('src'), i.dataset.theme])).toEqual([
    ['/l.png', 'light'],
    ['/d.png', 'dark'],
  ])
})

test('its colour is the ground', () => {
  const { container } = render(<Tile name="Books" color="#ff0000" size="size-10" />)
  expect((container.firstChild as HTMLElement).style.getPropertyValue('--tile-top')).toBe('#ff0000')
})

test('light takes the unthemed artwork where only dark has a maskable icon', () => {
  const { container } = render(
    <Tile name="Books" icons={[icons[0], { ...icons[1], theme: 'dark' }]} size="size-10" />,
  )
  expect(container.querySelector('img[data-theme=light]')?.getAttribute('src')).toBe('/any.png')
  expect(container.querySelector('img[data-theme=dark]')?.getAttribute('src')).toBe('/mask.png')
})

test('a failed image gives way to the next size of the same purpose', () => {
  const { container } = render(
    <Tile name="Books" icons={[{ src: '/192.png', sizes: '192x192' }, icons[0]]} size="size-10" />,
  )
  expect(srcs(container)).toEqual(['/any.png'])
  fireEvent.error(container.querySelector('img')!)
  expect(srcs(container)).toEqual(['/192.png'])
})

test('purposes are separated by ASCII whitespace, and an empty purpose is any', () => {
  const { container } = render(
    <Tile name="Books" icons={[{ ...icons[0], purpose: '  ' }, { ...icons[1], purpose: ' any\tmaskable\n' }]} size="size-10" />,
  )
  expect(srcs(container)).toEqual(['/mask.png'])
  fireEvent.error(container.querySelector('img')!)
  expect(srcs(container)).toEqual(['/any.png'])
})

test('an image that fails gives way to the next, and at the last to the letter', () => {
  const { container } = render(<Tile name="Books" icons={icons} size="size-10" />)
  fireEvent.error(container.querySelector('img')!)
  expect(srcs(container)).toEqual(['/any.png'])
  fireEvent.error(container.querySelector('img')!)
  expect(container.textContent).toBe('B')
})

test("a name that starts with an emoji draws the whole of it as the tile's letter", () => {
  expect(render(<Tile name="🦊 Fox" size="size-10" />).container.textContent).toBe('🦊')
  expect(render(<Tile name="👩‍💻 Desk" size="size-10" />).container.textContent).toBe('👩‍💻')
})
