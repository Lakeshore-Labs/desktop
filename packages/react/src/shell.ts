// The shell the desktop is drawn with, one for every workspace (the skin's `shell`): a name, a title, layout choices and style tokens, plain data
// in shells/. The tokens are desktop.css's, Classic's values on the desktop's element; a shell sets there only those it
// changes, and a skin over those (desktop.tsx).
import { faultsOf } from './core/schema.ts'
import type { Geometry, Skin } from './core/index.ts'
import semantic from './semantic.tokens.json' with { type: 'json' }
import { tokensOf } from './theme.ts'
import { view } from './view.ts'
import barFile from './shells/bar.json' with { type: 'json' }
import cairnFile from './shells/cairn.json' with { type: 'json' }
import classicFile from './shells/classic.json' with { type: 'json' }
import halFile from './shells/hal.json' with { type: 'json' }
import halcyonFile from './shells/halcyon.json' with { type: 'json' }
import islandFile from './shells/island.json' with { type: 'json' }
import liquidFile from './shells/liquid.json' with { type: 'json' }
import nacreFile from './shells/nacre.json' with { type: 'json' }
import ninetyfiveFile from './shells/ninetyfive.json' with { type: 'json' }
import type { Shell, Style } from './shells/shell.gen.ts'
import schema from './shells/shell.schema.json' with { type: 'json' }
import sounderFile from './shells/sounder.json' with { type: 'json' }
import spineFile from './shells/spine.json' with { type: 'json' }

export type { Layout, Shell } from './shells/shell.gen.ts'

// The faults in a shell file, a sentence each naming the field and what is wrong; none for a good one. By
// shells/shell.schema.json's rules, and a size's range, the `x-range` its token gives, which JSON Schema cannot check of
// a string ("32px").
const ranges = Object.entries(schema.properties.style.properties as Record<string, { 'x-range'?: number[] }>).flatMap(
  ([k, rule]) => (rule['x-range'] ? [[k, rule['x-range']] as const] : []),
)
export const checkShell = (s: unknown): string[] => {
  const faults = faultsOf(schema, s, 'shell').map((f) => f.says)
  const style = (s as { style?: Record<string, unknown> } | null)?.style
  for (const [k, [least, most]] of ranges) {
    const v = style?.[k]
    if (typeof v === 'string' && /^\d+px$/.test(v) && !(parseInt(v) >= least && parseInt(v) <= most))
      faults.push(`shell.style.${k} is ${v}; it must be from ${least}px to ${most}px.`)
  }
  return faults
}

// A file with faults stops the module loading, its faults listed, so a bad shell never ships.
const files = {
  classic: classicFile,
  liquid: liquidFile,
  hal: halFile,
  spine: spineFile,
  bar: barFile,
  ninetyfive: ninetyfiveFile,
  island: islandFile,
  halcyon: halcyonFile,
  sounder: sounderFile,
  nacre: nacreFile,
  cairn: cairnFile,
}
const shellOf = ([file, s]: [string, unknown]): Shell => {
  const faults = checkShell(s)
  if (faults.length) throw new Error(`shells/${file}.json is no shell:\n${faults.join('\n')}`)
  return s as Shell
}
/** Every shipped shell, Classic first. */
export const shells: Shell[] = Object.entries(files).map(shellOf)
/** The shell the skin names, else the first given, with the skin's tokens over its own: the shell the desktop draws. */
export const shellNamed = (given: Shell[], skin: Skin): Shell => {
  const s = given.find((s) => s.name === skin.shell) ?? given[0]
  return { ...s, style: { ...s.style, ...tokensOf(skin) } }
}

// A size token in px: the shell's, else desktop.css's (by the semantic tokens file generated from it).
// Only size tokens are read, so each is a dimension there.
const pxOf = (s: Shell) => (k: keyof Style) => parseFloat(s.style[k] ?? `${semantic[k.slice(2) as 'tile'].$value.value}`) || 0

/** A strip's thickness in the dock, as a share of `--tile`, its length. */
export const STRIP = 0.45

// The space the chrome keeps, in px, from the layout and the size tokens. A dock that rises from the
// edge keeps none from windows, which it rises over, but keeps its space from the grid, as it stands
// risen over a desktop with no window.
export const insetsFor = (s: Shell, grid = false) => {
  const px = pxOf(s)
  const { bar, dock, items } = s.layout
  const barSpan = px('--bar-h') + 2 * px('--bar-inset')
  // A dock of strips still holds the launcher's button, a tile thick, which is thicker than its strips.
  const dockSpan = (items === 'strips' ? px('--tile') : px('--tile') + 2 * px('--dock-pad')) + 2 * px('--dock-inset')
  return {
    top: bar === 'top' || bar === 'island' ? barSpan : bar === 'left' ? px('--heading-h') : 0,
    bottom: (bar === 'bottom' ? barSpan : 0) + (dock === 'bottom' || (grid && dock === 'edge') ? dockSpan : 0),
    left: (bar === 'left' ? barSpan : 0) + (dock === 'left' ? dockSpan : 0),
  }
}

/** The gap between and around windows arranged side by side, in px. */
export const gapOf = (s: Shell): number => pxOf(s)('--window-gap')
/** The area, gap and arranging a shell's windows are laid out in now: the screen less what its chrome keeps. */
export const geometryOf = (s: Shell): Geometry => {
  const k = insetsFor(s)
  return {
    area: { ...k, width: view.w - k.left, height: view.h - k.top - k.bottom },
    gap: gapOf(s),
    automatic: s.layout.arrange === 'columns',
  }
}

/** The host's shells and then the user's own: those that keep the schema and take no host shell's name. */
export const withOwn = (given: Shell[], own: unknown[] = []): Shell[] => [
  ...given,
  ...(own.filter(
    (s) => !checkShell(s).length && !given.some((g) => g.name === (s as Shell).name),
  ) as Shell[]),
]
