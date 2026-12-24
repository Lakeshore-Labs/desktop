// HALCYON: a desktop with its agent at the centre. Behind the desktop, an animated horizon (fx.tsx); over it, the HUD;
// in the middle, the agent's orb with the prompt under it and the conversation above (orb.tsx); windows fly out of the
// orb and the desktop leans toward the pointer (motion.tsx). There is no list of threads: one conversation, which a
// reload reopens, and a button that starts another.
//
// Neither library knows the other; the page joins them, as examples/chat does: the desktop registers its tools with
// WebMCP (document.modelContext) and harness-ui offers the page's tools to its agent, so the agent opens, arranges and
// themes the desktop around the eye.
import '@w3c/webmcp-polyfill/auto'
import { createRoot } from 'react-dom/client'
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { WebSpeechDictationAdapter } from '@assistant-ui/react'
import { AgentProvider } from '@harness-ui/ui'
import { Appearance, createDesktopStore, Desktop, frame, fromManifest, insetsFor, presets, shells, useDesktop, useNarrow, type Entry, type Skin, type Wallpaper } from '@lakeshore-labs/desktop-react'
import { connect, localStorageStorage } from '@lakeshore-labs/desktop-react/storage'
import { themes } from '@lakeshore-labs/desktop-react/themes'
import { Activity, Archive, MessageSquare, Navigation, NotebookPen, Palette, Radio as RadioIcon, ScrollText } from 'lucide-react'
import { AgentLog, Comms, Notes, NotesProvider, Radio, Telemetry } from './apps.tsx'
import { Backdrop, Boot, Hud } from './fx.tsx'
import { FlyOut, Tilt } from './motion.tsx'
import { Orb, useEyeState } from './orb.tsx'
import './index.css'

const listed: Entry[] = [
  { id: 'telemetry', name: 'Telemetry', address: 'halcyon:telemetry', renderer: Telemetry, icon: <Activity />, color: '#2f6bd8' },
  { id: 'log', name: 'Agent Log', address: 'halcyon:log', renderer: AgentLog, icon: <ScrollText />, color: '#6b4ad8' },
  { id: 'comms', name: 'Comms', address: 'halcyon:comms', renderer: Comms, icon: <MessageSquare />, color: '#1f9a5a' },
  { id: 'notes', name: 'Notes', address: 'halcyon:notes', renderer: Notes, icon: <NotebookPen />, color: '#f0a030' },
  { id: 'radio', name: 'Radio', address: 'halcyon:radio', renderer: Radio, icon: <RadioIcon />, color: '#d6365f' },
  { ...fromManifest({ name: 'Archive', start_url: '/wiki/HAL_9000', scope: '/' }, 'https://en.wikipedia.org/'), icon: <Archive />, color: '#7d8496' },
  { ...fromManifest({ name: 'Nav', start_url: '/export/embed.html', scope: '/' }, 'https://www.openstreetmap.org/'), icon: <Navigation />, color: '#2a9cb0' },
  { id: 'appearance', name: 'Appearance', address: 'halcyon:appearance', renderer: Appearance, icon: <Palette />, color: '#5a6fe0' },
]

// A shell link opens a fresh showcase. The ordinary page still reopens the user's desktop.
const storage = localStorageStorage('halcyon')
const asked = new URLSearchParams(location.search).get('shell')
const first = shells.find((s) => s.name === asked) ?? shells.find((s) => s.name === 'halcyon')!
// The lake: no wallpaper of the desktop's, so the page's own scene shows through.
const lake: Wallpaper = { name: 'lake', title: 'Lake', background: 'transparent' }
const wallpapers = [...presets, lake]
const base: Skin = first.name === 'halcyon' ? { mode: 'dark', wallpaper: lake.name } : { mode: 'dark' }
const store = createDesktopStore({ document: asked === null ? storage.load() : undefined, fallback: {
  skin: { ...base, ...first.suggests, shell: first.name } as Skin,
  dock: listed.map((l) => ({ kind: 'icon', id: `dock-${l.id}`, entry: l.id })),
  workspaces: [{ id: '1', open: [], icons: [] }],
}, entries: listed })
if (asked === null) connect(store, storage)
const lakeShown = () => {
  const skin = store.getState().doc.skin
  return skin.wallpaper === lake.name
}

