<div align="center">

<h1>desktop</h1>

<p><strong>A desktop for web apps, as a React library.</strong><br>
Workspaces, floating and tiled windows, a dock, a launcher, an overview and a phone layout,<br>
all kept in one JSON document.</p>

</div>

![Wikipedia, a map and an MCP App view in windows on the desktop's default shell](docs/images/hero.jpg)

A window holds an ordinary web page in an `<iframe>`, an [MCP Apps](https://github.com/modelcontextprotocol/ext-apps)
view, or one of your own React components. The library defines no protocol between a page and its host:
apps are [Web App Manifests](https://www.w3.org/TR/appmanifest/), an agent's tools are registered through
[WebMCP](https://github.com/webmachinelearning/webmcp), and a user's desktop is one HTTP resource, read with `GET`
and replaced with `PUT` and `If-Match`.

## Features

- **Windows**: drag, resize, minimise to the dock, zoom, snap to the halves with Ctrl+Alt and an arrow, and
  keyboard Move and Resize from the window menu.
- **Tiling**: shells that arrange windows automatically in columns, and layouts you choose (halves, thirds,
  main and side, quarters) in any shell, with lines you drag between windows.
- **Workspaces**: as many pages as you need, swiped between, with an overview (F3) that spreads out every
  window and shows each workspace along the top.
- **Home**: icons, folders and cards on a grid on each workspace, a dock shared by every workspace, and a
  launcher with search. Drop one icon on another to make a folder, on Home or in the dock.
- **Shells as data**: eleven shipped shells, from a macOS-like menu bar and dock to a taskbar, a floating
  island and a side rail. A shell is one JSON file, and users can add their own.
- **Themes**: 49 light and dark themes, eleven wallpapers, and every colour and size as a CSS custom
  property. Themes can be read from W3C Design Tokens files or a shadcn registry item.
- **Phone layout**: below 768 px the desktop becomes a home screen whose apps open full screen.
- **Sidebars**: a left and a right column for an app such as a chat, shown on every workspace.
- **Agents**: 14 WebMCP tools (`list_windows`, `open_app`, `snap_window`, `switch_workspace`, `set_theme`
  and more), each doing exactly what the same click does.
- **One document**: everything the user arranges is a JSON document with a JSON Schema, saved after each
  change and shared across tabs and devices through optimistic concurrency.

## Screenshots

**Tiling.** The Island shell arranges windows in columns by itself.

![Wikipedia, a map and a budget tool tiled in columns, dark mode](docs/images/tiling.jpg)

**Overview.** F3 spreads out every window of the workspace and shows each workspace along the top.

![The overview: four windows spread out, two workspaces along the top](docs/images/overview.jpg)

**Appearance.** Light or dark, the shell, a theme or your own four colours, and the wallpaper.

![The Appearance pane in the Liquid shell](docs/images/appearance.jpg)

**Every shell**, each drawing the same three windows:

![All eleven shells side by side](docs/images/shells.jpg)

<table>
<tr>
<td width="50%"><strong>The launcher</strong><br><br><img src="docs/images/launcher.jpg" alt="The launcher with search over the desktop"></td>
<td width="50%"><strong>On a phone</strong><br><br><img src="docs/images/phone.jpg" alt="The phone layout: a home screen of apps and a dock" width="260"></td>
</tr>
</table>

## Install

The package is installed from this repository at a commit, with pnpm:

```sh
pnpm add "github:Lakeshore-Labs/desktop#<commit>&path:packages/react"
```

The package ships TypeScript source and needs React 19. Vite compiles it directly.

If you import `@lakeshore-labs/desktop-react/mcp`, also install the MCP client and
[MCPbox](https://github.com/Lakeshore-Labs/mcpbox) in the host. Use the MCPbox commit from
[the package's development dependencies](packages/react/package.json).

```sh
pnpm add "@modelcontextprotocol/client@^2.4.0" "git+https://github.com/Lakeshore-Labs/mcpbox.git#<commit>"
```

MCPbox reads resources, connects the sandbox and checks which tools a view can call. The desktop
owns the window, theme, display modes and saved result.

The components are styled with Tailwind and shadcn's tokens. Import the desktop's stylesheet as
[`packages/react/example/index.css`](packages/react/example/index.css) does. It tells Tailwind v4 where to find the components.

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";
@import "@lakeshore-labs/desktop-react/desktop.css";
```

## Quick start

```tsx
import { createRoot } from 'react-dom/client'
import { Desktop, frame, fromManifest, useHttpDesktop } from '@lakeshore-labs/desktop-react'

const listed = [fromManifest(manifest, 'https://app.example/manifest.json')]

function App() {
  const store = useHttpDesktop('/session', listed)
  return store ? <Desktop store={store} renderers={{ 'https:': frame }} /> : null
}

// The desktop fills its parent, which must have a height.
createRoot(document.getElementById('root')!).render(<App />)
```

`useHttpDesktop` returns `undefined` while it reads the document and throws to the nearest error boundary if the
read fails. New entries update the same store. When the URL changes or the component unmounts, the hook saves
pending changes and disconnects.

The Go package keeps each user's document on the server:

```go
mux.Handle("/session", desktop.Handler(desktop.Options{
    Subject: func(r *http.Request) (string, error) { return signedIn(r) }, // the host's sign-in
    Store:   desktop.Dir("sessions"),
}))
```

Where a page can outlive its sign-in, put the subject in the path. A tab left open by one user is then refused, not
given the next user's document or saved over it:

```go
mux.Handle("/session/{subject}", desktop.Handler(desktop.Options{
    Subject:      func(r *http.Request) (string, error) { return signedIn(r) },
    Store:        desktop.Dir("sessions"),
    SubjectParam: "subject", // the wildcard's name in the pattern above
}))
```

```ts
const store = useHttpDesktop(`/session/${encodeURIComponent(user)}`, listed)
```

`Subject` still says who is signed in; the path only has to agree with it. A path that names no subject or another one
is `403`, before the store is asked. With `SubjectParam` empty the path is not looked at.

The handler answers HTTP's conditional requests (RFC 9110): a `PUT` carries `If-Match` with the ETag it replaces, or
`If-None-Match: *` for the first; with neither it is `428`, and where the condition does not hold, `412`.

`httpStorage` works against any server that gives the document a strong ETag and honours `If-Match`: this
handler, a WebDAV server or an object store. Where the ETag is weak (`W/"..."`, as some proxies make it when they
compress) or missing, it refuses to save over the document. A host with nowhere to keep it can use
`localStorageStorage()`.

To manage the connection yourself, use `createDesktopStore` with the functions from `@lakeshore-labs/desktop-react/storage`.

```ts
const storage = await httpStorage(url)
const store = createDesktopStore({ document: storage.load(), entries: listed })
const stop = connect(store, storage)
```

A host that keeps the document itself reads each change with
`store.subscribe` and gives a new one with `store.getState().replace(doc)`. `connect` returns a function that saves
what is pending and stops; call it when the desktop goes away. When the user has changed, call it with
`{ discard: true }`: changes not yet sent are dropped, not saved as the new user. `httpStorage`'s third argument is told
each `401` or `403`:

```ts
const storage = await httpStorage(url, fetch, (status) => {
  stop?.({ discard: true }) // what `connect` returned, once it has
  signInAgain(status)
})
```

MCP Apps, the themes and the storages are separate imports, so a host that uses none carries none:
`@lakeshore-labs/desktop-react/mcp` (the `mcp` renderer and `fromMcpServer`), `@lakeshore-labs/desktop-react/themes`
and `@lakeshore-labs/desktop-react/storage` (`httpStorage`, `localStorageStorage` and `connect`).

## How it works

- **Entries and renderers.** You list apps as entries: a name, an icon, the address each opens at and its scope,
  usually read from a Web App Manifest with `fromManifest`. When an address is opened, its renderer is chosen by
  its entry, else by its scheme: `frame` for `https:`, the `mcp` renderer for `ui:`, or a component of your own.
  A renderer of your own can put its own controls (a Save button, say) in its window's title bar by rendering
  them inside `<WindowActions>`.
- **Shortcuts.** An entry may offer actions of its own, listed first in its icon's menu and dragged out of it to Home:
  `shortcuts: [{ id: 'new', name: 'New note', address: '/notes/new' }, { id: 'sync', name: 'Sync now', run: () => sync() }]`.
  Its `icon`, where it has one, is an image's address or a glyph, as `<SquarePen />`.
- **Launcher folders.** An entry with `folder: 'System'` is in a folder of that name in the launcher, beside the others that
  name it, and is still found by searching. It says nothing of Home or the dock, whose folders are the person's own.
- **Badges.** What waits in an app is shown on its icon wherever it stands, and a folder adds up its apps':
  `store.getState().setBadge('chat', 3)`, `true` for a dot, 0 to take it away, as the web's `navigator.setAppBadge`.
- **What may load.** The host decides. `frame` is a bare `<iframe>` at the window's address: it sets no `sandbox` or
  `allow` and does not check the address or its origin, so a page at the desktop's own origin can reach the desktop's
  page and its cookies. A host with a sandbox or an origin policy passes a renderer of its own in `renderers`, or sends
  a `frame-src` Content Security Policy with its page.
- **The document.** One JSON document holds the skin, the dock and the workspaces with their windows, cards,
  icons, folders and layout. A pure reducer with no React and no DOM changes it, and every gesture previews exactly what its
  release will save.
- **Storage.** The storage's document is the truth: a save that loses a race takes the other page's document, and
  other tabs are told to read again.

The full design, with the standards each part follows and the alternatives considered, is in
[docs/design.md](docs/design.md).

## Development

```sh
pnpm install
pnpm typecheck && pnpm test && go test ./...
pnpm --filter @lakeshore-labs/desktop-react e2e             # the browser tests (Playwright), on a page of their own in packages/react/e2e
pnpm --filter @lakeshore-labs/desktop-react example         # the example on Vite, kept in the browser
pnpm --filter @lakeshore-labs/desktop-react build-example && (cd cmd/example && go run . -page ../../packages/react/example/dist)   # served by Go, kept on the server, with the MCP Apps sandbox
pnpm --filter desktop-example-chat build && (cd cmd/example && go run . -page ../../examples/chat/dist -agent 'npx -y @agentclientprotocol/claude-agent-acp')   # the desktop hosting harness-ui's chat in its right sidebar
```

## License

[MIT](LICENSE)
