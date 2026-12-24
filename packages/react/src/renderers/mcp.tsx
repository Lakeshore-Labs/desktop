// The renderer for an MCP Apps view, as the specification's reference host draws one: the host's sandbox proxy page in
// a frame on another origin, under the policy its server sends as an HTTP header for the view's declared domains, and
// the view's HTML in a frame inside that. Hosted over the SDK's AppBridge: the theme and its tool as its context, the
// tool's input and result; torn down when its frame leaves the document. With the server's MCP client the bridge
// forwards the view's resources and prompts to the server itself, and its tool calls to a tool apps may call. A window is the view's display: inline
// as it stands, fullscreen zoomed, picture-in-picture small in the corner (the window's `pip`).
import { useEffect, useRef, type ComponentType } from 'react'
import {
  AppBridge,
  PostMessageTransport,
  RESOURCE_MIME_TYPE,
  buildAllowAttribute,
  getToolUiResourceUri,
  type McpUiDisplayMode,
  type McpUiHostCapabilities,
  type McpUiHostContext,
  type McpUiResourcePermissions,
  type McpUiResourceCsp,
  type McpUiStyles,
} from '@modelcontextprotocol/ext-apps/app-bridge'
import type { Client } from '@modelcontextprotocol/client'
import { Validator } from '@cfworker/json-schema'
import { normalize, type Action } from '../core/index.ts'
import type { Entry } from '../listed.ts'
import type { CallTool } from '../tools.ts'
import { view as desktop } from '../view.ts'
import { endWhenGone, keep } from './lifetime.ts'
import type { RendererProps } from '../desktop.tsx'

type CallToolResult = Awaited<ReturnType<NonNullable<AppBridge['oncalltool']>>>
type Theme = 'light' | 'dark'
// A tool's icons, as MCP gives them.
type ToolIcon = { src: string; mimeType?: string; sizes?: string[]; theme?: Theme }

// A view's scheme is the desktop's: the class dark on its element, which follows the skin's mode;
// the page's own where a view is drawn outside a desktop.
const root = () => desktop.el ?? document.documentElement
const scheme = {
  get: (): Theme => (root().closest('.dark') ? 'dark' : 'light'),
  // The scheme or the styles changed: the class, or the skin's tokens set on the element's style.
  subscribe(changed: () => void) {
    const observer = new MutationObserver(changed)
    observer.observe(root().closest('[data-desktop]') ?? root(), { attributes: true, attributeFilter: ['class', 'style'] })
    return () => observer.disconnect()
  },
}

/** A view the host gives: its HTML, the tool's input and result, and the server's tools it may call. */
export type View = {
  input?: Record<string, unknown>
  result?: unknown
  /** Run once, where no result is given or kept, with the window's arguments: its answer is the view's tool result,
   * which the window keeps, so a view loaded again is sent it and nothing is called. Given only for a tool that only reads. */
  call?: (args: Record<string, unknown>) => Promise<unknown>
  /** The server's MCP client: the view's tool calls, resources and prompts go to the server through it. */
  client?: Client
  /** Answers the view's tool calls where there is no client. */
  callTool?: (name: string, args: Record<string, unknown>) => Promise<CallToolResult>
  /** What the host's agent takes from a view; each is offered to the view only when given. */
  onMessage?: AppBridge['onmessage']
  onUpdateModelContext?: AppBridge['onupdatemodelcontext']
  onSampling?: AppBridge['oncreatesamplingmessage']
  permissions?: McpUiResourcePermissions
  html: string
  tool?: NonNullable<McpUiHostContext['toolInfo']>['tool']
  csp?: McpUiResourceCsp
  styles?: Record<string, string>
}

/** The renderer for these views, by `ui://` address. `sandbox` is the address of the host's MCP Apps sandbox proxy
 * page, which the host serves from an origin other than the desktop's, with the policy for `?csp=` as an HTTP header
 * (the ext-apps SDK's basic-host has the page and its server); without one no view is drawn. Made once for a set of
 * views: another call makes another component, and a window drawn by the first starts again under it. */
export function mcp(views: Record<string, View>, { sandbox }: { sandbox?: string } = {}): ComponentType<RendererProps> {
  const at = new Map(Object.entries(views).map(([address, v]) => [normalize(address), v]))
  // Keyed by the view, so a window taken to another view draws it afresh, in a frame of its own: a new view is never
  // given to the document an old one left in a frame.
  return (p) => {
    const address = normalize(p.open.item.address)
    return <Mcp key={address} {...p} view={at.get(address)} sandbox={sandbox} />
  }
}

