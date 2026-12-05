// @vitest-environment-options {"settings":{"disableIframePageLoading":true}}
import { render } from '@testing-library/react'
import { Activity } from 'react'
import { expect, test, vi } from 'vitest'
import { fromMcpServer, mcp } from './mcp.tsx'

// What the view was told of its host, each time the desktop presented it.
const presented = vi.hoisted(() => vi.fn())
const sent = vi.hoisted(() => vi.fn())
const closed = vi.hoisted(() => vi.fn())
const transports = vi.hoisted(() => [] as { target: unknown }[])
const bridges = vi.hoisted(
  () =>
    [] as {
      oncalltool?: (params: unknown, extra: unknown) => Promise<unknown>
      oninitialized?: () => Promise<void>
      results: unknown[]
      inputs: unknown[]
    }[],
)
vi.mock('@modelcontextprotocol/ext-apps/app-bridge', () => ({
  AppBridge: class {
    oncalltool?: (params: unknown, extra: { mcpReq: { signal?: AbortSignal } }) => Promise<unknown>
    oninitialized?: () => Promise<void>
    results: unknown[] = []
    inputs: unknown[] = []
    constructor(private client: { request(r: unknown, o: unknown): Promise<unknown> } | null) {
      bridges.push(this as never)
    }
    sendToolInput = async (i: unknown) => void this.inputs.push(i)
    sendToolResult = async (r: unknown) => void this.results.push(r)
    setHostContext = presented
    // As the SDK's connect does: given a client, every tools/call the view sends is forwarded to it, unchecked.
    connect = async () => {
      const client = this.client
      if (client) this.oncalltool = (params, extra) => client.request({ method: 'tools/call', params }, { signal: extra.mcpReq.signal })
    }
    sendSandboxResourceReady = sent
    teardownResource = async () => {}
    close = async () => void closed()
  },
  PostMessageTransport: class {
    constructor(public target: unknown) {
      transports.push(this)
    }
  },
  buildAllowAttribute: () => '',
  RESOURCE_MIME_TYPE: 'text/html;profile=mcp-app',
  getToolUiResourceUri: (tool: { _meta?: { ui?: { resourceUri?: string } } }) => tool._meta?.ui?.resourceUri,
}))

// The frame's window, which the test's DOM does not make while it loads no pages: something to be a message's source.
const windowOf = (frame: HTMLIFrameElement) => {
  const view = { postMessage: vi.fn() }
  Object.defineProperty(frame, 'contentWindow', { value: view, configurable: true })
  return view as unknown as Window & { postMessage: ReturnType<typeof vi.fn> }
}

test('a view on a workspace kept hidden while the scheme changes is given the scheme when it shows again', async () => {
  const Mcp = mcp({ 'ui://view': { html: '<p>view</p>' } }, { sandbox: 'https://sandbox.test/' })
  const shown = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <Mcp
        open={{ id: 'window:1', item: { address: 'ui://view' }, mode: 'window', minimised: false }}
        front
        dispatch={() => {}}
      />
    </Activity>
  )
  const { rerender, container } = render(shown('visible'))
  // The proxy is ready, so the bridge is connected and there is a view to tell.
  window.dispatchEvent(
    new MessageEvent('message', {
      source: windowOf(container.querySelector('iframe')!),
      origin: 'https://sandbox.test',
      data: { method: 'ui/notifications/sandbox-proxy-ready' },
    }),
  )
  await vi.waitFor(() => expect(presented).toHaveBeenCalled())
  rerender(shown('hidden'))
  document.documentElement.classList.add('dark')
  rerender(shown('visible'))
  expect(presented.mock.lastCall?.[0]).toMatchObject({ theme: 'dark' })
  document.documentElement.classList.remove('dark')
})

