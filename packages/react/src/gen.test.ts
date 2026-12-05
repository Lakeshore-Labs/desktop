import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { generate, generated, semantic, semanticFiles, themes, themesFile, wallpapers, wallpapersFile, wallpapersStyles } from './gen.ts'
import { fromDesignTokens } from './tokens.ts'

test('every generated type is what its schema gives', async () => {
  for (const [from, to] of generated)
    assert.equal(
      readFileSync(path.join(import.meta.dirname, to), 'utf8'),
      await generate(from),
      `${to} is not what ${from} gives: run pnpm gen`,
    )
})

test("the semantic tokens files are what the default theme, the shell's schema and desktop.css give, and read back as those values", () => {
  const here = import.meta.dirname
  const made = semantic()
  for (const mode of ['light', 'dark'] as const)
    assert.equal(readFileSync(path.join(here, semanticFiles[mode]), 'utf8'), made[mode], `${semanticFiles[mode]} is stale: run pnpm gen`)
  const skin = fromDesignTokens(JSON.parse(made.light), JSON.parse(made.dark))
  assert.equal(skin['--background'], 'light-dark(oklch(0.985 0 0), oklch(0.18 0 0))')
  assert.equal(skin['--sidebar'], 'var(--card)')
  assert.equal(skin['--bar-h'], '32px')
  // Off unless a shell opts in, as macOS's Dock magnification is.
  assert.equal(skin['--dock-magnify'], '1')
  assert.match(skin['--window-shadow'], /^light-dark\(inset /)
  // A host's semantic tokens file names only tokens the desktop has.
  const known = new Set(Object.keys(skin))
  const example = path.join(here, '../example/tokens')
  for (const file of readdirSync(example).filter((f) => f.endsWith('.semantic.tokens.json')))
    for (const token of Object.keys(fromDesignTokens(JSON.parse(readFileSync(path.join(example, file), 'utf8')))))
      assert.ok(known.has(token), `${file} names ${token}, which is no semantic token of the desktop`)
})

test('themes.json is what the tokens files in themes/tokens give', () => {
  assert.equal(
    readFileSync(path.join(import.meta.dirname, themesFile), 'utf8'),
    themes(),
    `${themesFile} is not what themes/tokens gives: run pnpm gen`,
  )
})

test('wallpapers.json and wallpapers.css are what the files in wallpapers/ give, aurora, the default, first', () => {
  const { list, styles } = wallpapers()
  assert.equal(readFileSync(path.join(import.meta.dirname, wallpapersFile), 'utf8'), list, `${wallpapersFile} is stale: run pnpm gen`)
  assert.equal(readFileSync(path.join(import.meta.dirname, wallpapersStyles), 'utf8'), styles, `${wallpapersStyles} is stale: run pnpm gen`)
  assert.equal(JSON.parse(list)[0].name, 'aurora')
})