// shadcn's palette as the MCP Apps style variables.
const palette = {
  '--color-background-primary': '--background',
  '--color-background-secondary': '--muted',
  '--color-background-tertiary': '--accent',
  '--color-background-inverse': '--primary',
  '--color-text-primary': '--foreground',
  '--color-text-secondary': '--muted-foreground',
  '--color-text-inverse': '--primary-foreground',
  '--color-text-danger': '--destructive',
  '--color-text-success': '--success',
  '--color-text-warning': '--warning',
  '--color-text-info': '--info',
  '--color-border-primary': '--border',
  '--color-border-secondary': '--input',
  '--color-ring-primary': '--ring',
  '--border-radius-md': '--radius',
}
const modes: McpUiDisplayMode[] = ['inline', 'fullscreen', 'pip']

// A base64 blob's bytes.
const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0))

// A file a view hands over: an embedded resource is saved by the browser, a link to one is opened.
function download(contents: Parameters<NonNullable<AppBridge['ondownloadfile']>>[0]['contents']) {
  for (const c of contents) {
    if (c.type === 'resource_link') {
      if (['http:', 'https:'].includes(URL.parse(c.uri)?.protocol ?? '')) window.open(c.uri, '_blank', 'noopener,noreferrer')
      continue
    }
    const r = c.resource as { uri: string; mimeType?: string; text?: string; blob?: string }
    const bytes = r.blob === undefined ? (r.text ?? '') : bytesOf(r.blob)
    const url = URL.createObjectURL(new Blob([bytes], { type: r.mimeType ?? 'application/octet-stream' }))
    Object.assign(document.createElement('a'), { href: url, download: r.uri.split('/').pop() || 'download' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

/** The window a view is in: its arguments and the tool result it keeps, its display mode now, and a request for another. */
type Display = {
  arguments(): Record<string, unknown> | undefined
  result(): unknown
  keep(result: unknown): void
  mode(): McpUiDisplayMode
  request(mode: McpUiDisplayMode): void
  close(): void
}

/** Hosts the view in its frame over MCP Apps: answers what it asks of its host, and sends it the tool's input and result once it is ready. */
function host(frame: HTMLIFrameElement, view: View, display: Display, proxy: string) {
  let live = true,
    asked = false,
    connected = false
  const present = (): McpUiHostContext => {
    const css = getComputedStyle(root()) // the desktop's, so a skin's tokens are the view's
    // A token the skin does not define is not sent: the view keeps its own default for it.
    const variables = Object.fromEntries(
      Object.entries({
        ...Object.fromEntries(Object.entries(palette).map(([key, name]) => [key, css.getPropertyValue(name).trim()])),
        '--font-sans': css.fontFamily,
        ...view.styles,
      }).filter(([, v]) => v),
    )
    return {
      platform: 'web',
      availableDisplayModes: modes,
      styles: { variables: variables as McpUiStyles },
      ...(view.tool && { toolInfo: { tool: view.tool } }),
      theme: scheme.get(),
      displayMode: display.mode(),
      containerDimensions: { width: frame.clientWidth, height: frame.clientHeight },
    }
  }
  const callTool = view.callTool
  const capabilities: McpUiHostCapabilities = {
    openLinks: {},
    downloadFile: {},
    logging: {},
    ...((view.client || callTool) && { serverTools: {} }),
    ...(view.client && { serverResources: {} }),
    ...(view.onMessage && { message: { text: {} } }),
    ...(view.onUpdateModelContext && { updateModelContext: { text: {}, structuredContent: {} } }),
    ...(view.onSampling && { sampling: {} }),
  }
  const bridge = new AppBridge(view.client ?? null, { name: 'desktop', version: '0' }, capabilities, {
    hostContext: present(),
  })
  if (callTool && !view.client)
    bridge.oncalltool = ({ name, arguments: args }) =>
      callTool(name, args ?? {}).catch((error: unknown) => ({
        isError: true,
        content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
      }))
  bridge.onopenlink = async ({ url }) => {
    if (!['http:', 'https:'].includes(URL.parse(url)?.protocol ?? '')) return { isError: true }
    window.open(url, '_blank', 'noopener,noreferrer')
    return {}
  }
  bridge.ondownloadfile = async ({ contents }) => {
    download(contents)
    return {}
  }
  bridge.onloggingmessage = ({ level, data }) =>
    console[level === 'debug' || level === 'info' ? level : level === 'warning' || level === 'notice' ? 'warn' : 'error'](data)
  bridge.onrequestdisplaymode = async ({ mode }) => {
    display.request(mode)
    return { mode }
  }
  bridge.onrequestteardown = () => display.close()
  if (view.onMessage) bridge.onmessage = view.onMessage
  if (view.onUpdateModelContext) bridge.onupdatemodelcontext = view.onUpdateModelContext
  if (view.onSampling) bridge.oncreatesamplingmessage = view.onSampling
  // The frame fills the window, the view's container: the view is told its size as it changes, never sized by its content.
  // Before the bridge is connected there is no one to tell; the view is given the context as it is when it connects.
  const update = () => void (connected && live && bridge.setHostContext(present()))
  const resized = new ResizeObserver(update)
  resized.observe(frame)
  let ready = false,
    told = ''
  // The window's arguments (its saved state) and its result, sent once the view is ready and again whenever the window
  // has others, as an agent opening it again with new arguments gives it. The result the window keeps, else the one given,
  // else the tool's, called once and kept, an error the tool answered included: a view loaded again, by a reload or a
  // window reopened, is sent its result and never runs its tool again. A call that was never answered keeps nothing.
  // A result belongs to the request that made it, and the latest wins, as in any fetch race: each call is numbered, and
  // an answer is kept only from the last call made, while the window still has its arguments (a hidden workspace's
  // window may be given others before this runs again) and no result of its own (an agent's newer call), and while
  // this view's bridge lasts. Arguments written again as they were (the document saved anew) call nothing anew.
  let calls = 0
  const tell = async () => {
    if (!ready) return
    const args = display.arguments() ?? view.input ?? {}
    let result = display.result() ?? (display.arguments() ? undefined : view.result)
    if (told === JSON.stringify([args, result ?? null])) return
    told = JSON.stringify([args, result ?? null])
    void bridge.sendToolInput({ arguments: args })
    if (result === undefined && view.call) {
      const call = ++calls,
        latest = () =>
          live && call === calls && display.result() === undefined && JSON.stringify(display.arguments() ?? view.input ?? {}) === JSON.stringify(args)
      try {
        result = await view.call(args)
        if (!latest()) return
        told = JSON.stringify([args, result])
        display.keep(result)
      } catch (error) {
        if (!latest()) return
        result = { isError: true, content: [{ type: 'text', text: String(error) }] }
      }
    }
    if (result) void bridge.sendToolResult(result as Parameters<AppBridge['sendToolResult']>[0])
  }
  // Each initialisation is a new app in the frame, one restarted included, which has been told nothing.
  bridge.oninitialized = async () => {
    ready = true
    told = ''
    await tell()
  }
  // The frame's window stays the same whatever page is in it, and a view, which shares the proxy's origin, can take the
  // frame to a page under no policy. So only the proxy's origin is heard and posted to: a message from the frame at
  // any other origin ends the bridge, and is stopped here: this listener is added before the SDK's transport's own,
  // which compares the window alone.
  const guard = (e: MessageEvent) => {
    if (!frame.contentWindow || e.source !== frame.contentWindow) return
    if (e.origin !== proxy) {
      e.stopImmediatePropagation()
      detach()
      return
    }
    // The proxy says when it is ready, once; the bridge then connects to it and gives it the view to draw inside.
    if (asked || e.data?.method !== 'ui/notifications/sandbox-proxy-ready') return
    asked = true
    const target = { postMessage: (message: unknown) => frame.contentWindow?.postMessage(message, proxy) } as Window
    void bridge
      .connect(new PostMessageTransport(target, frame.contentWindow!))
      .then(() => {
        if (!live) return
        // The SDK's connect forwards a view's tool calls to the client as they come; the host, not the SDK, keeps a
        // view to the tools its server lets apps call. Set before the view has its HTML, so before it can call one.
        if (view.client) bridge.oncalltool = forApps(view.client)
        connected = true
        bridge.setHostContext(present())
        return bridge.sendSandboxResourceReady({ html: view.html, csp: view.csp, permissions: view.permissions })
      })
      .catch(() => {})
  }
  addEventListener('message', guard, true)
  const detach = () => {
    if (!live) return
    live = false
    resized.disconnect()
    removeEventListener('message', guard, true)
    if (ready) void bridge.teardownResource({}).catch(() => {})
    ready = false
    void bridge.close()
  }
  return {
    present: update,
    tell: () => void tell(),
    detach,
  }
}

type McpTool = Awaited<ReturnType<Client['listTools']>>['tools'][number]
/** Whether a server leaves a tool visible to the model or to its apps: MCP Apps' `_meta.ui.visibility`, where none given
 * means both. */
const visibleTo = (tool: McpTool, who: 'model' | 'app') => {
  const visibility = (tool._meta?.ui as { visibility?: unknown } | undefined)?.visibility
  return !Array.isArray(visibility) || visibility.includes(who)
}

/** A view's tool call, forwarded to its server only for a tool the server lists and leaves visible to apps. */
const forApps = (client: Client): NonNullable<AppBridge['oncalltool']> => async (params, extra) => {
  let cursor: string | undefined, tool: McpTool | undefined
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined, { signal: extra.mcpReq.signal })
    tool = page.tools.find((t) => t.name === params.name)
    cursor = page.nextCursor
  } while (!tool && cursor)
  if (!tool || !visibleTo(tool, 'app')) throw new Error(`Not a tool this app may call: ${params.name}`)
  return client.request({ method: 'tools/call', params }, { signal: extra.mcpReq.signal }) as Promise<CallToolResult>
}

// JSON Schema keywords whose value is data (an instance), not a schema, and those whose value maps names to schemas.
const instances = new Set(['const', 'enum', 'default', 'examples']),
  named = new Set(['properties', 'patternProperties', 'dependentSchemas', '$defs', 'definitions'])
// Whether a schema uses a keyword anywhere in it: in the schema or a subschema, not as a value or a property's name.
const usesKeyword = (schema: unknown, keyword: string): boolean =>
  Array.isArray(schema)
    ? schema.some((s) => usesKeyword(s, keyword))
    : typeof schema === 'object' && schema !== null &&
      Object.entries(schema).some(([k, v]) =>
        k === keyword ||
        (!instances.has(k) &&
          (named.has(k) && typeof v === 'object' && v !== null
            ? Object.values(v).some((s) => usesKeyword(s, keyword))
            : usesKeyword(v, keyword))),
      )

// Whether a tool's input schema takes no arguments at all: what a click, which has none to give, may call it with. A
// schema the validator cannot fully evaluate counts as needing arguments: a $ref it cannot resolve throws, and
// @cfworker/json-schema does not implement Draft 2020-12's $dynamicRef, which it would pass over.
const takesNone = (schema: unknown) => {
  if (usesKeyword(schema, '$dynamicRef')) return false
  try {
    return new Validator((schema ?? {}) as never, '2020-12', false).validate({}).valid
  } catch {
    return false
  }
}

/** A server's views: every tool that has a `ui://` resource of an MCP App's HTML, as an entry to list and the view to
 * draw it. The client is the host's own, connected and signed in as the host chooses. A tool that only reads
 * (`annotations.readOnlyHint`) and whose input schema takes no arguments is listed, and opening it calls it once with none; any other has
 * its view alone, for an agent to open with the tool's input and result, as MCP Apps' host shows the result of a call
 * the model made: the desktop never runs a tool with side effects on its own. */
export async function fromMcpServer(
  client: Client,
  given: Pick<View, 'onMessage' | 'onUpdateModelContext' | 'onSampling'> = {},
): Promise<{ listed: Entry[]; views: Record<string, View>; call: CallTool }> {
  const listed: Entry[] = [],
    views: Record<string, View> = {}
  // One resource may serve several tools: it is read once.
  const resources = new Map<string, ReturnType<Client['readResource']>>()
  // The views the agent's model may open, by their address and by their tool's name, as the model names a tool: each
  // tool the server leaves visible to the model (MCP Apps' `_meta.ui.visibility`; none given means both). A Map, so a
  // name such as `constructor` is only ever a tool's.
  const callable = new Map<string, { address: string; tool: NonNullable<View['tool']> }>()
  let cursor: string | undefined
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined)
    cursor = page.nextCursor
    for (const tool of page.tools) {
      const uri = getToolUiResourceUri(tool)
      if (!uri) continue
      if (!resources.has(uri)) resources.set(uri, client.readResource({ uri }))
      const { contents } = await resources.get(uri)!
      const content = contents[0] as
        | { mimeType?: string; text?: string; blob?: string; _meta?: { ui?: { csp?: McpUiResourceCsp; permissions?: McpUiResourcePermissions } } }
        | undefined
      if (content?.mimeType !== RESOURCE_MIME_TYPE) continue
      const html = content.text ?? (content.blob === undefined ? undefined : new TextDecoder().decode(bytesOf(content.blob)))
      if (html === undefined) continue
      // One resource may serve several tools, so the tool is part of the address.
      const address = `${uri}#${tool.name}`,
        icons = (tool as { icons?: ToolIcon[] }).icons
      // A tool kept for apps alone is the view's to call, never the desktop's on the agent's or the user's behalf.
      const forModel = visibleTo(tool, 'model'),
        reads = forModel && tool.annotations?.readOnlyHint === true
      views[address] = {
        ...given,
        html,
        client,
        tool,
        csp: content._meta?.ui?.csp,
        permissions: content._meta?.ui?.permissions,
        ...(reads && { call: (args: Record<string, unknown>) => client.callTool({ name: tool.name, arguments: args }) }),
      }
      if (forModel)
        for (const key of [address, tool.name]) callable.set(key, { address, tool })
      if (reads && takesNone(tool.inputSchema))
        listed.push({
          id: address,
          name: tool.title ?? tool.name,
          ...(icons && { icons: icons.map((i) => ({ src: i.src, type: i.mimeType, sizes: i.sizes?.join(' '), theme: i.theme })) }),
          address,
        })
    }
  } while (cursor)
  // The agent's call of a tool with its arguments, for <Desktop call>, by its view's address or its tool's name: the view
  // to open and the server's answer, which its window shows and keeps, so the view calls nothing itself.
  const call: CallTool = (app, args) => {
    const found = callable.get(app)
    if (!found) return
    const { address, tool } = found
    return client.callTool({ name: tool.name, arguments: args }).then((result) => ({ address, name: tool.title ?? tool.name, result }))
  }
  return { listed, views, call }
}

