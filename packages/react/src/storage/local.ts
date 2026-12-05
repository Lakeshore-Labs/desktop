// The document kept in this browser's localStorage under one key, and the storage event as the
// signal that another tab saved it. What is stored is read as JSON and handed
// to the store, which checks it; what is not JSON loads as nothing.
import type { DocumentStorage } from './index.ts'

function parse(s: string | null): unknown {
  if (s === null) return undefined
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}

/** The document in this browser's localStorage under `key`; a host that keeps one per user gives each its own key. */
export const localStorageStorage = (key = 'desktop'): DocumentStorage => ({
  load: () => parse(localStorage.getItem(key)),
  save: async (d) => localStorage.setItem(key, JSON.stringify(d)),
  onChange(cb) {
    const on = (e: StorageEvent) => {
      // This storage's key in localStorage, not sessionStorage's of that name.
      if (e.key !== key || e.storageArea !== localStorage) return
      // What is stored now, not the event's value, which a later save may already have replaced.
      const d = parse(localStorage.getItem(key))
      if (d !== undefined) cb(d)
    }
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  },
})
