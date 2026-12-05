// One app identity in the workspace, dock and pickers; the host supplies its artwork or glyph, the shell its material.
import { createContext, useContext, useState, type ReactNode } from 'react'
import type { ImageResource, Entry } from './listed.ts'

export const hue = (name: string) => {
  let h = 0
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
}

/** Which an app's icon is drawn from first: its artwork, or its glyph (the shell's `layout.icons`). */
export const IconsContext = createContext<'artwork' | 'glyph'>('artwork')

// The largest of `sizes`, `any` the largest of all.
const sizeOf = (i: ImageResource) =>
  (i.sizes ?? '').split(' ').reduce((m, s) => Math.max(m, s === 'any' ? Infinity : parseInt(s) || 0), 0)

type Look = { kind: 'image' | 'mask'; src: string } | { kind: 'glyph' | 'fallback'; src?: never }
type Theme = NonNullable<ImageResource['theme']>
type Icon = Pick<Entry, 'tile' | 'icons' | 'icon'>

/** What a tile or a sidebar button draws, in the shell's order for each mode. */
export function AppIcon({ tile, icons = [], icon, fallback }: Icon & { fallback: ReactNode }) {
  const glyphFirst = useContext(IconsContext) === 'glyph',
    [failed, setFailed] = useState<string[]>([])
  const ranked = icons.filter((i) => i.src && !failed.includes(i.src)).sort((a, b) => sizeOf(b) - sizeOf(a))
  const pick = (theme: Theme): Look => {
    const best = (purpose: string) =>
      ranked.find((i) =>
        (!i.theme || i.theme === theme) && (i.purpose?.trim() || 'any').split(/[\t\n\f\r ]+/).includes(purpose),
      )?.src
    const image = tile && !failed.includes(tile) ? tile : best('maskable') ?? best('any')
    if (image && !glyphFirst) return { kind: 'image', src: image }
    if (icon) return { kind: 'glyph' }
    const mask = best('monochrome')
    if (mask) return { kind: 'mask', src: mask }
    return image ? { kind: 'image', src: image } : { kind: 'fallback' }
  }
  const draw = ({ kind, src }: Look, theme?: Theme) => {
    if (kind === 'image' || kind === 'mask') {
      const fail = () => setFailed((f) => [...f, src])
      if (kind === 'mask') return <MaskImage key={theme + src} src={src} theme={theme} onError={fail} />
      return (
        <img key={theme + src} draggable={false} src={src} data-theme={theme} alt="" className="size-full object-cover" onError={fail} />
      )
    }
    return (
      <span data-theme={theme} className="app-glyph flex size-full items-center justify-center [&>svg]:size-full">
        {kind === 'glyph' ? icon : fallback}
      </span>
    )
  }
  const light = pick('light'), dark = pick('dark')
  if (light.kind === dark.kind && light.src === dark.src) return draw(light)
  return <>{draw(light, 'light')}{draw(dark, 'dark')}</>
}

// The first letter as a reader sees it: a whole emoji, flags and families included.
const letters = new Intl.Segmenter()
const first = (name: string) => letters.segment(name)[Symbol.iterator]().next().value?.segment ?? ''

export function Tile({ name, color, size, ...app }: Pick<Entry, 'name' | 'color'> & Icon & { size: string }) {
  const h = hue(name)
  return (
    <span
      aria-hidden
      className={`${size} app-tile @container relative flex shrink-0 items-center justify-center overflow-hidden rounded-(--tile-r)`}
      style={{
        ['--tile-top' as string]: color || `hsl(${h} 70% 61%)`,
        ['--tile-bottom' as string]: color ? `color-mix(in oklab, ${color}, black 30%)` : `hsl(${(h + 35) % 360} 65% 39%)`,
      }}
    >
      <AppIcon {...app} fallback={<span className="text-[38cqw] font-semibold">{first(name).toUpperCase()}</span>} />
    </span>
  )
}

// A monochrome image, drawn in the tile's text colour through its shape. A mask does not report a failure, so the
// address is fetched as an image once too.
function MaskImage({ src, theme, onError }: { src: string; theme?: string; onError(): void }) {
  return (
    <>
      <img crossOrigin="anonymous" src={src} alt="" hidden onError={onError} />
      <span
        data-theme={theme}
        className="app-mask size-full bg-current"
        style={{ mask: `url("${src}") center / contain no-repeat`, WebkitMask: `url("${src}") center / contain no-repeat` }}
      />
    </>
  )
}
