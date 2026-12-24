// The page the browser tests drive: a desktop over a store kept nowhere, with what each test asks for. A test sets
// `window.__desktop` before the page loads (its entries, its sidebars, its first document), and reads the store back
// from `window.store`. No address is loaded: every window is drawn by a pane that says its address.
import { createRoot } from 'react-dom/client'
import { Appearance, createDesktopStore, Desktop, DropdownMenuItem, HomeIcon, HomeMenu, IconMenu, type Document, type Entry, type FolderProps, type FolderTileProps, type HomeMenuProps, type IconMenuProps, type RendererProps } from '../src/index.ts'
import { Popover, PopoverContent, PopoverTrigger } from '../src/ui/popover.tsx'
import '../example/index.css'

type Asked = {
  listed?: (Omit<Entry, 'renderer' | 'icon' | 'shortcuts'> & {
    appearance?: boolean
    glyph?: boolean
    /** One of no address is run: its id is added to `window.ran`. */
    shortcuts?: { id: string; name: string; address?: string }[]
  })[]
  sidebars?: { left?: { address: string }; right?: { address: string } }
  doc?: Document
  /** A host's own folder, tile and menu; or no folders. */
  parts?: 'own' | 'none'
}
const asked = (window as unknown as { __desktop?: Asked }).__desktop ?? {}

function Pane({ open, dispatch }: RendererProps) {
  return (
    <div className="p-4" data-pane={open.item.address}>
      <p>{open.item.address}</p>
      {/* Its own close, as an app in a sidebar draws one: the desktop draws none there. */}
      <button type="button" onClick={() => dispatch({ type: 'close', id: open.id })}>
        Close this
      </button>
      <Popover>
        <PopoverTrigger>More</PopoverTrigger>
        <PopoverContent>
          <button type="button" onClick={(e) => (e.currentTarget.textContent = 'picked')}>
            Pick
          </button>
        </PopoverContent>
      </Popover>
    </div>
  )
}

const parts = {
  own: {
    folder: ({ icons }: FolderProps) => (
      <div data-own-folder className="bg-card p-4">
        {icons.map((i) => (
          <HomeIcon key={i.id} icon={i} />
        ))}
      </div>
    ),
    folderTile: ({ icons, size }: FolderTileProps) => (
      <span data-own-tile className={`${size} flex items-center justify-center bg-card`}>
        {icons.length}
      </span>
    ),
    iconMenu: (props: IconMenuProps) => (
      <IconMenu {...props}>
        <DropdownMenuItem>Share</DropdownMenuItem>
      </IconMenu>
    ),
    homeMenu: (props: HomeMenuProps) => (
      <HomeMenu {...props}>
        <DropdownMenuItem>Refresh</DropdownMenuItem>
      </HomeMenu>
    ),
  },
  none: { folder: null, homeMenu: null },
}

const ran: string[] = []
const listed: Entry[] = (asked.listed ?? []).map(({ appearance, glyph, shortcuts, ...entry }) => ({
  ...entry,
  ...(shortcuts && { shortcuts: shortcuts.map(({ address, ...s }) => (address ? { ...s, address } : { ...s, run: () => void ran.push(s.id) })) }),
  renderer: appearance ? Appearance : Pane,
  // An icon of the entry's own, drawn where the desktop shows the entry.
  ...(glyph && { icon: <svg data-glyph={entry.id} viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" /></svg> }),
}))
const store = createDesktopStore({ fallback: asked.doc ?? { skin: {}, dock: listed.map((l) => ({ kind: 'icon', id: `dock-${l.id}`, entry: l.id })), workspaces: [{ id: '1', windows: [], home: [] }] }, entries: listed })
Object.assign(window, { store, ran })
createRoot(document.getElementById('root')!).render(<Desktop store={store} renderers={{}} sidebars={asked.sidebars} {...(asked.parts && parts[asked.parts])} />)
