// The types of the document and of a shell, generated from their schemas, the one declaration of each:
// core/document.gen.ts from core/document.schema.json, shells/shell.gen.ts from
// shells/shell.schema.json. Run by `pnpm gen` after a schema changes; the tests fail while a
// generated file is not what its schema gives. A field a schema leaves open is no field of its type,
// and a list's least and most lengths are the schema's alone.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { compile } from 'json-schema-to-typescript'
import { fromDesignTokens } from './tokens.ts'

const here = import.meta.dirname
export const generated = [
  ['core/document.schema.json', 'core/document.gen.ts'],
  ['shells/shell.schema.json', 'shells/shell.gen.ts'],
] as const

/** What the schema at `from` gives, as the generated file's text. */
export async function generate(from: string): Promise<string> {
  const schema = JSON.parse(readFileSync(path.join(here, from), 'utf8'))
  return compile(schema, schema.title, {
    bannerComment: `// Generated from ${path.basename(from)} by gen.ts. Never edited by hand: change the schema and run \`pnpm gen\`.`,
    additionalProperties: false,
    unreachableDefinitions: true,
    enableConstEnums: false,
    ignoreMinAndMaxItems: true,
    style: { semi: false, singleQuote: true, printWidth: 120 },
  })
}

export const semanticFiles = { light: 'semantic.tokens.json', dark: 'semantic.dark.tokens.json' } as const

// A CSS value as a Design Tokens value: a var() an alias; an oklch() or a hex color and a px length the format's
// objects. Any other CSS (a shadow, a gradient, a color-mix()) stays a string, which the format has no type for.
function token(css: string, kind?: string): unknown {
  const alias = css.match(/^var\(--([\w-]+)\)$/)
  if (alias) return `{${alias[1]}}`
  const color = css.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+)(%?))?\)$/)
  if (color)
    return {
      colorSpace: 'oklch',
      components: color.slice(1, 4).map(Number),
      ...(color[4] && { alpha: Number(color[4]) / (color[5] ? 100 : 1) }),
    }
  // A hex color is the format's sRGB color, which keeps the hex beside its components.
  const hex = css.match(/^#([0-9a-f]{6})$/i)
  if (hex) return { colorSpace: 'srgb', components: [0, 2, 4].map((i) => Math.round((parseInt(hex[1].slice(i, i + 2), 16) / 255) * 1e4) / 1e4), hex: css }
  const px = css.match(/^([\d.]+)px$/)
  if (px && kind !== 'css') return { value: Number(px[1]), unit: 'px' }
  return kind === 'scale' ? Number(css) : css
}
// The two values of a CSS light-dark(), or the one value twice.
function modes(css: string): [string, string] {
  const inner = css.match(/^light-dark\((.*)\)$/s)?.[1]
  if (!inner) return [css, css]
  let depth = 0
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '(') depth++
    else if (inner[i] === ')') depth--
    else if (inner[i] === ',' && !depth) return [inner.slice(0, i).trim(), inner.slice(i + 1).trim()]
  }
  return [css, css]
}
// The custom properties a CSS block declares.
const declared = (css: string, opening: string) =>
  Object.fromEntries(
    [...css.slice(css.indexOf(opening), css.indexOf('\n}', css.indexOf(opening))).matchAll(/^\s*(--[\w-]+):\s*(.+?);/gm)].map(
      (m) => [m[1], m[2]],
    ),
  )

/** The desktop's semantic tokens, every custom property a theme or a host's tokens may set, as Design Tokens files (2025.10),
 * light and dark: shadcn's color tokens with the default theme's values, and the shell's tokens with Classic's
 * (desktop.css) and their descriptions (the shell's schema). A host's own file gives these as aliases of its design system's tokens. Generated, as the types are. */
