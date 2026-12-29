import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { Document } from '../core/index.ts'
import { httpStorage } from './http.ts'
import { connect } from './index.ts'
import { createDesktopStore } from '../store.ts'

// A server keeping one document, answering as RFC 9110 says.
function server() {
  const s = { doc: undefined as string | undefined, rev: 0, puts: 0 }
  const etag = () => `"${s.rev}"`
  const request = (async (_: unknown, init: RequestInit = {}) => {
    const h = new Headers(init.headers)
    if (init.method === 'PUT') {
      s.puts++
      const ok = s.doc === undefined ? h.get('If-None-Match') === '*' : h.get('If-Match') === etag()
      if (!ok) return new Response(null, { status: 412 })
      s.doc = init.body as string
      s.rev++
      return new Response(null, { status: 204, headers: { ETag: etag() } })
    }
    if (s.doc === undefined) return new Response(null, { status: 404 })
    if (h.get('If-None-Match') === etag()) return new Response(null, { status: 304 })
    return new Response(s.doc, { headers: { ETag: etag() } })
  }) as typeof fetch
  return { s, request }
}
const doc = (wallpaper: string) => ({ skin: { wallpaper }, workspaces: [] }) as unknown as Document
const settled = () => new Promise((ok) => setTimeout(ok, 5))

test('a save is read back, and a save over one made elsewhere takes the server\'s document instead', async () => {
  const { s, request } = server()
  const storage = await httpStorage('http://host/session', request)
  assert.equal(storage.load(), undefined)
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))

  storage.save(doc('dawn'))
  await settled()
  assert.deepEqual(JSON.parse(s.doc!), doc('dawn'))
  assert.deepEqual((await httpStorage('http://host/session', request)).load(), doc('dawn'))

  // Another device saves; this page's next save is stale and must not overwrite it.
  s.doc = JSON.stringify(doc('ember'))
  s.rev++
  storage.save(doc('ink'))
  await settled()
  assert.deepEqual(JSON.parse(s.doc!), doc('ember'))
  assert.deepEqual(seen, [doc('ember')])

  // The page now holds the server's revision, so its next save lands.
  storage.save(doc('ink'))
  await settled()
  assert.deepEqual(JSON.parse(s.doc!), doc('ink'))
  stop()
})

test("a document deleted on the server is made again by the next save, not refused for the rest of the session", async () => {
  const { s, request } = server()
  const storage = await httpStorage('http://host/session', request)
  const stop = storage.onChange(() => {})
  storage.save(doc('dawn'))
  await settled()
  // Deleted on the server: the page's ETag names nothing.
  s.doc = undefined
  storage.save(doc('ink'))
  await settled()
  storage.save(doc('ink'))
  await settled()
  assert.deepEqual(JSON.parse(s.doc!), doc('ink'))
  stop()
})

test('a storage takes one listener: a second is refused, not left to leak the first', async () => {
  const { request } = server()
  const storage = await httpStorage('http://host/session', request)
  const stop = storage.onChange(() => {})
  assert.throws(() => storage.onChange(() => {}), /one listener/)
  stop()
  storage.onChange(() => {})()
})

test('a read made when the page is shown never undoes a save made after it: reads and saves are taken in order', async () => {
  const { s, request } = server()
  // Gates the server's answers are held at, as a slow network holds them.
  let putGate: (() => void) | undefined, getGate: (() => void) | undefined
  let holdPut = false,
    holdGet = false
  const slow = (async (url: unknown, init: RequestInit = {}) => {
    const answer = await request(url as string, init)
    if (init.method === 'PUT' && holdPut) {
      holdPut = false
      await new Promise<void>((ok) => (putGate = ok))
    } else if (init.method !== 'PUT' && holdGet) {
      holdGet = false
      await new Promise<void>((ok) => (getGate = ok))
    }
    return answer
  }) as typeof fetch
  // A page the storage is told is shown, through the document's visibilitychange.
  let shown: (() => void) | undefined
  const doc0 = globalThis.document
  Object.defineProperty(globalThis, 'document', {
    value: { visibilityState: 'visible', addEventListener: (_: string, f: () => void) => (shown = f), removeEventListener() {} },
    configurable: true,
  })
  try {
    const storage = await httpStorage('http://host/session', slow)
    const seen: unknown[] = []
    const stop = storage.onChange((d) => seen.push(d))
    // Save A, its answer held after the server takes it; the page is shown and reads, that answer held too.
    holdPut = true
    storage.save(doc('dawn'))
    await settled()
    holdGet = true
    shown!()
    await settled()
    // Save B; then A's answer comes, then the read's.
    storage.save(doc('ink'))
    await settled()
    putGate?.()
    await settled()
    getGate?.()
    await settled()
    await settled()
    assert.deepEqual(JSON.parse(s.doc!), doc('ink'))
    // The page is never told the server holds A after it saved B.
    assert.ok(!seen.some((d) => JSON.stringify(d) === JSON.stringify(doc('dawn'))), JSON.stringify(seen))
    stop()
  } finally {
    Object.defineProperty(globalThis, 'document', { value: doc0, configurable: true })
  }
})

