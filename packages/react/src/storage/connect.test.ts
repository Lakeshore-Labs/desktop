import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Document } from '../core/index.ts'
import { createDesktopStore, keyAt } from '../store.ts'
import { connect } from './index.ts'
import { memoryStorage } from '../test/memory-storage.ts'

const item = { address: 'notes' }
const first: Document = { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [] }] }

test('a document the host replaces the store with while a change waits is saved', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const storage = memoryStorage(),
      store = createDesktopStore({ document: storage.load(), fallback: first }),
      stop = connect(store, storage)
    store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item } })
    mock.timers.tick(100)
    const doc = store.getState().doc
    const joined: Document = {
      ...doc,
      workspaces: [{ ...doc.workspaces[0], home: [...doc.workspaces[0].home, { kind: 'icon', id: 'folder', item: { address: 'folder' } }] }],
    }
    store.getState().replace(joined)
    stop()
    assert.deepEqual(storage.saved.at(-1), joined)
  } finally {
    mock.timers.reset()
  }
})

test('the document is saved when the page is hidden, as a page may be left without pagehide', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const listeners: Record<string, () => void> = {}
  const was = globalThis.document
  Object.assign(globalThis, {
    document: { visibilityState: 'visible', addEventListener: (t: string, f: () => void) => (listeners[t] = f), removeEventListener() {} },
  })
  try {
    const storage = memoryStorage(),
      store = createDesktopStore({ document: storage.load(), fallback: first }),
      stop = connect(store, storage)
    store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item } })
    ;(globalThis.document as { visibilityState: string }).visibilityState = 'hidden'
    listeners.visibilitychange?.()
    assert.deepEqual(storage.saved.at(-1), store.getState().doc)
    stop()
  } finally {
    Object.assign(globalThis, { document: was })
    mock.timers.reset()
  }
})

test('two changes from elsewhere close together are both taken; a later edit here is saved on the newer, never the older', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const storage = memoryStorage(),
      store = createDesktopStore({ document: storage.load(), fallback: first }),
      stop = connect(store, storage)
    const a: Document = { skin: { wallpaper: 'ink' }, workspaces: [{ id: 'w1', home: [], windows: [] }] }
    const b: Document = { skin: { wallpaper: 'ember' }, workspaces: [{ id: 'w1', home: [], windows: [] }] }
    storage.change!(structuredClone(a))
    mock.timers.tick(100)
    storage.change!(structuredClone(b))
    assert.deepEqual(store.getState().doc.skin, b.skin)
    // Neither is written back: they are what the storage holds.
    mock.timers.tick(1000)
    assert.equal(storage.saved.length, 0)
    store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item } })
    mock.timers.tick(1000)
    assert.equal(storage.saved.at(-1)?.skin.wallpaper, 'ember')
    stop()
  } finally {
    mock.timers.reset()
  }
})

test('a second store connected to a storage that takes one listener is refused before it is subscribed: it writes nothing there', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const storage = memoryStorage()
    let listening = false
    const one = {
      ...storage,
      onChange: (cb: (d: unknown) => void) => {
        if (listening) throw new Error('one listener')
        listening = true
        return storage.onChange(cb)
      },
    }
    const a = createDesktopStore({ document: undefined, fallback: first }),
      b = createDesktopStore({ document: undefined, fallback: first })
    const stop = connect(a, one)
    assert.throws(() => connect(b, one), /one listener/)
    b.getState().home({ type: 'add', to: { workspace: keyAt(b.getState(), 0) }, thing: { kind: 'icon', item } })
    mock.timers.tick(1000)
    assert.equal(storage.saved.length, 0)
    stop()
  } finally {
    mock.timers.reset()
  }
})

test("server wins: a change of this page's not yet saved gives way to a document from elsewhere", () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const storage = memoryStorage(),
      store = createDesktopStore({ document: first, fallback: first }),
      stop = connect(store, storage)
    store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item } })
    const theirs: Document = { ...first, skin: { wallpaper: 'ember' } }
    storage.change!(structuredClone(theirs))
    mock.timers.tick(1000)
    assert.deepEqual(store.getState().doc, theirs)
    assert.equal(storage.saved.length, 0)
    stop()
  } finally {
    mock.timers.reset()
  }
})

test("each save is given to the storage as it is made, never held back: the storage makes them in the order given", () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const given: string[] = []
    const slow = { ...memoryStorage(), save: (d: Document) => (given.push(String(d.skin.wallpaper)), new Promise<void>(() => {})) }
    const store = createDesktopStore({ document: first, fallback: first }),
      stop = connect(store, slow)
    store.getState().setSkin({ wallpaper: 'ink' })
    mock.timers.tick(1000)
    store.getState().setSkin({ wallpaper: 'ember' })
    mock.timers.tick(1000)
    assert.deepEqual(given, ['ink', 'ember'])
    stop()
  } finally {
    mock.timers.reset()
  }
})