export function semantic(): { light: string; dark: string } {
  const read = (file: string) => readFileSync(path.join(here, file), 'utf8')
  // The default theme is read from its tokens files, the source, and not from themes.json, which is generated from them.
  const colors = fromDesignTokens(
    JSON.parse(read('themes/tokens/default.tokens.json')),
    JSON.parse(read('themes/tokens/default.dark.tokens.json')),
  )
  const style = JSON.parse(read('shells/shell.schema.json')).properties.style.properties as Record<
    string,
    { $ref?: string; allOf?: { $ref?: string }[]; description: string; 'x-range'?: number[] }
  >
  const css = read('desktop.css'),
    classic = declared(css, '\n[data-desktop] {'),
    night = declared(css, '\n.dark {')
  const file = (mode: 0 | 1) => {
    const out: Record<string, unknown> = {
      $description: `The desktop's semantic tokens, ${mode ? 'dark' : 'light'}, in the Design Tokens format's shape. It is not all valid in that format: a token whose default is a CSS expression (a shadow, a gradient, a color-mix(), a percentage) holds it as a string with no $type. shadcn/ui's color tokens, then the shell's. A theme, or a host's own tokens file, gives a value or an alias for any of them.`,
    }
    for (const [name, value] of Object.entries(colors)) out[name.slice(2)] = { $type: 'color', $value: token(modes(value)[mode]) }
    // The three a theme sets beside its colors (the Appearance pane's Corners, Density and Font). Where a theme sets
    // none, the host page's are used; the values here are shadcn/ui's and Tailwind's own defaults.
    Object.assign(out, {
      radius: { $type: 'dimension', $value: { value: 0.625, unit: 'rem' }, $description: "The corners of controls: shadcn/ui's --radius." },
      spacing: { $type: 'dimension', $value: { value: 0.25, unit: 'rem' }, $description: "What every gap and padding is a multiple of: Tailwind's --spacing." },
      'font-sans': { $type: 'fontFamily', $value: ['ui-sans-serif', 'system-ui', 'sans-serif'], $description: 'The font of the desktop and its windows.' },
    })
    for (const [name, { $ref, allOf, description, 'x-range': range }] of Object.entries(style)) {
      const kind = ($ref ?? allOf?.find((a) => a.$ref)?.$ref ?? 'css').split('/').pop()!,
        value = token(mode && night[name] ? night[name] : classic[name], kind)
      const $type = typeof value === 'number' ? 'number' : typeof value === 'object' ? 'dimension' : undefined
      // A size's range, data in the schema, said in its description here, where a token has no other way to say it.
      const said = range ? `${description.replace(/\.$/, '')}; ${range[0]}px to ${range[1]}px.` : description
      out[name.slice(2)] = { ...($type && { $type }), $value: value, $description: said }
    }
    return JSON.stringify(out, null, 2) + '\n'
  }
  return { light: file(0), dark: file(1) }
}

export const themesFile = 'themes/themes.json'

/** The built-in themes, as themes.json's text: one theme for each light and dark pair of files in themes/tokens/, named
 * by the files' name, titled by their $description, with the skin the two give. The default theme comes first, which is
 * the order the pickers show; the rest are in the order of their names, so no list of names is kept to be kept in step. */
export function themes(): string {
  const dir = path.join(here, 'themes/tokens')
  const read = (file: string) => JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as { $description: string }
  const names = readdirSync(dir)
    .filter((f) => f.endsWith('.tokens.json') && !f.endsWith('.dark.tokens.json'))
    .map((f) => f.slice(0, -'.tokens.json'.length))
    .sort((a, b) => Number(b === 'default') - Number(a === 'default') || (a < b ? -1 : a > b ? 1 : 0))
  const all = names.map((name) => {
    const light = read(`${name}.tokens.json`)
    return { name, title: light.$description, skin: fromDesignTokens(light, read(`${name}.dark.tokens.json`)) }
  })
  return JSON.stringify(all, null, 1) + '\n'
}

export const wallpapersFile = 'wallpapers.json',
  wallpapersStyles = 'wallpapers.css'

/** The library's own wallpapers, one stylesheet each in wallpapers/, named by its file: wallpapers.json's text, the
 * list, and wallpapers.css's, the stylesheets joined. aurora, the default, comes first and the rest by name, the order
 * the pickers show, so no list of names is kept to be kept in step. */
export function wallpapers(): { list: string; styles: string } {
  const dir = path.join(here, 'wallpapers')
  const names = readdirSync(dir)
    .filter((f) => f.endsWith('.css'))
    .map((f) => f.slice(0, -'.css'.length))
    .sort((a, b) => Number(b === 'aurora') - Number(a === 'aurora') || (a < b ? -1 : a > b ? 1 : 0))
  return {
    list: JSON.stringify(names.map((name) => ({ name, title: name[0].toUpperCase() + name.slice(1) }))) + '\n',
    styles:
      '/* Generated from wallpapers/ by gen.ts. Never edited by hand: change a wallpaper\'s file and run `pnpm gen`. */\n' +
      names.map((name) => readFileSync(path.join(dir, `${name}.css`), 'utf8')).join(''),
  }
}

if (process.argv[1] === import.meta.filename) {
  for (const [from, to] of generated) writeFileSync(path.join(here, to), await generate(from))
  writeFileSync(path.join(here, themesFile), themes())
  const { list, styles } = wallpapers()
  writeFileSync(path.join(here, wallpapersFile), list)
  writeFileSync(path.join(here, wallpapersStyles), styles)
  const made = semantic()
  for (const mode of ['light', 'dark'] as const) writeFileSync(path.join(here, semanticFiles[mode]), made[mode])
}
