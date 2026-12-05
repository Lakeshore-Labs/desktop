// The contrast of text on its surface in each of the 49 themes, in light and in dark, by WCAG 2.x: the ratio of the
// relative luminances of the two colors, each converted from OKLCH (or hex) to sRGB and clipped to the gamut. Every
// pair is held to 4.5:1, WCAG AA for text, but those in `known`, which are the shortfalls there are today, each held
// to the ratio it has and no lower. Fixing a theme raises its ratio: the test then asks for the entry to be removed
// from `known` (or its ratio raised), so the table only ever shrinks.
import assert from 'node:assert/strict'
import test from 'node:test'
import { themes } from './index.ts'

type Rgb = [number, number, number]
type Mode = 'light' | 'dark'

const PAIRS: [text: string, surface: string][] = [
  ['foreground', 'background'],
  ['card-foreground', 'card'],
  ['popover-foreground', 'popover'],
  ['primary-foreground', 'primary'],
  ['secondary-foreground', 'secondary'],
  ['muted-foreground', 'muted'],
  ['accent-foreground', 'accent'],
  ['sidebar-foreground', 'sidebar'],
]
const AA = 4.5

// The split of `a, b` at the one comma not inside parentheses.
const splitTop = (s: string): string[] => {
  const out: string[] = []
  let depth = 0,
    from = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (s[i] === ',' && depth === 0) {
      out.push(s.slice(from, i).trim())
      from = i + 1
    }
  }
  out.push(s.slice(from).trim())
  return out
}