test("a save refused (412) where the server then has none is not made: one account's save never makes another's desktop", async () => {
  // One URL whose document is the signed-in user's: Alice's save is refused once Bob, who has none, is signed in.
  const alice = server(),
    bob = server()
  let user = alice
  const request = ((url: unknown, init?: RequestInit) => user.request(url as string, init)) as typeof fetch
  const storage = await httpStorage('http://host/switch', request)
  await storage.save(doc('dawn'))
  user = bob
  await storage.save(doc('ink'))
  assert.equal(bob.s.doc, undefined)
  // Bob's own next save makes his.
  await storage.save(doc('ember'))
  assert.deepEqual(JSON.parse(bob.s.doc!), doc('ember'))
})

// A server whose answers to GET can be held, as a slow network holds them.
function held() {
  const { s, request } = server()
  let gates: (() => void)[] = [],
    hold = false
  const slow = (async (url: unknown, init: RequestInit = {}) => {
    const answer = await request(url as string, init)
    if (init.method !== 'PUT' && hold) {
      hold = false
      await new Promise<void>((ok) => gates.push(ok))
    }
    return answer
  }) as typeof fetch
  return { s, request, slow, holdNextGet: () => (hold = true), release: () => gates.splice(0).forEach((g) => g()) }
}

test("another page's save is told by name only: each page reads its own document from its server, so no page shows another's", async () => {
  // One URL, two users: the server answers each by its cookie, as appbox's /session does.
  const alice = server(),
    bob = server()
  bob.s.doc = JSON.stringify(doc('dawn'))
  bob.s.rev = 1
  const a = await httpStorage('http://host/same', alice.request),
    b = await httpStorage('http://host/same', bob.request)
  const seen: unknown[] = []
  const stopB = b.onChange((d) => seen.push(d))
  const stopA = a.onChange(() => {})
  await settled()
  seen.length = 0
  await a.save(doc('ink'))
  await settled()
  assert.ok(!seen.some((d) => JSON.stringify(d) === JSON.stringify(doc('ink'))), JSON.stringify(seen))
  stopA()
  stopB()
})

test('a page told of a save reads the server in turn, so an old notice never undoes a newer read', async () => {
  const { s, request } = server()
  const a = await httpStorage('http://host/order', request),
    c = await httpStorage('http://host/order', request)
  const seen: unknown[] = []
  const stopC = c.onChange((d) => seen.push(d))
  const stopA = a.onChange(() => {})
  await a.save(doc('ink'))
  // Another device saves after A's; C hears of A's save late.
  s.doc = JSON.stringify(doc('ember'))
  s.rev++
  await settled()
  await settled()
  assert.deepEqual(seen.at(-1), doc('ember'))
  stopA()
  stopC()
})

test('a listener reads the server as it starts, so a save that landed since the storage was read is shown', async () => {
  const { s, request } = server()
  const storage = await httpStorage('http://host/mount', request)
  s.doc = JSON.stringify(doc('ink'))
  s.rev++
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))
  await settled()
  assert.deepEqual(seen, [doc('ink')])
  stop()
})

test('a save asked for before a document from elsewhere was taken is not made over it', async () => {
  const { s, slow, holdNextGet, release } = held()
  const storage = await httpStorage('http://host/c2', slow)
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))
  await storage.save(doc('dawn'))
  // Another device saves; A's next save is refused and the read that follows is held while B is asked for.
  s.doc = JSON.stringify(doc('ember'))
  s.rev++
  holdNextGet()
  const a = storage.save(doc('ink'))
  await settled()
  const b = storage.save(doc('ink2'))
  release()
  await a
  await b
  assert.deepEqual(JSON.parse(s.doc!), doc('ember'))
  assert.deepEqual(seen.at(-1), doc('ember'))
  stop()
})

test("a deleted document made again elsewhere first: this page's save is refused and it takes the other's", async () => {
  const { s, request } = server()
  let racing = false
  const race = (async (url: unknown, init: RequestInit = {}) => {
    const answer = await request(url as string, init)
    if (init.method !== 'PUT' && answer.status === 404 && racing) {
      racing = false
      s.doc = JSON.stringify(doc('ember'))
      s.rev++
    }
    return answer
  }) as typeof fetch
  const storage = await httpStorage('http://host/c12', race)
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))
  await storage.save(doc('dawn'))
  s.doc = undefined
  racing = true
  await storage.save(doc('ink'))
  assert.deepEqual(JSON.parse(s.doc!), doc('ember'))
  stop()
})