function Mcp({ view, sandbox, open, dispatch, onCloseWindow }: RendererProps & { view?: View; sandbox?: string }) {
  const el = useRef<HTMLIFrameElement>(null),
    connection = useRef<ReturnType<typeof host>>(undefined)
  // The window as it is now, read when the view asks.
  const win = useRef<{ open: RendererProps['open']; dispatch(a: Action): void; close?(): void }>({ open, dispatch })
  Object.assign(win.current, { open, dispatch, close: onCloseWindow })
  const display = useRef<Display>({
    arguments: () => win.current.open.state?.arguments as Record<string, unknown> | undefined,
    result: () => win.current.open.state?.result,
    keep: (result) =>
      win.current.dispatch({ type: 'state', id: win.current.open.id, state: { ...win.current.open.state, result } }),
    // A card is drawn in its place on Home, whatever the view asks.
    mode() {
      const { open } = win.current
      return 'kind' in open ? 'inline' : open.zoomed ? 'fullscreen' : open.pip ? 'pip' : 'inline'
    },
    request(mode) {
      const { open, dispatch } = win.current
      dispatch({ type: 'zoom', id: open.id, zoomed: mode === 'fullscreen' })
      dispatch({ type: 'pip', id: open.id, pip: mode === 'pip' })
    },
    close: () => win.current.close?.(),
  }).current
  // The proxy's page, on an origin that is not the desktop's: a frame at the desktop's own could reach its page.
  // Only http(s): a javascript: address would run in the frame's first document, which is the desktop's own.
  const proxy = sandbox === undefined ? undefined : URL.parse(sandbox, location.href),
    page = proxy && /^https?:$/.test(proxy.protocol) && proxy.origin !== location.origin ? proxy : undefined
  useEffect(() => {
    const frame = el.current
    if (!view || !frame || !page) return
    if (!connection.current) {
      connection.current = host(frame, view, display, page.origin)
      const src = new URL(page)
      if (view.csp) src.searchParams.set('csp', JSON.stringify(view.csp))
      frame.src = src.href
    }
    const owned = connection.current,
      switched = scheme.subscribe(owned.present)
    // The scheme as it is now too: a workspace kept hidden runs no effects, so a change made while it
    // was hidden reaches its views as it shows again. The bridge sends only what changed.
    owned.present()
    keep(owned)
    return () => {
      switched()
      endWhenGone(frame, owned, () => {
        owned.detach()
        if (connection.current === owned) connection.current = undefined
      })
    }
  }, [view, page?.href])
  // The view is told its display mode again when the window is zoomed, put in the corner or put back.
  const { zoomed, pip } = 'kind' in open ? {} : open
  useEffect(() => void connection.current?.present(), [zoomed, pip])
  // And its arguments and result again when the window's change.
  const told = JSON.stringify([open.state?.arguments ?? null, open.state?.result ?? null])
  useEffect(() => connection.current?.tell(), [told])
  if (!view) return <p className="p-4 text-sm text-muted-foreground">No view is given for {open.item.address}.</p>
  if (!page)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        This view cannot be shown here: the page gives no sandbox for MCP Apps on an origin other than its own.
      </p>
    )
  return (
    <iframe
      ref={el}
      title={open.item.address}
      className="block size-full border-0"
      // The proxy's own sandbox, as the specification's host sets it; the proxy checks who embeds it by the referrer.
      sandbox="allow-scripts allow-same-origin allow-forms"
      referrerPolicy="origin"
      allow={buildAllowAttribute(view.permissions) || undefined}
    />
  )
}
