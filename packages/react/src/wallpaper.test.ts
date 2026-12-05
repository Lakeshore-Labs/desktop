import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawn, presets, wallpaperNamed, type Wallpaper } from './wallpaper.ts'

const seal: Wallpaper = { name: 'seal', title: 'Seal', background: 'url("https://host.test/seal.svg") center / 40vmin no-repeat' }

test("the library's wallpapers are drawn by their stylesheet; a host's by the background it gives", () => {
  assert.deepEqual(drawn(presets[0]), { className: 'wallpaper-aurora' })
  assert.deepEqual(drawn(seal), { className: '', style: { background: seal.background } })
})

test('a wallpaper is chosen by name, and a name not listed is drawn as the first, as a shell is', () => {
  const given = [seal, presets.find((w) => w.name === 'ink')!]
  assert.equal(wallpaperNamed(given, 'ink'), presets.find((w) => w.name === 'ink')!)
  assert.equal(wallpaperNamed(given, 'dawn'), seal)
  assert.equal(wallpaperNamed(given, undefined), seal)
  // A host that lists none has no wallpaper drawn.
  assert.deepEqual(drawn(wallpaperNamed([], 'ink')), { className: '' })
})