test('the last save made as a page stops listening still tells the other pages', async () => {
  const { request } = server()
  const a = await httpStorage('http://host/c11', request),
    b = await httpStorage('http://host/c11', request)
  const seen: unknown[] = []
  const stopB = b.onChange((d) => seen.push(d))
  const stopA = a.onChange(() => {})
  await settled()
  seen.length = 0
  a.save(doc('ink'))
  stopA()
  await settled()
  await settled()
  assert.deepEqual(seen, [doc('ink')])
  stopB()
})

test("a page's own save is not told back to it as a change, and a read of the document it holds changes nothing", async () => {
  const { s, request } = server()
  // A server that answers a PUT without an ETag, as HTTP allows.
  const bare = (async (url: unknown, init: RequestInit = {}) => {
    const r = await request(url as string, init)
    return init.method === 'PUT' && r.ok ? new Response(null, { status: 204 }) : r
  }) as typeof fetch
  const storage = await httpStorage('http://host/own', bare)
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))
  await settled()
  seen.length = 0
  await storage.save(doc('ink'))
  await settled()
  await settled()
  assert.deepEqual(seen, [])
  assert.ok(s.rev > 0)
  stop()
})

test('a listener started after a save was stored is given that document, though the server has nothing newer', async () => {
  const { request } = server()
  const storage = await httpStorage('http://host/remount', request)
  const before = storage.load()
  await storage.save(doc('ink'))
  assert.equal(before, undefined)
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))
  await settled()
  assert.deepEqual(seen, [doc('ink')])
  stop()
})

test('after a refused save, a read without an ETag does not let the save be made as a create (If-None-Match: *)', async () => {
  const { s, request } = server()
  // A server that gives no ETag on GET, and whose document is gone by the time a retry would come.
  let puts = 0
  const odd = (async (url: unknown, init: RequestInit = {}) => {
    if (init.method === 'PUT') {
      puts++
      if (puts === 2) return new Response(null, { status: 412 })
    }
    // A GET that does not answer conditionally: always the whole document, without an ETag.
    const r = await request(url as string, init.method === 'PUT' ? init : {})
    if (init.method !== 'PUT' && r.status === 200) {
      const body = await r.text()
      s.doc = undefined // gone before any retry
      return new Response(body, { status: 200 })
    }
    return r
  }) as typeof fetch
  const storage = await httpStorage('http://host/noetag-get', odd)
  await storage.save(doc('dawn'))
  await storage.save(doc('dawn'))
  assert.equal(s.doc, undefined)
})

test('a refused save takes the server document and tells the page, though the read finds the one held (a weak ETag): never dropped unseen', async () => {
  const { s, request } = server()
  let refuse = false
  const weak = (async (url: unknown, init: RequestInit = {}) => {
    if (init.method === 'PUT' && refuse) return new Response(null, { status: 412 })
    return request(url as string, init)
  }) as typeof fetch
  const storage = await httpStorage('http://host/weak', weak)
  await storage.save(doc('dawn'))
  const seen: unknown[] = []
  const stop = storage.onChange((d) => seen.push(d))
  await settled()
  seen.length = 0
  refuse = true
  const puts = () => s.puts
  const before = puts()
  await storage.save(doc('ink'))
  assert.equal(puts(), before) // the refused PUT is not counted by the server, and none is retried
  assert.deepEqual(seen, [doc('dawn')])
  stop()
})