test("a view is drawn in the host's sandbox proxy, on another origin, and given its HTML once the proxy is ready", async () => {
  const csp = { connectDomains: ['https://api.example'] }
  const window1 = { id: 'window:1', item: { address: 'ui://view' }, mode: 'window' as const, minimised: false }
  const Mcp = mcp({ 'ui://view': { html: '<p>view</p>', csp } }, { sandbox: 'https://sandbox.test/' })
  const { container, unmount } = render(<Mcp open={window1} front dispatch={() => {}} />)
  const frame = container.querySelector('iframe')!
  // The policy is the proxy's HTTP header, which the proxy's server makes from this.
  expect(frame.src).toBe(`https://sandbox.test/?csp=${encodeURIComponent(JSON.stringify(csp))}`)
  expect(frame.hasAttribute('srcdoc')).toBe(false)
  expect(sent).not.toHaveBeenCalled()
  const view = windowOf(frame)
  const ready = (origin: string) =>
    window.dispatchEvent(new MessageEvent('message', { source: view, origin, data: { method: 'ui/notifications/sandbox-proxy-ready' } }))
  ready('https://sandbox.test')
  await vi.waitFor(() => expect(sent).toHaveBeenCalledWith({ html: '<p>view</p>', csp, permissions: undefined }))
  // The bridge posts to the proxy's origin alone, and a message from the frame at another origin ends it.
  ;(transports.at(-1)!.target as Window).postMessage({ jsonrpc: '2.0' }, '*')
  expect(view.postMessage).toHaveBeenCalledWith({ jsonrpc: '2.0' }, 'https://sandbox.test')
  closed.mockClear()
  window.dispatchEvent(new MessageEvent('message', { source: view, origin: 'https://elsewhere.test', data: { jsonrpc: '2.0', id: 1, method: 'tools/call' } }))
  expect(closed).toHaveBeenCalled()
  unmount()

  // Only the proxy's own origin is heard: a page the frame was taken to says it is ready and is given nothing.
  sent.mockClear()
  const taken = render(<Mcp open={window1} front dispatch={() => {}} />)
  window.dispatchEvent(
    new MessageEvent('message', {
      source: windowOf(taken.container.querySelector('iframe')!),
      origin: 'https://elsewhere.test',
      data: { method: 'ui/notifications/sandbox-proxy-ready' },
    }),
  )
  await new Promise((r) => setTimeout(r))
  expect(sent).not.toHaveBeenCalled()
  taken.unmount()

  // No sandbox, or one at the desktop's own origin, draws no view: a frame there could reach the desktop's page.
  for (const sandbox of [undefined, location.origin + '/sandbox.html', 'javascript:parent.document.title=1//', 'data:text/html,x']) {
    const Bare = mcp({ 'ui://view': { html: '<p>view</p>' } }, { sandbox })
    const drawn = render(<Bare open={window1} front dispatch={() => {}} />)
    expect(drawn.container.querySelector('iframe')).toBeNull()
    drawn.unmount()
  }
})

test("a server's tools that have a view are listed, each with its resource's HTML and a call of its tool", async () => {
  const called: unknown[] = []
  const client = {
    listTools: async () => ({
      tools: [
        { name: 'budget', title: 'Budget', annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: 'ui://budget/app.html' } } },
        { name: 'no-view' },
        { name: 'report', annotations: { readOnlyHint: true }, inputSchema: { required: ['month'] }, _meta: { ui: { resourceUri: 'ui://budget/app.html' } } },
      ],
    }),
    readResource: async ({ uri }: { uri: string }) => ({
      contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: '<p>budget</p>', _meta: { ui: { csp: { connectDomains: ['https://api.example'] } } } }],
    }),
    callTool: async (params: unknown) => (called.push(params), { content: [] }),
  }
  const { listed, views } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  const address = 'ui://budget/app.html#budget'
  expect(listed).toEqual([{ id: address, name: 'Budget', address }])
  expect(views[address]).toMatchObject({ html: '<p>budget</p>', csp: { connectDomains: ['https://api.example'] } })
  // A tool that needs arguments is not listed, and its view is there for an agent to open with them.
  await views['ui://budget/app.html#report'].call!({ month: 'May' })
  expect(called).toEqual([{ name: 'report', arguments: { month: 'May' } }])
})

test("the host's call runs any tool the model may call, by its view's address or its tool's name, read-only or not", async () => {
  const called: unknown[] = []
  const view = (name: string, more: object = {}) => ({ name, ...more, _meta: { ui: { resourceUri: 'ui://mail/app.html' } } })
  const client = {
    listTools: async () => ({
      tools: [
        view('send'),
        // A read-only tool that needs arguments: not listed, and opened only by an agent with them.
        view('weather', { annotations: { readOnlyHint: true }, inputSchema: { type: 'object', anyOf: [{ required: ['city'] }, { required: ['station'] }] } }),
        // A name an object inherits is a name like any other.
        view('constructor'),
      ],
    }),
    readResource: async ({ uri }: { uri: string }) => ({ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: '<p>mail</p>' }] }),
    callTool: async (params: { name: string }) => (called.push(params), { content: [{ type: 'text', text: params.name }] }),
  }
  const { call } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  const ran = (name: string) => ({ address: `ui://mail/app.html#${name}`, name, result: { content: [{ type: 'text', text: name }] } })
  for (const name of ['send', 'weather', 'constructor']) {
    expect(await call(`ui://mail/app.html#${name}`, { city: 'Oslo' })).toEqual(ran(name))
    expect(await call(name, { city: 'Oslo' })).toEqual(ran(name))
  }
  expect(call('https://not.a.view/', {})).toBeUndefined()
  expect(call('toString', {})).toBeUndefined()
  expect(called).toHaveLength(6)
})

