# desktop

A desktop for web apps, as a library: workspaces, floating and tiled windows, cards, icons, a dock,
a launcher, an overview, shells as data and a phone layout, in React, with a Go handler that keeps
each user's session.

A window holds an ordinary web page in a sandboxed frame, an [MCP Apps](https://github.com/modelcontextprotocol/ext-apps)
view, or one of the host's React components. The library defines no protocol between a page and
its host: apps are [Web App Manifests](https://www.w3.org/TR/appmanifest/), an agent's tools are
registered through [WebMCP](https://github.com/webmachinelearning/webmcp), and the session is one
HTTP resource read with `GET` and replaced with `PUT` and `If-Match`.

```tsx
import { createRoot } from 'react-dom/client'
import { createDesktopStore, Desktop, frame, fromManifest } from '@lakeshore-labs/desktop-react'
import { connect, httpStorage } from '@lakeshore-labs/desktop-react/storage'

const storage = await httpStorage('/session')
const listed = [fromManifest(manifest, 'https://app.example/manifest.json')]
// The document it holds, checked against the schema, and the host's entries: only what they list is shown and acted on.
const store = createDesktopStore({ document: storage.load(), entries: listed })
connect(store, storage) // saves each change; another device's document replaces the store's
// When the entries change: store.getState().setListed(next)

// The desktop fills its parent, which must have a height.
createRoot(document.getElementById('root')!).render(<Desktop store={store} renderers={{ 'https:': frame }} />)
```

```go
mux.Handle("/session", desktop.Handler(desktop.Options{
    Subject: func(r *http.Request) (string, error) { return signedIn(r) }, // the host's sign-in
    Store:   desktop.Dir("sessions"),
}))
```

The store takes a document, not a storage: a host that keeps the document itself reads each
change with `store.subscribe` and gives a new one with `store.getState().replace(doc)`.
`connect` takes the storage to hold what the store has when it is called, so call it straight after
making the store from `storage.load()`. It returns a function that saves what is pending and
stops; call it when the desktop goes away or the user changes.

MCP Apps, the themes and the storages are separate imports, so a host that uses none carries none:
`@lakeshore-labs/desktop-react/mcp` (the `mcp` renderer and `fromMcpServer`),
`@lakeshore-labs/desktop-react/themes` and `@lakeshore-labs/desktop-react/storage` (`httpStorage`,
`localStorageStorage` and `connect`).

The host's stylesheet runs Tailwind with shadcn's tokens over the package's source, as
`packages/react/example/index.css` does. [docs/design.md](docs/design.md) is the design.

```sh
pnpm install
pnpm typecheck && pnpm test && go test ./...
pnpm --filter desktop-example-chat build && (cd cmd/example && go run . -page ../../examples/chat/dist -agent 'npx -y @agentclientprotocol/claude-agent-acp')   # the desktop hosting harness-ui's chat in its right sidebar
pnpm --filter @lakeshore-labs/desktop-react e2e             # the browser tests (Playwright), on a page of their own in packages/react/e2e
pnpm --filter @lakeshore-labs/desktop-react example         # the example on Vite, kept in the browser
pnpm --filter @lakeshore-labs/desktop-react build-example && (cd cmd/example && go run . -page ../../packages/react/example/dist)   # served by Go, kept on the server, with the MCP Apps sandbox
```