// A real HTTP server of one document that sends the ETags it is told to, and records each PUT's conditions. As a careless
// server would, it takes any PUT whose condition is not plainly false, so only the client keeps the document safe.
async function wire(t: { after(f: () => unknown): void }, tags: { get?: string; put?: string }, doc?: string) {
  const s = { doc, tags, puts: [] as { match?: string; none?: string }[], gets: 0 }
  const http = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.method === 'PUT') {
      s.puts.push({ match: req.headers['if-match'], none: req.headers['if-none-match'] })
      s.doc = body
      return void res.writeHead(204, s.tags.put ? { ETag: s.tags.put } : {}).end()
    }
    s.gets++
    if (s.doc === undefined) return void res.writeHead(404).end()
    const headers: Record<string, string> = s.tags.get ? { ETag: s.tags.get } : {}
    if (s.tags.get && req.headers['if-none-match'] === s.tags.get) return void res.writeHead(304, headers).end()
    res.writeHead(200, headers).end(s.doc)
  })
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok))
  t.after(() => (http.closeAllConnections(), http.close()))
  return { s, url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/session` }
}
// What the storage logs as a request fails, kept out of the tests' output.
function quiet(t: { after(f: () => unknown): void }) {
  const was = console.error
  console.error = () => {}
  t.after(() => (console.error = was))
}

for (const get of ['W/"1"', undefined, 'bare', '"open'])
  test(`over the wire, a document whose ETag is ${get ?? 'missing'} is never saved over: no PUT is sent, as an update or as a create`, async (t) => {
    quiet(t)
    const { s, url } = await wire(t, { get }, JSON.stringify(doc('dawn')))
    const storage = await httpStorage(url)
    assert.deepEqual(storage.load(), doc('dawn'))
    await assert.rejects(storage.save(doc('ink')), /no strong ETag/)
    await assert.rejects(storage.save(doc('ink')), /no strong ETag/)
    assert.deepEqual(s.puts, [])
    assert.deepEqual(JSON.parse(s.doc!), doc('dawn'))
  })

test('over the wire, a strong ETag is sent as If-Match, and none there as If-None-Match: *', async (t) => {
  const { s, url } = await wire(t, { get: '"1"', put: '"2"' })
  const storage = await httpStorage(url)
  await storage.save(doc('dawn'))
  await storage.save(doc('ink'))
  assert.deepEqual(s.puts, [
    { match: undefined, none: '*' },
    { match: '"2"', none: undefined },
  ])
})

for (const put of ['W/"1"', undefined])
  test(`over the wire, a save answered with ${put ?? 'no'} ETag is followed by a read for a strong one, never by a create`, async (t) => {
    const { s, url } = await wire(t, { get: '"1"', put })
    const storage = await httpStorage(url)
    await storage.save(doc('dawn'))
    await storage.save(doc('ink'))
    assert.deepEqual(s.puts, [
      { match: undefined, none: '*' },
      { match: '"1"', none: undefined },
    ])
    // Saved elsewhere since: that read takes it, and the save made before it is not made over it.
    s.doc = JSON.stringify(doc('ember'))
    await storage.save(doc('dawn'))
    assert.equal(s.puts.length, 2)
    assert.deepEqual(storage.load(), doc('ember'))
  })

test('a create refused as another made it first takes that document, and the next save replaces it by its ETag', async () => {
  const { s, request } = server()
  const conditions: (string | null)[] = []
  const storage = await httpStorage('http://host/first', (async (url: unknown, init: RequestInit = {}) => {
    if (init.method === 'PUT') conditions.push(new Headers(init.headers).get('If-Match'))
    return request(url as string, init)
  }) as typeof fetch)
  s.doc = JSON.stringify(doc('ember'))
  s.rev = 7
  await storage.save(doc('ink'))
  await storage.save(doc('ink'))
  assert.deepEqual(conditions, [null, '"7"'])
  assert.deepEqual(JSON.parse(s.doc!), doc('ink'))
})

for (const status of [401, 403] as const)
  test(`a ${status} is told to onDenied, from the first read, a revalidation and a save; another failure is not`, async (t) => {
    quiet(t)
    const { request } = server()
    let answer = 0
    const gated = (async (url: unknown, init?: RequestInit) =>
      answer ? new Response(null, { status: answer }) : request(url as string, init)) as typeof fetch
    const denied: number[] = []
    const open = () => httpStorage(`http://host/denied${status}`, gated, (s) => denied.push(s))
    answer = status
    await assert.rejects(open(), new RegExp(`GET .* answered ${status}`))
    assert.deepEqual(denied, [status])

    answer = 0
    const storage = await open()
    answer = status
    // The listener's own read, as it starts.
    const stop = storage.onChange(() => {})
    await settled()
    assert.deepEqual(denied, [status, status])
    await assert.rejects(storage.save(doc('ink')), new RegExp(`PUT .* answered ${status}`))
    assert.deepEqual(denied, [status, status, status])
    answer = 500
    await assert.rejects(storage.save(doc('ink')), /answered 500/)
    assert.equal(denied.length, 3)
    stop()
  })

for (const discard of [false, true])
  test(`a save waiting behind a read as the page stops is ${discard ? 'dropped with discard' : 'made'}`, async () => {
    const { s, slow, holdNextGet, release } = held()
    const storage = await httpStorage(`http://host/stop${discard}`, slow)
    const first = { skin: {}, workspaces: [{ id: 'w1', home: [], windows: [] }] } as Document
    const store = createDesktopStore({ document: storage.load(), fallback: first })
    holdNextGet() // the read made as the listener starts
    const stop = connect(store, storage)
    store.getState().setSkin({ wallpaper: 'ink' })
    // Given to the storage as the page is hidden, and queued there behind the read.
    const queued = storage.save(store.getState().doc)
    await settled()
    if (discard) stop({ discard })
    else stop()
    release()
    await queued
    await settled()
    assert.equal(s.puts > 0, !discard)
    assert.equal(s.doc === undefined, discard)
  })