test("the host's call never runs a tool its server keeps for apps alone", async () => {
  const called: unknown[] = []
  const client = {
    listTools: async () => ({
      tools: [{ name: 'refresh', _meta: { ui: { resourceUri: 'ui://x', visibility: ['app'] } } }],
    }),
    readResource: async ({ uri }: { uri: string }) => ({ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: '<p>x</p>' }] }),
    callTool: async (params: unknown) => (called.push(params), { content: [] }),
  }
  const { call } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  expect(call('refresh', {})).toBeUndefined()
  expect(call('ui://x#refresh', {})).toBeUndefined()
  expect(called).toEqual([])
})

test('a tool its server keeps for apps alone is not listed, and its view never calls it, though it only reads and takes nothing', async () => {
  const client = {
    listTools: async () => ({
      tools: [{ name: 'refresh', annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: 'ui://x', visibility: ['app'] } } }],
    }),
    readResource: async ({ uri }: { uri: string }) => ({ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: '<p>x</p>' }] }),
    callTool: async () => ({ content: [] }),
  }
  const { listed, views } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  expect(listed).toEqual([])
  expect(views['ui://x#refresh'].call).toBeUndefined()
})

test("a tool's icons are its entry's, with their type and theme", async () => {
  const client = {
    listTools: async () => ({
      tools: [
        {
          name: 'budget',
          annotations: { readOnlyHint: true },
          icons: [{ src: 'https://x.example/b.png', mimeType: 'image/png', sizes: ['48x48', '96x96'], theme: 'dark' }],
          _meta: { ui: { resourceUri: 'ui://budget/app.html' } },
        },
      ],
    }),
    readResource: async ({ uri }: { uri: string }) => ({ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: '<p>budget</p>' }] }),
  }
  const { listed } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  expect(listed[0].icons).toEqual([{ src: 'https://x.example/b.png', type: 'image/png', sizes: '48x48 96x96', theme: 'dark' }])
})

test('a view calls through the server\'s client only the tools its server leaves visible to apps', async () => {
  sent.mockClear()
  const forwarded: unknown[] = []
  const signal = new AbortController().signal
  const listedWith: unknown[] = []
  const client = {
    listTools: async ({ cursor }: { cursor?: string } = {}, options?: unknown) => {
      listedWith.push(options)
      return cursor
        ? { tools: [{ name: 'refresh', _meta: { ui: { visibility: ['app'] } } }] }
        : {
            tools: [
              { name: 'budget' },
              { name: 'delete_all', _meta: { ui: { visibility: ['model'] } } },
              { name: 'nobody', _meta: { ui: { visibility: [] } } },
            ],
            nextCursor: 'next',
          }
    },
    request: async (r: { method: string; params: unknown }, options: unknown) => (forwarded.push({ ...r, options }), { content: [] }),
  }
  const Mcp = mcp({ 'ui://view': { html: '<p>view</p>', client: client as never } }, { sandbox: 'https://sandbox.test/' })
  const { container, unmount } = render(
    <Mcp open={{ id: 'window:1', item: { address: 'ui://view' }, mode: 'window', minimised: false }} front dispatch={() => {}} />,
  )
  window.dispatchEvent(
    new MessageEvent('message', {
      source: windowOf(container.querySelector('iframe')!),
      origin: 'https://sandbox.test',
      data: { method: 'ui/notifications/sandbox-proxy-ready' },
    }),
  )
  await vi.waitFor(() => expect(sent).toHaveBeenCalled())
  const call = (name: string) => bridges.at(-1)!.oncalltool!({ name, arguments: { a: 1 } }, { mcpReq: { signal } })
  await call('budget')
  await call('refresh')
  expect(forwarded).toEqual([
    { method: 'tools/call', params: { name: 'budget', arguments: { a: 1 } }, options: { signal } },
    { method: 'tools/call', params: { name: 'refresh', arguments: { a: 1 } }, options: { signal } },
  ])
  // A call the view cancels stops the listing too.
  expect(listedWith.length).toBeGreaterThan(0)
  expect(listedWith.every((o) => (o as { signal?: AbortSignal } | undefined)?.signal === signal)).toBe(true)
  // Only the model may call it, and a tool the server does not list is no tool: the view is refused both.
  await expect(call('delete_all')).rejects.toThrow('delete_all')
  await expect(call('nobody')).rejects.toThrow('nobody')
  await expect(call('missing')).rejects.toThrow('missing')
  expect(forwarded).toHaveLength(2)
  unmount()
})

