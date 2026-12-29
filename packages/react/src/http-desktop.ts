import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react'
import type { Entry } from './listed.ts'
import { connect, httpStorage } from './storage/index.ts'
import { createDesktopStore, type DesktopStore } from './store.ts'

/** A store kept at `url`, undefined while the first read is under way. A failed read goes to the nearest error boundary.
 * A change of entries keeps the store; a change of URL or unmount saves what is pending and disconnects it. */
export function useHttpDesktop(url: string, entries?: Entry[]): DesktopStore | undefined {
  const [loaded, setLoaded] = useState<{ url: string; store: DesktopStore } | { url: string; error: unknown }>()
  const open = useEffectEvent((document: unknown) => createDesktopStore({ document, entries }))
  useEffect(() => {
    let active = true,
      stop: (() => void) | undefined
    setLoaded(undefined)
    httpStorage(url)
      .then((storage) => {
        if (!active) return
        const store = open(storage.load())
        stop = connect(store, storage)
        setLoaded({ url, store })
      })
      .catch((error) => {
        if (active) setLoaded({ url, error })
      })
    return () => {
      active = false
      stop?.()
    }
  }, [url])
  const current = loaded?.url === url ? loaded : undefined
  const store = current && 'store' in current ? current.store : undefined
  useLayoutEffect(() => store?.getState().setListed(entries ?? []), [store, entries])
  if (current && 'error' in current) throw current.error
  return store
}
