import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkShell, shells } from './shell.ts'

const [classic] = shells

test('the shipped shells have no faults', () => {
  assert.equal(shells.length, 11)
  for (const s of shells) assert.deepEqual(checkShell(s), [], s.name)
})

test('a fault names its field and what is wrong with it', () => {
  const faultsOf = (s: object) => checkShell({ ...classic, ...s })
  assert.deepEqual(faultsOf({ layout: { ...classic.layout, bar: 'middle' } }), [
    'shell.layout.bar: Instance does not match any of ["top","bottom","left","island"].',
  ])
  assert.deepEqual(faultsOf({ style: { '--bar-colour': 'red' } }), ['shell.style.--bar-colour is no field here.'])
  assert.deepEqual(faultsOf({ style: { '--bar-h': '400px' } }), ['shell.style.--bar-h is 400px; it must be from 16px to 120px.'])
  assert.deepEqual(faultsOf({ style: { '--bar-h': '4em' } }), ['shell.style.--bar-h: String does not match pattern.'])
})

test('a string field missing, not a string, or empty, is named so', () => {
  const faultsOf = (s: object) => checkShell({ ...classic, ...s })
  const { name: _, ...nameless } = classic
  assert.deepEqual(checkShell(nameless), ['shell.name is missing.'])
  assert.ok(faultsOf({ name: '' }).includes('shell.name: String is too short (0 < 1).'))
  assert.deepEqual(faultsOf({ style: { '--bar-r': 3 } }), ['shell.style.--bar-r: Instance type "number" is invalid. Expected "string".'])
})

test('a field named as one every object inherits is no field of a shell', () => {
  assert.deepEqual(checkShell({ ...classic, constructor: 'x' }), ['shell.constructor is no field here.'])
})

test("a shell suggests only what a skin reads: a mode, a wallpaper the library draws, and custom properties", async () => {
  const { presets } = await import('./wallpaper.ts')
  for (const s of shells) {
    // Suggesting nothing, a shell has no suggests: the button that applies them would change nothing.
    if (s.suggests) assert.ok(Object.keys(s.suggests).length, `${s.name} suggests nothing`)
    for (const key of Object.keys(s.suggests ?? {})) assert.match(key, /^(--.+|mode|wallpaper)$/, `${s.name}: ${key}`)
    const wallpaper = s.suggests?.wallpaper
    if (wallpaper) assert.ok(presets.some((w) => w.name === wallpaper), `${s.name}: ${wallpaper}`)
  }
  // The shells whose look is their own artwork suggest it, as a wallpaper of their name.
  for (const name of ['cairn', 'nacre', 'sounder']) assert.equal(shells.find((s) => s.name === name)?.suggests?.wallpaper, name)
  assert.ok(checkShell({ ...classic, suggests: { mode: 'sepia' } }).length)
  // A key no skin reads is refused by the schema itself.
  assert.ok(checkShell({ ...classic, suggests: { background: 'red' } }).length)
  assert.deepEqual(checkShell({ ...classic, suggests: { '--primary': 'red', wallpaper: 'dawn' } }), [])
})

test("a dock of strips keeps from windows the launcher's height too, which stands in it a tile tall", async () => {
  const { insetsFor } = await import('./shell.ts')
  const strips = {
    ...classic,
    layout: { ...classic.layout, dock: 'bottom' as const, items: 'strips' as const, bar: 'top' as const },
    style: { ...classic.style, '--tile': '52px', '--dock-pad': '10px', '--dock-inset': '10px', '--bar-h': '0px', '--bar-inset': '0px' },
  }
  assert.ok(insetsFor(strips).bottom >= 52 + 2 * 10, String(insetsFor(strips).bottom))
})