test("only a tool that only reads is listed and called on its own; one with side effects, or arguments, is opened by an agent", async () => {
  const read = (text: string, mimeType = 'text/html;profile=mcp-app') => ({ contents: [{ uri: 'ui://x', mimeType, text }] })
  const client = {
    listTools: async () => ({
      tools: [
        { name: 'read', annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: 'ui://x' } } },
        { name: 'send', _meta: { ui: { resourceUri: 'ui://x' } } },
        { name: 'sendHinted', annotations: { readOnlyHint: false }, _meta: { ui: { resourceUri: 'ui://x' } } },
      ],
    }),
    readResource: async () => read('<p>x</p>'),
    callTool: async () => ({ content: [] }),
  }
  const { listed, views } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  expect(listed.map((l) => l.name)).toEqual(['read'])
  expect(views['ui://x#read'].call).toBeDefined()
  expect(views['ui://x#send'].call).toBeUndefined()
  expect(views['ui://x#sendHinted'].call).toBeUndefined()
})

test("a resource that is not an MCP App's HTML is no view; one given as a blob is read as UTF-8", async () => {
  const html = '<p>Grüße ✓</p>'
  const blob = btoa(String.fromCharCode(...new TextEncoder().encode(html)))
  const tools = [
    { name: 'blob', annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: 'ui://blob' } } },
    { name: 'plain', annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: 'ui://plain' } } },
  ]
  const client = {
    listTools: async () => ({ tools }),
    readResource: async ({ uri }: { uri: string }) => ({
      contents: [uri === 'ui://blob' ? { uri, mimeType: 'text/html;profile=mcp-app', blob } : { uri, mimeType: 'text/plain', text: 'x' }],
    }),
  }
  const { views } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  expect(views['ui://blob#blob'].html).toBe(html)
  expect(views['ui://plain#plain']).toBeUndefined()
})

// Opens the view in a window whose state is `state`, makes its proxy ready and its view initialised; answers what the
// view was sent, the calls made and what the window saved.
async function initialised(view: Parameters<typeof mcp>[0][string], state?: Record<string, unknown>) {
  const dispatched: unknown[] = []
  const Mcp = mcp({ 'ui://view': view }, { sandbox: 'https://sandbox.test/' })
  const r = render(
    <Mcp
      open={{ id: 'window:1', item: { address: 'ui://view' }, mode: 'window', minimised: false, ...(state && { state }) }}
      front
      dispatch={(a) => void dispatched.push(a)}
    />,
  )
  window.dispatchEvent(
    new MessageEvent('message', {
      source: windowOf(r.container.querySelector('iframe')!),
      origin: 'https://sandbox.test',
      data: { method: 'ui/notifications/sandbox-proxy-ready' },
    }),
  )
  await vi.waitFor(() => expect(bridges.at(-1)!.oninitialized).toBeDefined())
  const bridge = bridges.at(-1)!
  await bridge.oninitialized!()
  return { results: bridge.results, dispatched, unmount: r.unmount }
}

test("a view's tool is called once, and its result kept in the window: loaded again, the view is sent that, nothing called", async () => {
  const call = vi.fn(async () => ({ content: [{ type: 'text', text: 'one' }] }))
  const first = await initialised({ html: '<p>v</p>', call })
  expect(call).toHaveBeenCalledTimes(1)
  expect(first.results).toEqual([{ content: [{ type: 'text', text: 'one' }] }])
  expect(first.dispatched).toEqual([{ type: 'state', id: 'window:1', state: { result: { content: [{ type: 'text', text: 'one' }] } } }])
  first.unmount()
  const again = await initialised({ html: '<p>v</p>', call }, { result: { content: [{ type: 'text', text: 'one' }] } })
  expect(call).toHaveBeenCalledTimes(1)
  expect(again.results).toEqual([{ content: [{ type: 'text', text: 'one' }] }])
  again.unmount()
})

