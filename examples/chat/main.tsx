// The desktop as the host of a chat: harness-ui's thread is an app like any other, an entry whose renderer draws it,
// and the host keeps it in the right sidebar. Neither library knows the other. What joins them is the page: the
// desktop registers its tools with WebMCP (document.modelContext), and harness-ui offers the page's tools to its agent,
// so the agent opens, arranges and themes what is beside it.
import '@w3c/webmcp-polyfill/auto'
import { createRoot } from 'react-dom/client'
import { AgentProvider, AgentThread } from '@harness-ui/ui'
import {
  Appearance,
  createDesktopStore,
  Desktop,
  frame,
  fromManifest,
  type Entry,
} from '@lakeshore-labs/desktop-react'
import { connect, localStorageStorage } from '@lakeshore-labs/desktop-react/storage'
import { themes } from '@lakeshore-labs/desktop-react/themes'
import './index.css'

// The thread fills its parent; its routes are at /agent, the example binary's, which serves this page.
// harness-ui's page tools are on, as they are by default, and the desktop's tools reach the agent only with them:
// the agent can also read and click everything on this page outside the chat, though not inside another site's frame.
const Chat = () => (
  <div className="h-full">
    <AgentProvider url="/agent">
      <AgentThread />
    </AgentProvider>
  </div>
)

const chat: Entry = { id: 'chat', name: 'Chat', address: 'desktop:chat', renderer: Chat }
const listed: Entry[] = [
  fromManifest({ name: 'Wikipedia', start_url: '/wiki/Desktop_metaphor', scope: '/' }, 'https://en.wikipedia.org/'),
  fromManifest({ name: 'Map', start_url: '/export/embed.html', scope: '/' }, 'https://www.openstreetmap.org/'),
  { id: 'appearance', name: 'Appearance', address: 'desktop:appearance', renderer: Appearance },
  chat,
]
const storage = localStorageStorage()
const store = createDesktopStore({ document: storage.load(), fallback: {
  skin: { wallpaper: 'dawn' },
  dock: listed.filter((l) => l !== chat).map((l) => ({ kind: 'icon', id: `dock-${l.id}`, entry: l.id })),
  workspaces: [{ id: '1', windows: [], home: [] }],
}, entries: listed })
connect(store, storage)

createRoot(document.getElementById('root')!).render(
  <Desktop
    store={store}
    renderers={{ 'https:': frame }}
    themes={themes}
    name="desktop"
    // Which app is in a sidebar is the host's to say; the user resizes and closes it.
    sidebars={{ right: { address: chat.address } }}
  />,
)
