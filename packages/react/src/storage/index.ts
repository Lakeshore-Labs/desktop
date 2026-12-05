// Where a host may keep the document: storages for this browser and for one URL, and
// `connect`, which keeps a store's document in one. The store knows nothing of them, so a host
// that keeps its document elsewhere carries none of this.
import type { Document } from '../core/index.ts'
import type { DesktopStore } from '../store.ts'

export { httpStorage } from './http.ts'
export { localStorageStorage } from './local.ts'

/** Where the document is kept: what it holds as read, which the store checks against the document's schema; a save,
 * settled once the storage has it, or has taken a newer document instead (given to `onChange`), saves being made in the
 * order they are given; and a signal that the document changed elsewhere. */
export type DocumentStorage = {
  load(): unknown
  save(d: Document): Promise<void>
  onChange(cb: (d: unknown) => void): () => void
}

/** Keeps a store's document in `storage`: saves it a moment after its last change, one save at a time, and takes what
 * the storage says changed elsewhere in place of the store's (the storage's document is the truth, so a change here not
 * yet saved gives way to it). Returns a function that saves what is pending and stops. */
export function connect(store: DesktopStore, storage: DocumentStorage): () => void {
  // What the storage holds, as far as this page knows, as JSON: a document equal to it is not saved.
  let stored: string | undefined = JSON.stringify(store.getState().doc),
    timer: ReturnType<typeof setTimeout> | undefined
  const save = () => {
    clearTimeout(timer)
    timer = undefined
    const doc = store.getState().doc,
      json = JSON.stringify(doc)
    if (json === stored) return
    stored = json
    // Given at once, as made: the storage makes saves in the order given (httpStorage queues them), and judges each
    // against the documents it has taken by then. One that fails leaves nothing known stored, and the next is made.
    storage.save(doc).catch((e) => {
      console.error(e)
      if (stored === json) stored = undefined
    })
  }
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(save, 300)
  }
  // Listened to first: a storage that refuses this listener (one that takes one at a time) leaves the store unsubscribed,
  // so nothing of this store is written there. What the store takes is what the storage holds; a change here not yet
  // saved gives way to it, and anything since (a host's answer to it) differs from it and is saved.
  const stopChange = storage.onChange((raw) => {
    const took = store.getState().replace(raw)
    if (took) stored = JSON.stringify(took)
  })
  const unsubscribe = store.subscribe((s, was) => {
    if (s.doc !== was.doc) later()
  })
  // A page being left has no moment to wait for. Hidden is the last moment a page is sure of, on a phone above all, where
  // pagehide is often not fired (the Page Lifecycle's advice); pagehide is kept for the rest.
  const hidden = () => {
    if (globalThis.document?.visibilityState === 'hidden') save()
  }
  globalThis.addEventListener?.('pagehide', save)
  globalThis.document?.addEventListener('visibilitychange', hidden)
  return () => {
    save()
    unsubscribe()
    stopChange()
    globalThis.removeEventListener?.('pagehide', save)
    globalThis.document?.removeEventListener('visibilitychange', hidden)
  }
}
