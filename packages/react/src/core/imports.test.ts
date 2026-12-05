import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

// The core is the part with no React, no DOM and nothing of the rest of the package: a file in it
// imports only its siblings and the JSON Schema validator (which has neither), and a test also Node's own modules.
test('a core file imports only from the core', () => {
  const here = import.meta.dirname
  const entries = readdirSync(here, { withFileTypes: true })
  assert.deepEqual(entries.filter((e) => e.isDirectory()).map((e) => e.name), [], 'the core has no subdirectory')
  for (const file of entries.map((e) => e.name).filter((f) => f.endsWith('.ts'))) {
    const text = readFileSync(path.join(here, file), 'utf8')
    for (const [, from] of text.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const sibling = /^\.\/[^/]+$/.test(from)
      const node = file.endsWith('.test.ts') && from.startsWith('node:')
      assert.ok(sibling || node || from === '@cfworker/json-schema', `${file} imports ${from}`)
    }
  }
})
