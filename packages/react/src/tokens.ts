// A Design Tokens file (the W3C community group's format, 2025.10) as skin entries: each token is
// the custom property of its path, `color.primary` as `--color-primary`, and an alias is a var() of
// the token it names. The format's earlier spelling, `value` and `type`, is read too: it is what the
// Tokens Studio plugin exports from Figma. A design tool's export, or a file a model writes in the format it knows,
// becomes a skin with no knowledge of this library. Give the light file and the dark one for both modes.
import type { Skin } from './core/index.ts'

type Group = { [key: string]: unknown }
const functions = ['hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch']
// A token's path as a custom property's name: the ASCII a name may not hold (a space, an ampersand) is a hyphen;
// everything past ASCII a name may hold as it is.
const property = (path: string[]) => `--${path.map((name) => name.replace(/[^\w\u0080-\u{10ffff}-]+/gu, '-')).join('-')}`

// A value with each `{ "$ref": "#/path/to/part" }` in it replaced by what the pointer names in the file, as the
// format allows a value's part to be another token's. One that names nothing leaves that part out.
// ponytail: a pointer copies what it names, so what is copied is counted: a file's pointers go 16 deep and copy a
// hundred thousand values in all, and one whose pointers go in a ring or fan out ends, the rest left out; no
// `~0`/`~1` escapes.
type Left = { copied: number }
function resolved(value: unknown, root: Group, left: Left, depth = 0): unknown {
  if (depth && left.copied-- <= 0) return undefined
  if (Array.isArray(value)) return value.map((v) => resolved(v, root, left, depth))
  if (!value || typeof value !== 'object') return value
  const ref = (value as { $ref?: unknown }).$ref
  if (typeof ref !== 'string')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolved(v, root, left, depth)]))
  if (depth >= 16 || !ref.startsWith('#/')) return undefined
  const named = ref
    .slice(2)
    .split('/')
    .reduce<unknown>((at, key) => (at && typeof at === 'object' ? (at as Group)[key] : undefined), root)
  return resolved(named, root, left, depth + 1)
}

// A token's value as CSS, by its type.
function css(value: unknown, type?: string): string | undefined {
  if (typeof value === 'string') {
    const alias = value.match(/^\{([^}]+)\}$/)
    return alias ? `var(${property(alias[1].split('.'))})` : value
  }
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value) && type === 'fontFamily')
    return value.map((f) => (/^[\w-]+$/.test(f) ? f : JSON.stringify(f))).join(', ')
  if (!value || typeof value !== 'object') return
  const v = value as { colorSpace?: string; components?: unknown[]; alpha?: number; hex?: string; value?: number; unit?: string }
  // An opaque sRGB color that keeps its hex is written as that hex, as its author wrote it.
  if (v.colorSpace === 'srgb' && typeof v.hex === 'string' && /^#[0-9a-f]{6}$/i.test(v.hex) && (v.alpha ?? 1) === 1) return v.hex
  if (typeof v.colorSpace === 'string' && Array.isArray(v.components)) {
    const parts = `${v.components.join(' ')}${v.alpha === undefined || v.alpha === 1 ? '' : ` / ${v.alpha}`}`
    return functions.includes(v.colorSpace) ? `${v.colorSpace}(${parts})` : `color(${v.colorSpace} ${parts})`
  }
  if (typeof v.value === 'number' && typeof v.unit === 'string') return `${v.value}${v.unit}`
}

function entries(
  group: Group,
  path: string[],
  type: string | undefined,
  out: Skin,
  root: Group = group,
  left: Left = { copied: 100_000 },
): Skin {
  const legacy = !('$value' in group) && 'value' in group && typeof group.type === 'string'
  const own = typeof group.$type === 'string' ? group.$type : legacy ? (group.type as string) : type
  if ('$value' in group || legacy) {
    const value = css(resolved(legacy ? group.value : group.$value, root, left), own)
    if (value !== undefined) out[property(path)] = value
    return out
  }
  for (const [name, child] of Object.entries(group))
    if (!name.startsWith('$') && child && typeof child === 'object') entries(child as Group, [...path, name], own, out, root, left)
  return out
}

/** The tokens as skin entries; with `dark`, a token whose values differ takes both in light-dark(). A token of a type with no single CSS value (a shadow, a border, a typography) is left out. */
export function fromDesignTokens(tokens: unknown, dark?: unknown): Skin {
  const light = entries((tokens ?? {}) as Group, [], undefined, {})
  if (!dark) return light
  const other = entries(dark as Group, [], undefined, {})
  // A token of the dark file alone is left out: one value for both modes, it would be dark's in light too.
  return Object.fromEntries(
    Object.entries(light).map(([k, v]) => [k, k in other && other[k] !== v ? `light-dark(${v}, ${other[k]})` : v]),
  )
}
