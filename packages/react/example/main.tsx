// The example host: a few web pages, one MCP Apps view and one pane of its own, drawn by a renderer of its entry's.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createRoot } from 'react-dom/client'
import {
  Appearance,
  createDesktopStore,
  Desktop,
  frame,
  fromDesignTokens,
  fromManifest,
  newId,
  presets,
  type Entry,
  type Wallpaper,
} from '../src/index.ts'
import { connect, httpStorage, localStorageStorage } from '../src/storage/index.ts'
import { fromMcpServer, mcp } from '../src/renderers/mcp.tsx'
import { themes } from '../src/themes/index.ts'
import './index.css'
import carbonSemantic from './tokens/carbon.semantic.tokens.json'
import pajamasSemantic from './tokens/pajamas.semantic.tokens.json'
import telekomSemantic from './tokens/telekom.semantic.tokens.json'
// An MCP Apps view as its server gave it: the HTML of the tool's `ui://` resource, and the tool's input and result.
import budget from './views/budget-allocator.html?raw'
import budgetCall from './views/budget-allocator.json'

// A web app is listed from its manifest, as a browser installs one. These are written out here: a
// host fetches each from the app, on its server where the app does not allow the browser to.
const listed: Entry[] = [
  fromManifest({ name: 'Wikipedia', start_url: '/wiki/Desktop_metaphor', scope: '/' }, 'https://en.wikipedia.org/'),
  fromManifest({ name: 'Example', start_url: '/' }, 'https://example.com/'),
  fromManifest({ name: 'Map', start_url: '/export/embed.html', scope: '/' }, 'https://www.openstreetmap.org/'),
  { id: 'budget', name: 'Budget', address: 'ui://budget-allocator' },
  { id: 'appearance', name: 'Appearance', address: 'desktop:appearance', renderer: Appearance },
]

// With ?mcp=<a server's URL>, every tool of that MCP server that has a view is listed too, and its
// view talks to the server: `npx @modelcontextprotocol/server-budget-allocator` is one to try.
const query = new URLSearchParams(location.search)
const serverUrl = query.get('mcp')
const server = serverUrl
  ? await (async () => {
      const client = new Client({ name: 'desktop-example', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(serverUrl)))
      return fromMcpServer(client)
    })().catch((e) => void console.error(e))
  : undefined
listed.push(...(server?.listed ?? []))

// A view is drawn in the sandbox proxy the example binary serves on its second address (cmd/example, -sandbox). The
// address is written here, never read from the page's own: with no binary running there, a view's frame stays empty.
const views = mcp(
  { 'ui://budget-allocator': { html: budget, ...budgetCall }, ...server?.views },
  { sandbox: 'http://localhost:5393/' },
)
// With ?tokens, three themes made from design systems' own tokens files, read as they publish them: IBM Carbon and
// GitLab Pajamas in the W3C Design Tokens format, and Deutsche Telekom Scale as the Tokens Studio plugin exports it
// from Figma. For each, one small file of ours gives each of the desktop's semantic tokens as an alias of one of theirs. Nothing of theirs
// is copied here, so a new release of their tokens is a new look.
type Tokens = Record<string, unknown>
const published = (path: string) => fetch(`https://unpkg.com/${path}`).then((r) => r.json() as Promise<Tokens>)
// Token sets laid over one another, as a design tool merges them: a group in both keeps the tokens of both.
const over = (...sets: Tokens[]): Tokens =>
  sets.reduce((all, set) => {
    for (const [k, v] of Object.entries(set)) {
      const had = all[k]
      const group = (x: unknown): x is Tokens => !!x && typeof x === 'object' && !('$value' in x) && !('value' in x)
      all[k] = group(had) && group(v) ? over(had, v) : v
    }
    return all
  }, {} as Tokens)
