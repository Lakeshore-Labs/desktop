// For tests: a storage that keeps the document nowhere; it loads nothing, records each save, and keeps the change
// callback so a check can play another tab.
import type { Document } from '../core/index.ts'
import type { DocumentStorage } from '../storage/index.ts'

export function memoryStorage(): DocumentStorage & { saved: Document[]; change?: (d: unknown) => void } {
  const m: ReturnType<typeof memoryStorage> = {
    saved: [],
    load: () => undefined,
    save: async (d) => {
      m.saved.push(d)
    },
    onChange: (cb) => {
      m.change = cb
      return () => {
        m.change = undefined
      }
    },
  }
  return m
}