const oklchToRgb = (L: number, C: number, h: number): Rgb => {
  const a = C * Math.cos((h * Math.PI) / 180),
    b = C * Math.sin((h * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return lin.map((v) => Math.min(1, Math.max(0, v))) as Rgb // Clipped to the gamut, still linear.
}
const linearOfByte = (n: number) => {
  const c = n / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** A color token's linear sRGB in a mode, following var() and light-dark(); throws on what it cannot read. */
const resolve = (skin: Record<string, string>, name: string, mode: Mode, seen: string[] = []): Rgb => {
  const value = skin[`--${name}`]
  if (value === undefined) throw new Error(`--${name} is not set`)
  if (seen.includes(name)) throw new Error(`--${name} refers to itself`)
  return parse(skin, value.trim(), mode, [...seen, name])
}
const parse = (skin: Record<string, string>, v: string, mode: Mode, seen: string[]): Rgb => {
  let m = v.match(/^light-dark\((.*)\)$/s)
  if (m) {
    const parts = splitTop(m[1])
    if (parts.length !== 2) throw new Error(`light-dark() takes two values: ${v}`)
    return parse(skin, parts[mode === 'light' ? 0 : 1], mode, seen)
  }
  if ((m = v.match(/^var\(\s*--([\w-]+)\s*\)$/))) return resolve(skin, m[1], mode, seen)
  if ((m = v.match(/^oklch\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+%?)\s*)?\)$/))) {
    // A color that is not opaque has no contrast of its own: it would have to be laid over what is behind it.
    if (m[4] !== undefined && parseFloat(m[4]) / (m[4].endsWith('%') ? 100 : 1) < 1) throw new Error(`a color with an alpha cannot be measured: ${v}`)
    const L = m[1].endsWith('%') ? parseFloat(m[1]) / 100 : parseFloat(m[1])
    const C = m[2].endsWith('%') ? (parseFloat(m[2]) / 100) * 0.4 : parseFloat(m[2])
    const rgb = oklchToRgb(L, C, parseFloat(m[3]))
    if (rgb.some(Number.isNaN)) throw new Error(`not a color: ${v}`)
    return rgb
  }
  if ((m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i))) {
    const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
    return [0, 2, 4].map((i) => linearOfByte(parseInt(hex.slice(i, i + 2), 16))) as Rgb
  }
  throw new Error(`cannot read the color ${v}`)
}

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b
export const ratio = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// The pairs that fall short of 4.5:1 today, by "theme mode text/surface", with the ratio each has, rounded down to two places. A pair here may not get worse than its ratio.
const known: Record<string, number> = {
  'amethyst-haze light primary-foreground/primary': 3.64,
  'amethyst-haze light muted-foreground/muted': 3.84,
  'bold-tech light primary-foreground/primary': 4.16,
  'bold-tech dark primary-foreground/primary': 4.16,
  'bubblegum light primary-foreground/primary': 4.00,
  'bubblegum light muted-foreground/muted': 3.03,
  'bubblegum dark accent-foreground/accent': 2.54,
  'candyland light muted-foreground/muted': 3.53,
  'candyland dark muted-foreground/muted': 3.87,
  'catppuccin light muted-foreground/muted': 3.73,
  'catppuccin light accent-foreground/accent': 2.81,
  'claude light primary-foreground/primary': 3.85,
  'claude light muted-foreground/muted': 3.08,
  'claude dark primary-foreground/primary': 3.15,
  'claymorphism light primary-foreground/primary': 4.37,
  'claymorphism light muted-foreground/muted': 3.83,
  'clean-slate light primary-foreground/primary': 4.37,
  'clean-slate light muted-foreground/muted': 4.45,
  'cyberpunk light primary-foreground/primary': 3.47,
  'cyberpunk dark primary-foreground/primary': 3.47,
  'cyberpunk dark muted-foreground/muted': 4.40,
  'darkmatter light primary-foreground/primary': 3.11,
  'darkmatter light muted-foreground/muted': 4.39,
  'darkmatter dark muted-foreground/muted': 4.48,
  'doom-64 light muted-foreground/muted': 4.41,
  'doom-64 light accent-foreground/accent': 4.07,
  'doom-64 dark primary-foreground/primary': 4.19,
  'elegant-luxury dark accent-foreground/accent': 4.40,
  'github dark muted-foreground/muted': 4.22,
  'graphite light muted-foreground/muted': 4.13,
  'graphite dark muted-foreground/muted': 3.57,
  'kodama-grove light primary-foreground/primary': 2.83,
  'kodama-grove light muted-foreground/muted': 2.73,
  'kodama-grove dark muted-foreground/muted': 3.72,
  'midnight-bloom light muted-foreground/muted': 2.90,
  'midnight-bloom light accent-foreground/accent': 3.18,
  'midnight-bloom dark muted-foreground/muted': 3.87,
  'midnight-bloom dark accent-foreground/accent': 2.38,
  'mocha-mousse light primary-foreground/primary': 3.87,
  'mocha-mousse light secondary-foreground/secondary': 2.22,
  'mocha-mousse light muted-foreground/muted': 3.23,
  'mocha-mousse dark secondary-foreground/secondary': 4.47,
  'mocha-mousse dark muted-foreground/muted': 4.11,
  'modern-minimal light primary-foreground/primary': 3.72,
  'modern-minimal dark primary-foreground/primary': 3.72,
  'mono light muted-foreground/muted': 4.44,
  'nature dark accent-foreground/accent': 3.38,
  'neo-brutalism light primary-foreground/primary': 3.66,
  'northern-lights light primary-foreground/primary': 3.03,
  'northern-lights light secondary-foreground/secondary': 3.02,
  'northern-lights light muted-foreground/muted': 3.53,
  'northern-lights dark primary-foreground/primary': 3.03,
  'northern-lights dark secondary-foreground/secondary': 3.21,
  'northern-lights dark muted-foreground/muted': 3.87,
  'northern-lights dark accent-foreground/accent': 2.38,
  'notebook dark secondary-foreground/secondary': 3.79,
  'notebook dark muted-foreground/muted': 3.66,
  'ocean-breeze light primary-foreground/primary': 2.30,
  'ocean-breeze light muted-foreground/muted': 4.45,
  'ocean-breeze dark muted-foreground/muted': 3.00,
  'ocean-breeze dark accent-foreground/accent': 4.04,
  'pastel-dreams light primary-foreground/primary': 2.71,
  'pastel-dreams light muted-foreground/muted': 4.16,
  'perpetuity light primary-foreground/primary': 4.47,
  'perpetuity light muted-foreground/muted': 4.01,
  'quantum-rose light primary-foreground/primary': 4.49,
  'quantum-rose light muted-foreground/muted': 4.04,
  'retro-arcade light secondary-foreground/secondary': 3.20,
  'retro-arcade dark secondary-foreground/secondary': 3.20,
  'retro-arcade dark muted-foreground/muted': 2.05,
  'sage-garden light primary-foreground/primary': 3.40,
  'sage-garden light muted-foreground/muted': 3.87,
  'soft-pop light secondary-foreground/secondary': 2.48,
  'solar-dusk light muted-foreground/muted': 4.07,
  'solar-dusk dark primary-foreground/primary': 2.85,
  'spotify light primary-foreground/primary': 3.08,
  'starry-night light accent-foreground/accent': 2.65,
  'starry-night dark muted-foreground/muted': 4.16,
  'stripe dark primary-foreground/primary': 4.33,
  'sunset-horizon light primary-foreground/primary': 2.45,
  'sunset-horizon light secondary-foreground/secondary': 4.37,
  'sunset-horizon light muted-foreground/muted': 4.40,
  'sunset-horizon dark primary-foreground/primary': 2.45,
  'tangerine light primary-foreground/primary': 3.61,
  'tangerine dark primary-foreground/primary': 3.61,
  'twitter light primary-foreground/primary': 2.96,
  'twitter light accent-foreground/accent': 2.48,
  'twitter dark primary-foreground/primary': 2.96,
  'twitter dark muted-foreground/muted': 3.81,
  'vintage-paper light primary-foreground/primary': 3.70,
  'vintage-paper light muted-foreground/muted': 4.01,
  'violet-bloom light accent-foreground/accent': 4.27,
  'violet-bloom dark primary-foreground/primary': 4.12,
  'windows98 light foreground/background': 4.39,
  'windows98 dark foreground/background': 4.39,
  'windows98 dark muted-foreground/muted': 3.94,
}

