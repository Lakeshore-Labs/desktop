import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromColor, fromRegistryItem, tokensOf, withoutLook, withTheme } from './theme.ts'

test('the skin\'s custom properties alone are set on the desktop', () => {
  assert.deepEqual(tokensOf({ mode: 'light', wallpaper: 'ink', '--primary': 'blue' }), { '--primary': 'blue' })
})

test('a theme from a shadcn registry, as tweakcn serves one, is a theme here: both modes in light-dark()', () => {
  const item = {
    $schema: 'https://ui.shadcn.com/schema/registry-item.json',
    name: 'amber-minimal',
    type: 'registry:style',
    cssVars: {
      theme: { 'font-sans': 'Inter, sans-serif', radius: '0.375rem' },
      light: { background: 'oklch(1 0 0)', primary: 'oklch(0.77 0.16 70)', radius: '0.375rem' },
      dark: { background: 'oklch(0.2 0 0)', primary: 'oklch(0.77 0.16 70)' },
    },
  }
  assert.deepEqual(fromRegistryItem(item), {
    name: 'amber-minimal',
    title: 'Amber Minimal',
    skin: {
      '--font-sans': 'Inter, sans-serif',
      '--radius': '0.375rem',
      '--background': 'light-dark(oklch(1 0 0), oklch(0.2 0 0))',
      '--primary': 'oklch(0.77 0.16 70)',
    },
  })
  assert.equal(fromRegistryItem({ name: 'x' }), undefined, 'an item with no colors is no theme')
  // light-dark() takes colors alone: a shadow or a length that differs by mode keeps its light value, which is valid.
  // A named color is a color; a font's name is not.
  assert.equal(fromRegistryItem({ name: 'n', cssVars: { light: { primary: 'red' }, dark: { primary: 'RebeccaPurple' } } })!.skin['--primary'], 'light-dark(red, RebeccaPurple)')
  const light = { background: '#fff', 'shadow-sm': '0px 2px 4px hsl(0 0% 0% / 0.4)', 'shadow-blur': '4px', 'font-sans': 'Inter', 'shadow-2xs': 'rgb(0 0 0 / .1) 0 1px 2px, rgb(0 0 0 / .2)' }
  const dark = { background: '#000', 'shadow-sm': '0px 2px 5px hsl(0 0% 0% / 0.6)', 'shadow-blur': '5px', 'font-sans': 'Poppins', 'shadow-2xs': 'rgb(0 0 0 / .3) 0 1px 2px, rgb(0 0 0 / .4)' }
  assert.deepEqual(fromRegistryItem({ name: 'doom', cssVars: { light, dark } })!.skin, { ...Object.fromEntries(Object.entries(light).map(([k, v]) => [`--${k}`, v])), '--background': 'light-dark(#fff, #000)' })
})

test('one color picked changes the tokens drawn from it alone; the others keep what they are', () => {
  const picked = fromColor('primary', '#ff0000')
  assert.ok(picked['--primary']?.includes('#ff0000'))
  assert.equal(fromColor('primary', '#ffee00')['--primary-foreground'], '#111111') // dark text on yellow
  for (const other of ['--background', '--foreground', '--accent']) assert.equal(picked[other], undefined, other)
})

test("the defaults restored take away the look (the theme, the colours, every token) and keep the user's other settings", () => {
  const settings = { mode: 'dark', wallpaper: 'lake', sidebar: 'full', shell: 'classic' }
  const looked = withTheme(settings, { name: 'ink', skin: { '--primary': '#000' } })
  assert.deepEqual(withoutLook({ ...looked, 'color-primary': '#f00', '--radius': '0rem' }), settings)
})

test('a theme applied replaces the look before it: the last theme, the colours picked and the tokens', () => {
  const skin = withTheme({ mode: 'dark', theme: 'ocean', '--bar-h': '100px', 'color-primary': '#f00' }, { name: 'ink', skin: { '--primary': '#000' } })
  assert.deepEqual(skin, { mode: 'dark', theme: 'ink', '--primary': '#000' })
})
