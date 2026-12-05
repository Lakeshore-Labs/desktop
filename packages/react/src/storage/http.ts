// The document kept at one URL, with nothing but HTTP's conditional requests (RFC 9110): read with
// GET, replaced with PUT and If-Match, read again with If-None-Match. Any server that answers those
// keeps it: this library's Go handler, a WebDAV server, an object store.
import type { DocumentStorage } from './index.ts'

/** Reads the document at `url` once, then answers a storage over it. Rejects when the server cannot be read.
 *
 * The server's document is the truth (optimistic concurrency): requests go one at a time, in the order asked for; a save
 * the server refuses (412) takes the server's document instead, as does a save asked for before a document from the
 * server was taken. Pages in this browser are told only that a save was made (BroadcastChannel), never what: each then
 * reads its own server in turn, as it does when its listener starts and when the page is shown (SWR's revalidation). */
export async function httpStorage(url: string, request: typeof fetch = fetch): Promise<DocumentStorage> {
  let etag: string | null = null,
    doc: unknown,
    changed: ((d: unknown) => void) | undefined
  let taken = 0 // documents taken from the server: a save asked for before one is out of date
  // The server's document where it is not the one held (none: not changed; `gone`: there is none).
  const get = async (): Promise<{ doc: unknown; etag: string | null } | 'gone' | undefined> => {
    const r = await request(url, { headers: etag ? { 'If-None-Match': etag } : {}, cache: 'no-cache' })
    if (r.status === 304) return
    if (r.status === 404) return 'gone'
    if (!r.ok) throw new Error(`GET ${url} answered ${r.status}`)
    return { doc: await r.json(), etag: r.headers.get('ETag') }
  }
  // What a read found, taken: a document other than the one held is told to the listener; the one held (a server that
  // gave a save no ETag, say) changes nothing.
  const take = (got: Awaited<ReturnType<typeof get>>) => {
    if (got === 'gone') etag = null
    if (!got || got === 'gone') return
    etag = got.etag
    if (JSON.stringify(got.doc) === JSON.stringify(doc)) return
    doc = got.doc
    taken++
    changed?.(doc)
  }
  const put = (d: unknown) => {
    const body = JSON.stringify(d)
    return request(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) },
      body,
      keepalive: body.length < 60_000, // a save as the page closes; browsers cap such a body at 64 KiB
    })
  }
  take(await get())
  let queue: Promise<unknown> = Promise.resolve()
  const then = (f: () => Promise<void>): Promise<void> => {
    const p = queue.then(f)
    queue = p.catch((e) => console.error(e))
    return p
  }
  const read = () => then(async () => take(await get())).catch(() => {})
  const name = `desktop ${url}`
  let peers: BroadcastChannel | undefined // the listener's channel, which never hears its own notices (HTML's BroadcastChannel)
  // Told on the listener's channel; with none listening (a save made as the page stops), on one opened for it.
  const tell = () => {
    if (peers) return peers.postMessage(null)
    const c = new BroadcastChannel(name)
    c.postMessage(null)
    c.close()
  }
  let given: unknown // the document `load` last gave
  return {
    load: () => (given = doc),
    save(d) {
      const at = taken
      return then(async () => {
        if (taken !== at) return // a document from elsewhere came first: the page shows it
        const r = await put(d)
        if (r.ok) {
          etag = r.headers.get('ETag')
          doc = d
          tell()
          return
        }
        if (r.status !== 412) throw new Error(`PUT ${url} answered ${r.status}`)
        // Refused: the server's document wins, and the page is told it, whatever it is (RFC 9110's 412).
        const got = await get()
        if (got === 'gone') return void (etag = null) // none there: the next save makes one
        if (got) ({ doc, etag } = got)
        taken++
        changed?.(doc)
      })
    },
    onChange(cb) {
      // One listener, as `connect` is.
      if (changed) throw new Error('An httpStorage takes one listener at a time.')
      changed = cb
      const channel = new BroadcastChannel(name)
      peers = channel
      channel.onmessage = () => void read()
      const shown = () => {
        if (document.visibilityState === 'visible') void read()
      }
      globalThis.document?.addEventListener('visibilitychange', shown)
      // Read as it starts; a save stored since `load` gave the store its document is given too, though the server has
      // nothing newer.
      void then(async () => {
        const got = await get()
        if (got) take(got)
        else if (doc !== given) changed?.(doc)
      }).catch(() => {})
      return () => {
        changed = undefined
        peers = undefined
        channel.close()
        globalThis.document?.removeEventListener('visibilitychange', shown)
      }
    },
  }
}