// A ratio rounded down to two places, so that a listed ratio is never above the one it has.
const down = (n: number) => Math.floor(n * 100) / 100

const measured = new Map<string, number>()
const unreadable: string[] = []
for (const theme of themes)
  for (const mode of ['light', 'dark'] as const)
    for (const [text, surface] of PAIRS) {
      const key = `${theme.name} ${mode} ${text}/${surface}`
      try {
        measured.set(key, ratio(resolve(theme.skin, text, mode), resolve(theme.skin, surface, mode)))
      } catch (e) {
        unreadable.push(`${key}: ${(e as Error).message} (value ${theme.skin[`--${text}`]} on ${theme.skin[`--${surface}`]})`)
      }
    }

test('the 49 themes give 8 pairs in two modes, all of which can be read', () => {
  assert.equal(themes.length, 49)
  assert.deepEqual(unreadable, [])
  assert.equal(measured.size, 49 * 2 * PAIRS.length)
})

test('text on its surface is at least 4.5:1, but where a pair is known to fall short, which may not get worse', () => {
  const faults: string[] = []
  for (const [key, got] of measured) {
    const floor = known[key]
    if (floor === undefined) {
      if (got < AA) faults.push(`${key} is ${got.toFixed(2)}:1, under ${AA}:1`)
    } else if (down(got) < floor) faults.push(`${key} is ${got.toFixed(2)}:1, worse than the ${floor}:1 it is known at`)
  }
  assert.deepEqual(faults, [])
})

test('a pair listed as known to fall short does fall short, and as far as it says', () => {
  const faults: string[] = []
  for (const [key, floor] of Object.entries(known)) {
    const got = measured.get(key)
    if (got === undefined) faults.push(`${key} is listed but is not a pair`)
    else if (got >= AA) faults.push(`${key} is ${got.toFixed(2)}:1 and no longer falls short: remove it from the list`)
    else if (down(got) > floor) faults.push(`${key} is ${got.toFixed(2)}:1, better than the ${floor}:1 listed: raise it`)
  }
  assert.deepEqual(faults, [])
})

// Run with CONTRAST_REPORT=1 to print every pair under 4.5:1 as a line of the `known` table.
if (process.env.CONTRAST_REPORT)
  for (const [key, got] of measured) if (got < AA) console.log(`  '${key}': ${down(got).toFixed(2)},`)
