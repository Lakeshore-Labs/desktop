// The skin's theme. A skin is a flat map of strings: every key that starts `--` is a CSS custom
// property set on the desktop's element, so a theme is shadcn's tokens (--primary, --radius, ...)
// or a shell's (--bar-h, ...), and a value for both modes is CSS's own light-dark(). `mode` is
// light, dark, or the host page's; `wallpaper` is a listed wallpaper's name (wallpaper.ts).
import type { Skin } from './core/index.ts'
import derived from './themes/derived.json' with { type: 'json' }

/** A named skin a user may choose: its entries are laid over theirs. */
export type Theme = { name: string; title: string; skin: Skin }
export type Colors = { primary: string; accent: string; background: string; foreground: string }

// A CSS color written alone: a hex, one color function that is the whole value, or one of CSS's named colors
// (CSS Color 4, with transparent and currentcolor). A font's name or a list of shadows is none.
const named = new Set(
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor'.split(' '),
)
const functional = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(([^()]|\([^()]*\))*\))$/i
const color = { test: (value: string) => functional.test(value) || named.has(value.toLowerCase()) }

/** A theme from a shadcn registry item (ui.shadcn.com/schema/registry-item.json), the format a theme made in a visual
 * editor such as tweakcn is served in: its `cssVars` for the theme, light and dark, which are shadcn's own names, as a
 * skin. Nothing is fetched here; the host or the user's page reads the item from where it is kept. */
export function fromRegistryItem(item: unknown): Theme | undefined {
  const { name, title, cssVars } = (item ?? {}) as {
    name?: string
    title?: string
    cssVars?: Partial<Record<'theme' | 'light' | 'dark', Record<string, string>>>
  }
  if (typeof name !== 'string' || !cssVars?.light) return
  const { theme = {}, light, dark = {} } = cssVars
  const both = Object.keys({ ...light, ...dark }).map((k) => {
    const l = light[k] ?? dark[k],
      d = dark[k] ?? light[k]
    // ponytail: a value that is no color and differs by mode keeps its light value; a skin has one map for both modes.
    return [`--${k}`, l === d || !color.test(l) || !color.test(d) ? l : `light-dark(${l}, ${d})`]
  })
  return {
    name,
    title: title ?? name.replace(/(^|-)(\w)/g, (_, dash, c) => (dash && ' ') + c.toUpperCase()),
    skin: Object.fromEntries([...Object.entries(theme).map(([k, v]) => [`--${k}`, v]), ...both]),
  }
}

/** The skin's custom properties, as an element's style takes them. */
export const tokensOf = (skin: Skin): Record<string, string> =>
  Object.fromEntries(Object.entries(skin).filter(([k]) => k.startsWith('--')))

// WCAG's relative luminance of #rrggbb (what a color input gives), to choose the text drawn on a color.
const luminance = (hex: string) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
const on = (color: string) => (1.05 / (luminance(color) + 0.05) >= (luminance(color) + 0.05) / 0.05585 ? '#ffffff' : '#111111')

/** The tokens drawn from one of the four colors alone (themes/derived.json), and the text drawn on it: what picking
 * that color changes, every other token kept as it is. */
export function fromColor(role: keyof Colors, value: string): Skin {
  const inputs: Record<string, string> = { [role]: value, [`on${role[0].toUpperCase()}${role.slice(1)}`]: on(value) }
  return Object.fromEntries(
    Object.entries(derived)
      .filter(([, template]) => [...template.matchAll(/\{(\w+)\}/g)].every(([, k]) => k in inputs))
      .map(([token, template]) => [token, template.replace(/\{(\w+)\}/g, (_, k) => inputs[k])]),
  )
}

// The skin is the user's layer over the host's look, which comes from the shell's tokens, the themes and the wallpapers
// it gives (props, never the document): so the look a user gave is every key of it that is a theme's, a colour picked, or
// a token, and Restore defaults takes those away, as a settings editor's reset clears the user's layer.
const isLook = (k: string) => k === 'theme' || k.startsWith('color-') || k.startsWith('--')

/** A skin without the look the user gave it: the theme, the colours and every token go; the mode, the wallpaper, the
 * shell and the sidebars' form stay. */
export const withoutLook = (skin: Skin): Skin => Object.fromEntries(Object.entries(skin).filter(([k]) => !isLook(k)))

/** A skin with `theme` applied: the look before it is replaced, everything else kept. */
export const withTheme = (skin: Skin, theme: { name: string; skin: Skin }): Skin => ({
  ...withoutLook(skin),
  ...theme.skin,
  theme: theme.name,
})

// The host page's scheme is the class dark on its root, as shadcn's themes have it.
export const hostDark = {
  get: () => document.documentElement.classList.contains('dark'),
  subscribe(changed: () => void) {
    const observer = new MutationObserver(changed)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  },
}