test('a view is told the size of the window it is in, and no style the desktop does not define', async () => {
  presented.mockClear()
  const { unmount } = await initialised({ html: '<p>v</p>' })
  const context = presented.mock.lastCall?.[0] as { containerDimensions?: unknown; styles?: { variables?: Record<string, string> } }
  expect(context.containerDimensions).toMatchObject({ width: expect.any(Number), height: expect.any(Number) })
  expect(Object.values(context.styles?.variables ?? {})).not.toContain('')
  unmount()
})

test('a tool that reads is listed only where its input schema takes no arguments at all, whatever the schema says it needs', async () => {
  const client = {
    listTools: async () => ({
      tools: [
        { name: 'either', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', anyOf: [{ required: ['city'] }, { required: ['station'] }] }, _meta: { ui: { resourceUri: 'ui://x' } } },
        { name: 'free', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { q: { type: 'string' } } }, _meta: { ui: { resourceUri: 'ui://x' } } },
        { name: 'bare', annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: 'ui://x' } } },
      ],
    }),
    readResource: async () => ({ contents: [{ uri: 'ui://x', mimeType: 'text/html;profile=mcp-app', text: '<p>x</p>' }] }),
  }
  const { listed } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  expect(listed.map((l) => l.name)).toEqual(['free', 'bare'])
})

test("a tool's error is its result too: kept, and a view loaded again is sent it and calls nothing; a call that never answered is tried again", async () => {
  const failed = { isError: true, content: [{ type: 'text', text: 'no such city' }] }
  const call = vi.fn(async () => failed)
  const first = await initialised({ html: '<p>v</p>', call })
  expect(first.dispatched).toEqual([{ type: 'state', id: 'window:1', state: { result: failed } }])
  first.unmount()
  const again = await initialised({ html: '<p>v</p>', call }, { result: failed })
  expect(call).toHaveBeenCalledTimes(1)
  expect(again.results).toEqual([failed])
  again.unmount()
  // A call that threw (the server not reached) has no result to keep.
  const unreached = await initialised({ html: '<p>v</p>', call: async () => Promise.reject(new Error('offline')) })
  expect(unreached.dispatched).toEqual([])
  unreached.unmount()
})

test("a view whose window's arguments and result change is sent them, as the window now has them", async () => {
  const Mcp = mcp({ 'ui://view': { html: '<p>v</p>' } }, { sandbox: 'https://sandbox.test/' })
  const at = (city: string) => ({ arguments: { city }, result: { content: [{ type: 'text', text: city }] } })
  const shown = (state: Record<string, unknown>) => <Mcp open={{ id: 'window:1', item: { address: 'ui://view' }, mode: 'window', minimised: false, state }} front dispatch={() => {}} />
  const r = render(shown(at('Boston')))
  window.dispatchEvent(
    new MessageEvent('message', { source: windowOf(r.container.querySelector('iframe')!), origin: 'https://sandbox.test', data: { method: 'ui/notifications/sandbox-proxy-ready' } }),
  )
  await vi.waitFor(() => expect(bridges.at(-1)!.oninitialized).toBeDefined())
  const bridge = bridges.at(-1)!
  await bridge.oninitialized!()
  r.rerender(shown(at('Oslo')))
  await vi.waitFor(() => expect(bridge.results.at(-1)).toEqual(at('Oslo').result))
  expect(bridge.inputs.at(-1)).toEqual({ arguments: { city: 'Oslo' } })
  // The same again sends nothing more.
  const count = bridge.results.length
  r.rerender(shown(at('Oslo')))
  await new Promise((ok) => setTimeout(ok))
  expect(bridge.results).toHaveLength(count)
  r.unmount()
})

test("a view is told the desktop's styles again when the skin changes them, not only when the scheme does", async () => {
  const { unmount } = await initialised({ html: '<p>v</p>' })
  presented.mockClear()
  document.documentElement.style.setProperty('--success', 'red')
  await vi.waitFor(() => expect(presented).toHaveBeenCalled())
  document.documentElement.style.removeProperty('--success')
  unmount()
})


test('an address an object inherits, such as constructor, is no view', () => {
  const Mcp = mcp({ 'ui://view': { html: '<p>v</p>' } }, { sandbox: 'https://sandbox.test/' })
  const { container, unmount } = render(
    <Mcp open={{ id: 'window:1', item: { address: 'constructor' }, mode: 'window', minimised: false }} front dispatch={() => {}} />,
  )
  expect(container.textContent).toContain('No view is given for constructor')
  unmount()
})

