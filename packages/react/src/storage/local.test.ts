import { test } from 'node:test'
import assert from 'node:assert/strict'
import { empty, type Document } from '../core/index.ts'
import { createDesktopStore } from '../store.ts'
import { connect } from './index.ts'

const kept = new Map<string, string>()
const listeners = new Set<(e: { key: string; newValue: string | null; storageArea?: unknown }) => void>()
const local = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => {
      kept.set(k, v)
    },
}
Object.assign(globalThis, {
  localStorage: local,
  window: {
    addEventListener: (_: string, f: (e: { key: string; newValue: string | null; storageArea?: unknown }) => void) => listeners.add(f),
    removeEventListener: (_: string, f: (e: { key: string; newValue: string | null; storageArea?: unknown }) => void) => listeners.delete(f),
  },
})
const { localStorageStorage } = await import('./local.ts')
const storage = localStorageStorage()
// A host keeps one document per user under a key of its own.
const localStorageForUser = (user: string) => localStorageStorage(`desktop.user:${encodeURIComponent(user)}`)
const fire = (newValue: string | null, key = 'desktop', storageArea: unknown = local) => listeners.forEach((f) => f({ key, newValue, storageArea }))

test('what is stored loads as JSON, for the store to check; what is not JSON, or nothing, loads as nothing', () => {
  for (const [v, d] of [
    ['{not json', undefined],
    ['null', null],
    ['[]', []],
    ['{"workspaces":[{}]}', { workspaces: [{}] }],
  ] as const) {
    kept.set('desktop', v)
    assert.deepEqual(storage.load(), d, v)
  }
  kept.delete('desktop')
  assert.equal(storage.load(), undefined)
})

test('a saved document loads back', () => {
  storage.save(empty)
  assert.deepEqual(storage.load(), empty)
})

test('a storage event calls back with what is stored, where that is JSON', () => {
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))
  // A storage event comes after the value is stored, as the browser fires it.
  const put = (v: string | null) => (v === null ? kept.delete('desktop') : kept.set('desktop', v), fire(v))
  put('{not json')
  put(null)
  assert.equal(seen.length, 0)
  const other: Document = { ...empty, skin: { wallpaper: 'ink' } }
  put(JSON.stringify(other))
  assert.deepEqual(seen, [other])
  stop()
})

test('a signed-in user never adopts or overwrites the unowned legacy document', () => {
  kept.clear()
  const legacy: Document = { ...empty, skin: { wallpaper: 'ink' } }
  storage.save(legacy)
  const user = localStorageForUser('alice')
  assert.equal(user.load(), undefined)
  user.save(empty)
  assert.deepEqual(storage.load(), legacy)
})

test("another tab changes only the same user's desktop, until that desktop is left", () => {
  kept.clear()
  const alice = localStorageForUser('alice')
  const same = createDesktopStore({ document: alice.load() }),
    other = createDesktopStore({ document: localStorageForUser('bob').load() }),
    stopSame = connect(same, localStorageForUser('alice')),
    stopOther = connect(other, localStorageForUser('bob'))
  try {
    const changed: Document = { ...empty, skin: { wallpaper: 'ink' } }
    alice.save(changed)
    const key = [...kept.keys()][0]
    fire(kept.get(key)!, key)
    assert.deepEqual(same.getState().doc, changed)
    assert.deepEqual(other.getState().doc, empty)
    stopSame()
    fire(JSON.stringify(empty), key)
    assert.deepEqual(same.getState().doc, changed)
  } finally {
    stopSame()
    stopOther()
  }
})

test('a storage event is read as what is stored now, so a notice of a value already overwritten shows the newer', () => {
  kept.clear()
  const store = createDesktopStore({ document: storage.load() }),
    stop = connect(store, storage)
  try {
    const older: Document = { ...empty, skin: { wallpaper: 'ember' } },
      newer: Document = { ...empty, skin: { wallpaper: 'ink' } }
    kept.set('desktop', JSON.stringify(newer))
    fire(JSON.stringify(older))
    assert.deepEqual(store.getState().doc, newer)
  } finally {
    stop()
  }
})

test("a change to sessionStorage under the same key is not this storage's", () => {
  kept.clear()
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))
  kept.set('desktop', JSON.stringify(empty))
  fire(JSON.stringify(empty), 'desktop', {})
  assert.equal(seen.length, 0)
  stop()
})