const fromTokens = async () => {
  const [colors, layout, white, g100, pajamas, pajamasDark, telekom] = await Promise.all(
    [
      '@carbon/colors/tokens/colors.tokens.json',
      '@carbon/layout/tokens/layout.tokens.json',
      '@carbon/themes/tokens/themes/white/theme.tokens.json',
      '@carbon/themes/tokens/themes/g100/theme.tokens.json',
      '@gitlab/ui/src/tokens/build/json/tokens.json',
      '@gitlab/ui/src/tokens/build/json/tokens.dark.json',
      '@telekom/design-tokens/dist/figma/design-tokens.all.json',
    ].map(published),
  )
  const scale = (mode: 'Light' | 'Dark') => over(telekom.Core as Tokens, telekom.Global as Tokens, telekom[mode] as Tokens)
  // The semantic tokens are read on their own and laid over the system's: one may have the name of one of its groups.
  return [
    {
      name: 'carbon',
      title: 'IBM Carbon',
      skin: {
        ...fromDesignTokens(over(colors, layout, white), over(colors, layout, g100)),
        ...fromDesignTokens(carbonSemantic),
        // The wallpaper too is the design system's (designWallpapers).
        wallpaper: 'carbon',
      },
    },
    {
      name: 'telekom',
      title: 'Telekom Scale',
      skin: {
        ...fromDesignTokens(scale('Light'), scale('Dark')),
        ...fromDesignTokens(telekomSemantic),
        // The wallpaper too is the design system's (designWallpapers).
        wallpaper: 'telekom',
      },
    },
    {
      name: 'pajamas',
      title: 'GitLab Pajamas',
      skin: {
        ...fromDesignTokens(pajamas, pajamasDark),
        ...fromDesignTokens(pajamasSemantic),
        // The wallpaper too is the design system's (designWallpapers).
        wallpaper: 'pajamas',
      },
    },
  ]
}
const offered = [...((query.has('tokens') && (await fromTokens().catch((e) => void console.error(e)))) || []), ...themes]
// The design systems' wallpapers, in their own colors, named by their themes, beside the library's.
const designWallpapers: Wallpaper[] = [
  { name: 'carbon', title: 'IBM Carbon', background: 'linear-gradient(160deg, var(--blue-60), var(--blue-90) 45%, var(--gray-100))' },
  { name: 'telekom', title: 'Telekom Scale', background: 'linear-gradient(160deg, var(--Color-Brand-Standard), var(--Color-Brand-Darker) 50%, var(--Color-Black))' },
  { name: 'pajamas', title: 'GitLab Pajamas', background: 'linear-gradient(160deg, var(--color-brand-orange-01p), var(--color-brand-purple-01p) 55%, var(--color-brand-charcoal))' },
]
// Served by the example binary, the session is kept at /session; under Vite alone that address is the page itself
// (Vite's fallback), its answer is no JSON, and the session is kept in this browser.
const storage = await httpStorage('/session').catch(() => localStorageStorage())
// On a first visit: an icon for each entry, a wallpaper, and the dock's pins.
const store = createDesktopStore({
  document: storage.load(),
  fallback: {
    skin: { wallpaper: 'dawn' },
    dock: listed.map((l) => ({ kind: 'icon', id: `dock-${l.id}`, entry: l.id })),
    workspaces: [
      {
        id: '1',
        open: [],
        icons: listed.map((l) => ({ id: newId(), item: { address: l.address }, entry: l.id })), // newId: crypto.randomUUID is HTTPS-only
      },
    ],
  },
  entries: listed,
})
connect(store, storage)

const desktop = (
  <Desktop
    store={store}
    // A renderer for each scheme an address may have, where its entry names none.
    renderers={{ 'https:': frame, 'http:': frame, 'ui:': views }}
    // The agent's open_app with arguments runs the server's tool and opens its view with the result.
    call={server?.call}
    themes={offered}
    wallpapers={query.has('tokens') ? [...presets, ...designWallpapers] : presets}
    name="desktop"
    // With ?sidebar, the Appearance pane is kept in the right sidebar, as a host keeps a chat there.
    sidebars={query.has('sidebar') ? { right: { address: 'desktop:appearance' } } : undefined}
  />
)
// With ?panel the desktop is drawn beside a host's own header and panel, in the box left for it.
createRoot(document.getElementById('root')!).render(
  query.has('panel') ? (
    <div className="grid h-full grid-cols-[280px_1fr] grid-rows-[56px_1fr]">
      <header className="col-span-2 border-b p-4 font-semibold">A host's header</header>
      <aside className="border-r p-4 text-sm text-muted-foreground">A host's panel</aside>
      <main className="min-h-0 min-w-0">{desktop}</main>
    </div>
  ) : (
    desktop
  ),
)