test("a schema the validator cannot fully evaluate needs arguments, and costs only its own tool its place in the launcher", async () => {
  const reads = (name: string, inputSchema: object) => ({ name, annotations: { readOnlyHint: true }, inputSchema, _meta: { ui: { resourceUri: 'ui://x' } } })
  const client = {
    listTools: async () => ({
      tools: [
        reads('free', { type: 'object' }),
        reads('external', { type: 'object', allOf: [{ $ref: 'https://schemas.example/args.json' }] }),
        reads('dynamic', { type: 'object', $defs: { needsCity: { $dynamicAnchor: 'needsCity', required: ['city'] } }, $dynamicRef: '#needsCity' }),
        reads('nested', { type: 'object', properties: { q: { allOf: [{ $dynamicRef: '#x' }] } } }),
        // "$dynamicRef" as a value, or as a property's name, is no keyword.
        reads('valued', { type: 'object', properties: { filter: { enum: ['$dynamicRef', 'tag'], default: { $dynamicRef: 1 } } } }),
        reads('named', { type: 'object', properties: { $dynamicRef: { type: 'string' } } }),
      ],
    }),
    readResource: async () => ({ contents: [{ uri: 'ui://x', mimeType: 'text/html;profile=mcp-app', text: '<p>x</p>' }] }),
  }
  const { listed, views } = await fromMcpServer(client as unknown as Parameters<typeof fromMcpServer>[0])
  expect(listed.map((l) => l.name)).toEqual(['free', 'valued', 'named'])
  expect(Object.keys(views)).toEqual(['ui://x#free', 'ui://x#external', 'ui://x#dynamic', 'ui://x#nested', 'ui://x#valued', 'ui://x#named'])
})

test("a view's late result belongs to the call that made it: one for arguments the window no longer has is neither kept nor sent", async () => {
  const answers = new Map<string, (r: unknown) => void>()
  const call = (args: Record<string, unknown>) => new Promise<unknown>((ok) => answers.set(args.city as string, ok))
  const Mcp = mcp({ 'ui://view': { html: '<p>v</p>', call } }, { sandbox: 'https://sandbox.test/' })
  let state: Record<string, unknown> = { arguments: { city: 'Boston' } }
  const dispatched: { state: Record<string, unknown> }[] = []
  const shown = () => (
    <Mcp
      open={{ id: 'window:1', item: { address: 'ui://view' }, mode: 'window', minimised: false, state }}
      front
      dispatch={(a) => void dispatched.push(a as never)}
    />
  )
  const r = render(shown())
  window.dispatchEvent(
    new MessageEvent('message', { source: windowOf(r.container.querySelector('iframe')!), origin: 'https://sandbox.test', data: { method: 'ui/notifications/sandbox-proxy-ready' } }),
  )
  await vi.waitFor(() => expect(bridges.at(-1)!.oninitialized).toBeDefined())
  const bridge = bridges.at(-1)!
  void bridge.oninitialized!()
  await vi.waitFor(() => expect(answers.has('Boston')).toBe(true))
  state = { arguments: { city: 'Oslo' } }
  r.rerender(shown())
  await vi.waitFor(() => expect(answers.has('Oslo')).toBe(true))
  const result = (city: string) => ({ content: [{ type: 'text', text: city }] })
  answers.get('Oslo')!(result('Oslo'))
  await vi.waitFor(() => expect(dispatched).toHaveLength(1))
  answers.get('Boston')!(result('Boston'))
  await new Promise((ok) => setTimeout(ok))
  expect(dispatched.map((a) => a.state)).toEqual([{ arguments: { city: 'Oslo' }, result: result('Oslo') }])
  expect(bridge.results).toEqual([result('Oslo')])
  r.unmount()
})

test('a view that initialises again, as an app restarted in its frame does, is sent its input and result again', async () => {
  const kept = { content: [{ type: 'text', text: 'one' }] }
  const { unmount } = await initialised({ html: '<p>v</p>' }, { arguments: { city: 'Oslo' }, result: kept })
  const bridge = bridges.at(-1)!
  await bridge.oninitialized!()
  expect(bridge.inputs).toEqual([{ arguments: { city: 'Oslo' } }, { arguments: { city: 'Oslo' } }])
  expect(bridge.results).toEqual([kept, kept])
  unmount()
})

