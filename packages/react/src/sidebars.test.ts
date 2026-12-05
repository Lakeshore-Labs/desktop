import { test } from 'node:test'
import assert from 'node:assert/strict'
import { variantOf } from './sidebars.ts'

test("a sidebar's form is the skin's, else the shell's, else inset; a skin's value that is no form is passed over", () => {
  const full = { layout: { sidebar: 'full' as const } }
  assert.equal(variantOf({ layout: {} }, {}), 'inset')
  assert.equal(variantOf(full, {}), 'full')
  assert.equal(variantOf(full, { sidebar: 'under' }), 'under')
  assert.equal(variantOf(full, { sidebar: 'sideways' }), 'full')
})