test('a save that failed is made again by the next save, as nothing was stored', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const storage = memoryStorage()
    let full = true
    const quota = {
      ...storage,
      save: async (d: Document) => {
        if (full) throw new Error('QuotaExceededError')
        return storage.save(d)
      },
    }
    const was = console.error
    console.error = () => {}
    const store = createDesktopStore({ document: first, fallback: first }),
      stop = connect(store, quota)
    store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), 0) }, thing: { kind: 'icon', item } })
    mock.timers.tick(1000)
    for (let i = 0; i < 5; i++) await Promise.resolve()
    full = false
    stop()
    for (let i = 0; i < 5; i++) await Promise.resolve()
    console.error = was
    assert.deepEqual(storage.saved.at(-1)?.workspaces[0].home.map((i) => i.kind !== 'folder' && i.item?.address), ['notes'])
  } finally {
    mock.timers.reset()
  }
})

test('a change put back to what is stored, while the save of it is still being made, is saved too', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const given: string[] = []
    const slow = { ...memoryStorage(), save: (d: Document) => (given.push(String(d.skin.wallpaper)), new Promise<void>(() => {})) }
    const store = createDesktopStore({ document: { ...first, skin: { wallpaper: 'dawn' } }, fallback: first }),
      stop = connect(store, slow)
    store.getState().setSkin({ wallpaper: 'ink' })
    mock.timers.tick(1000)
    store.getState().setSkin({ wallpaper: 'dawn' })
    mock.timers.tick(1000)
    stop()
    assert.deepEqual(given, ['ink', 'dawn'])
  } finally {
    mock.timers.reset()
  }
})

test('a document from elsewhere the store refuses changes nothing: a later valid one is not written back over', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const storage = memoryStorage(),
      store = createDesktopStore({ document: { ...first, skin: { wallpaper: 'dawn' } }, fallback: first }),
      stop = connect(store, storage)
    storage.change!({ skin: {}, workspaces: [] })
    storage.change!({ ...first, skin: { wallpaper: 'ember' } })
    mock.timers.tick(1000)
    assert.equal(store.getState().doc.skin.wallpaper, 'ember')
    assert.equal(storage.saved.length, 0)
    stop()
  } finally {
    mock.timers.reset()
  }
})

test('an edit a host makes as a document arrives is saved, whenever the host subscribed', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const storage = memoryStorage(),
      store = createDesktopStore({ document: first, fallback: first })
    // Subscribed before connect: its edit is made before connect sees the document.
    const off = store.subscribe((s, was) => {
      if (s.doc.skin.wallpaper === 'ember' && was.doc.skin.wallpaper !== 'ember') {
        off()
        s.home({ type: 'add', to: { workspace: keyAt(s, 0) }, thing: { kind: 'icon', item } })
      }
    })
    const stop = connect(store, storage)
    storage.change!({ ...first, skin: { wallpaper: 'ember' } })
    mock.timers.tick(1000)
    stop()
    assert.deepEqual(storage.saved.at(-1)?.workspaces[0].home.map((i) => i.kind !== 'folder' && i.item?.address), ['notes'])
  } finally {
    mock.timers.reset()
  }
})

test('a storage that gives its document as connect listens: putting the old one back is saved', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const storage = memoryStorage()
    const eager = { ...storage, onChange: (cb: (d: unknown) => void) => (cb({ ...first, skin: { wallpaper: 'ember' } }), storage.onChange(cb)) }
    const store = createDesktopStore({ document: { ...first, skin: { wallpaper: 'dawn' } }, fallback: first }),
      stop = connect(store, eager)
    assert.equal(store.getState().doc.skin.wallpaper, 'ember')
    store.getState().setSkin({ wallpaper: 'dawn' })
    mock.timers.tick(1000)
    stop()
    assert.equal(storage.saved.at(-1)?.skin.wallpaper, 'dawn')
  } finally {
    mock.timers.reset()
  }
})

for (const discard of [false, true])
  test(`stopping ${discard ? 'with discard drops' : 'saves'} the change still waiting, and a second stop adds nothing`, () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      const storage = memoryStorage(),
        store = createDesktopStore({ document: first, fallback: first }),
        stop = connect(store, storage)
      store.getState().setSkin({ wallpaper: 'ink' })
      mock.timers.tick(100)
      if (discard) stop({ discard: true })
      else stop()
      // A component's cleanup may stop it again.
      stop()
      mock.timers.tick(1000)
      assert.deepEqual(storage.saved.map((d) => d.skin.wallpaper), discard ? [] : ['ink'])
      assert.equal(storage.change, undefined)
      // Nothing after it is saved either.
      store.getState().setSkin({ wallpaper: 'ember' })
      mock.timers.tick(1000)
      assert.equal(storage.saved.length, discard ? 0 : 1)
    } finally {
      mock.timers.reset()
    }
  })