test("a view's result is not kept from another view the window was taken to, whatever order the answers come in", async () => {
  const result = (text: string) => ({ content: [{ type: 'text', text }] })
  const answers: ((r: unknown) => void)[] = []
  const call = () => new Promise<unknown>((ok) => answers.push(ok))
  const Mcp = mcp({ 'ui://old': { html: '<p>old</p>', call }, 'ui://new': { html: '<p>new</p>', call } }, { sandbox: 'https://sandbox.test/' })
  const dispatched: { state: Record<string, unknown> }[] = []
  const shown = (address: string) => (
    <Mcp open={{ id: 'window:1', item: { address }, mode: 'window', minimised: false }} front dispatch={(a) => void dispatched.push(a as never)} />
  )
  // The window's bridge, its proxy ready.
  const ready = async (r: ReturnType<typeof render>) => {
    window.dispatchEvent(
      new MessageEvent('message', { source: windowOf(r.container.querySelector('iframe')!), origin: 'https://sandbox.test', data: { method: 'ui/notifications/sandbox-proxy-ready' } }),
    )
    await new Promise((ok) => setTimeout(ok))
    return bridges.at(-1)!
  }
  // Taken to another view with the same arguments while the old one's call is outstanding.
  const again = render(shown('ui://old'))
  const old = await ready(again)
  void old.oninitialized!()
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  again.rerender(shown('ui://new'))
  const fresh = await ready(again)
  // The old view's answer, come after the window was taken to the new one, before that has asked anything.
  answers[0](result('old'))
  await new Promise((ok) => setTimeout(ok))
  void fresh.oninitialized!()
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  answers[1](result('new'))
  await vi.waitFor(() => expect(dispatched).toHaveLength(1))
  expect(dispatched.map((a) => a.state.result)).toEqual([result('new')])
  again.unmount()
})

test("a hidden window's late result for arguments it no longer has is not kept, though its effects are held back", async () => {
  let answer: (r: unknown) => void = () => {}
  const call = () => new Promise<unknown>((ok) => (answer = ok))
  const Mcp = mcp({ 'ui://view': { html: '<p>v</p>', call } }, { sandbox: 'https://sandbox.test/' })
  const dispatched: unknown[] = []
  const shown = (mode: 'visible' | 'hidden', city: string) => (
    <Activity mode={mode}>
      <Mcp
        open={{ id: 'window:1', item: { address: 'ui://view' }, mode: 'window', minimised: false, state: { arguments: { city } } }}
        front
        dispatch={(a) => void dispatched.push(a)}
      />
    </Activity>
  )
  const r = render(shown('visible', 'Boston'))
  window.dispatchEvent(
    new MessageEvent('message', { source: windowOf(r.container.querySelector('iframe')!), origin: 'https://sandbox.test', data: { method: 'ui/notifications/sandbox-proxy-ready' } }),
  )
  await vi.waitFor(() => expect(bridges.at(-1)!.oninitialized).toBeDefined())
  void bridges.at(-1)!.oninitialized!()
  await new Promise((ok) => setTimeout(ok))
  // Hidden, the window is given other arguments: its effects wait for it to show, its render does not.
  r.rerender(shown('hidden', 'Oslo'))
  answer({ content: [{ type: 'text', text: 'Boston' }] })
  await new Promise((ok) => setTimeout(ok))
  expect(dispatched).toEqual([])
  r.unmount()
})

test('a window in picture-in-picture reports pip when its view is loaded again, as after a reload', async () => {
  presented.mockClear()
  const Mcp = mcp({ 'ui://view': { html: '<p>v</p>' } }, { sandbox: 'https://sandbox.test/' })
  const r = render(<Mcp open={{ id: 'window:1', item: { address: 'ui://view' }, mode: 'window', minimised: false, pip: true }} front dispatch={() => {}} />)
  window.dispatchEvent(
    new MessageEvent('message', { source: windowOf(r.container.querySelector('iframe')!), origin: 'https://sandbox.test', data: { method: 'ui/notifications/sandbox-proxy-ready' } }),
  )
  await vi.waitFor(() => expect(presented).toHaveBeenCalled())
  expect(presented.mock.lastCall?.[0]).toMatchObject({ displayMode: 'pip' })
  r.unmount()
})