// The one conversation: its thread is kept here, so a reload reopens it; "New conversation" forgets it.
const THREAD = 'halcyon.thread'
const saved = () => { try { return localStorage.getItem(THREAD) ?? undefined } catch { return undefined } }
const keep = (id: string) => { try { if (id) localStorage.setItem(THREAD, id); else localStorage.removeItem(THREAD) } catch { /* private mode */ } }

// Starter prompts, as glass chips under the prompt on a new conversation: each works the desktop through its tools.
const suggestions = [
  { title: 'Open Telemetry and Radio side by side', label: 'arrange', prompt: 'Open Telemetry and Radio side by side.' },
  { title: 'What is open right now?', label: 'look', prompt: 'What windows are open on the desktop right now?' },
  { title: 'Switch to a light theme', label: 'restyle', prompt: 'Change the desktop to a light theme.' },
  { title: 'Read my comms', label: 'read', prompt: 'Open Comms and tell me what came in.' },
]

// Voice: the browser's own dictation (Web Speech), where it has one; the mic is not offered elsewhere.
const dictation = WebSpeechDictationAdapter.isSupported() ? new WebSpeechDictationAdapter() : undefined

function Page() {
  const [threadId] = useState(saved)
  const [booted, setBooted] = useState(false)
  const lake = useSyncExternalStore(store.subscribe, lakeShown)
  return (
    // The routes are at /agent, the example binary's, which serves this page.
    <AgentProvider url="/agent" threadId={threadId} onThreadChange={keep} suggestions={suggestions} dictation={dictation}>
      <div className="orb-page">
        {lake && <Backdrop />}
        <NotesProvider>
          <Desktop store={store} renderers={{ 'https:': frame }} themes={themes} shells={shells} wallpapers={wallpapers} name="HALCYON" home="Home">
            {booted && <Overlay />}
          </Desktop>
        </NotesProvider>
        {booted && lake && <Tilt />}
        {booted ? null : <Boot onDone={() => setBooted(true)} />}
      </div>
    </AgentProvider>
  )
}

function Overlay() {
  const { shell, skin } = useDesktop()
  // Whether a window is shown on the page: one of an entry the host does not list is not.
  const open = useSyncExternalStore(store.subscribe, () => {
    const s = store.getState()
    return !!s.visible.workspaces[s.shown]?.open.some((o) => o.mode === 'window' && !o.minimised)
  })
  const docked = !useNarrow() && open
  const state = useEyeState()
  const room = useRef<HTMLDivElement>(null)
  // The edge dock may rise over windows, even while the chat is docked.
  const insets = insetsFor({ ...shell, style: { ...shell.style, ...skin } }, true)
  const extra = Math.max(0, insets.bottom - insetsFor(shell).bottom)
  // The console takes its actual height, including a caption, a conversation or a wrapped prompt.
  useLayoutEffect(() => {
    if (!docked) return
    const desktop = room.current!.closest<HTMLElement>('[data-desktop]')!
    const chat = room.current!.querySelector<HTMLElement>('.orb-layer')!
    const measure = () => desktop.style.setProperty('--workspace-bottom', `${chat.offsetHeight + extra}px`)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(chat)
    return () => { observer.disconnect(); desktop.style.removeProperty('--workspace-bottom') }
  }, [docked, extra])
  return (
    <div ref={room} className="orb-room" style={{ '--room-top': `${insets.top}px`, '--room-bottom': `${insets.bottom}px`, '--room-left': `${insets.left}px` } as CSSProperties}>
      <Hud state={state} />
      <Orb docked={docked} />
      <FlyOut store={store} />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Page />)