test("a view's first call answering after the window was given a newer result for the same arguments is dropped", async () => {
  let answer: (r: unknown) => void = () => {}
  const call = () => new Promise<unknown>((ok) => (answer = ok))
  const Mcp = mcp({ 'ui://report': { html: '<p>r</p>', call } }, { sandbox: 'https://sandbox.test/' })
  const result = (n: number) => ({ content: [{ type: 'text', text: `${n} orders` }] })
  let state: Record<string, unknown> | undefined
  const dispatched: { state: Record<string, unknown> }[] = []
  const shown = () => (
    <Mcp open={{ id: 'card:1', item: { address: 'ui://report' }, mode: 'card', minimised: false, state }} front dispatch={(a) => void dispatched.push(a as never)} />
  )
  const r = render(shown())
  window.dispatchEvent(
    new MessageEvent('message', { source: windowOf(r.container.querySelector('iframe')!), origin: 'https://sandbox.test', data: { method: 'ui/notifications/sandbox-proxy-ready' } }),
  )
  await vi.waitFor(() => expect(bridges.at(-1)!.oninitialized).toBeDefined())
  const bridge = bridges.at(-1)!
  void bridge.oninitialized!()
  await vi.waitFor(() => expect(bridge.inputs).toHaveLength(1)) // its own call, under way
  // An agent opens it again, with the same (no) arguments and the answer it got itself.
  state = { arguments: {}, result: result(10) }
  r.rerender(shown())
  await vi.waitFor(() => expect(bridge.results).toEqual([result(10)]))
  answer(result(8))
  await new Promise((ok) => setTimeout(ok))
  expect(dispatched).toEqual([])
  expect(bridge.results).toEqual([result(10)])
  r.unmount()
})

test("a view's call answering after the window's arguments were written again as they were is kept: nothing newer came", async () => {
  let answer: (r: unknown) => void = () => {}
  const call = () => new Promise<unknown>((ok) => (answer = ok))
  const Mcp = mcp({ 'ui://report': { html: '<p>r</p>', call } }, { sandbox: 'https://sandbox.test/' })
  const result = { content: [{ type: 'text', text: '8 orders' }] }
  let state: Record<string, unknown> = { arguments: { store: 7 } }
  const dispatched: { state: Record<string, unknown> }[] = []
  const shown = () => (
    <Mcp open={{ id: 'card:1', item: { address: 'ui://report' }, mode: 'card', minimised: false, state }} front dispatch={(a) => void dispatched.push(a as never)} />
  )
  const r = render(shown())
  window.dispatchEvent(
    new MessageEvent('message', { source: windowOf(r.container.querySelector('iframe')!), origin: 'https://sandbox.test', data: { method: 'ui/notifications/sandbox-proxy-ready' } }),
  )
  await vi.waitFor(() => expect(bridges.at(-1)!.oninitialized).toBeDefined())
  const bridge = bridges.at(-1)!
  void bridge.oninitialized!()
  await vi.waitFor(() => expect(bridge.inputs).toHaveLength(1))
  // The document written again (its workspace renamed): the same arguments, a new object.
  state = { arguments: { store: 7 } }
  r.rerender(shown())
  answer(result)
  await vi.waitFor(() => expect(bridge.results).toEqual([result]))
  expect(dispatched.map((a) => a.state)).toEqual([{ arguments: { store: 7 }, result }])
  r.unmount()
})

test("of two calls with the same arguments, made either side of others, the later one's answer is the one kept", async () => {
  const answers: ((r: unknown) => void)[] = []
  const call = () => new Promise<unknown>((ok) => answers.push(ok))
  const Mcp = mcp({ 'ui://report': { html: '<p>r</p>', call } }, { sandbox: 'https://sandbox.test/' })
  const result = (n: number) => ({ content: [{ type: 'text', text: `${n} orders` }] })
  let state: Record<string, unknown> = { arguments: { store: 'A' } }
  const dispatched: { state: Record<string, unknown> }[] = []
  const shown = () => (
    <Mcp open={{ id: 'card:1', item: { address: 'ui://report' }, mode: 'card', minimised: false, state }} front dispatch={(a) => void dispatched.push(a as never)} />
  )
  const r = render(shown())
  window.dispatchEvent(
    new MessageEvent('message', { source: windowOf(r.container.querySelector('iframe')!), origin: 'https://sandbox.test', data: { method: 'ui/notifications/sandbox-proxy-ready' } }),
  )
  await vi.waitFor(() => expect(bridges.at(-1)!.oninitialized).toBeDefined())
  const bridge = bridges.at(-1)!
  void bridge.oninitialized!()
  await vi.waitFor(() => expect(answers).toHaveLength(1)) // A, the first
  state = { arguments: { store: 'B' } }
  r.rerender(shown())
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  state = { arguments: { store: 'A' } }
  r.rerender(shown())
  await vi.waitFor(() => expect(answers).toHaveLength(3)) // A again, the latest
  answers[0](result(8))
  await new Promise((ok) => setTimeout(ok))
  answers[2](result(10))
  await vi.waitFor(() => expect(bridge.results).toEqual([result(10)]))
  expect(dispatched.map((a) => a.state)).toEqual([{ arguments: { store: 'A' }, result: result(10) }])
  r.unmount()
})
