// The desktop: given the store, the host's items, the renderers and the shells, it draws the row of
// workspaces and beside it the overview and the chrome in the desktop's shell, or the phone's on a narrow screen.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { Chrome } from './chrome.tsx'
import { registerTools, type CallTool } from './tools.ts'
import { Sidebar } from './sidebar.tsx'
import { variantOf, sides, widthOf, type Side } from './sidebars.ts'
import { watch } from './view.ts'
import type { Action, Card, Item, Open } from './core/index.ts'
import { Overview, useOverviewWays } from './overview.tsx'
import type { FolderProps, FolderTileProps } from './folder.tsx'
import type { HomeMenuProps } from './home-menu.tsx'
import type { IconMenuProps } from './icon-menu.tsx'
import { Home } from './home.tsx'
import { Phone } from './phone.tsx'
import { Row } from './row.tsx'
import { shellNamed, shells, withOwn, type Shell } from './shell.ts'
import { hostDark, type Theme } from './theme.ts'
import { drawn, presets, wallpaperNamed, type Wallpaper } from './wallpaper.ts'
import { IconsContext } from './tile.tsx'
import { DesktopContext, PortalContext, useNarrow, WorkspaceContext, type DesktopStore, keyAt } from './store.ts'

// The room an open sidebar takes from the workspaces: its width.
const roomOf = (entry?: Parameters<typeof widthOf>[0], dragged?: number) =>
  entry && !entry.closed ? (dragged ?? widthOf(entry)) : 0

/** A box in the viewport, as getBoundingClientRect gives it. */
export type Rect = Pick<DOMRectReadOnly, 'x' | 'y' | 'width' | 'height'>

export type RendererProps = {
  /** The window it draws; or the card, which has a `kind` and no window's state. */
  open: Open | Card
  front: boolean
  dispatch(a: Action): void
  onNewWindow?(item?: Item): void
  onCloseWindow?(): void
  onReturn?(): void
  onReturnControl?(shown: boolean, windowMenu?: boolean): void
  onWindowMenu?(box: Rect, focus: () => void): void
}
/** By the scheme of an item's address, as written before its `//` or its path: `https:`, `ui:`, a host's own. */
export type Renderers = Record<string, ComponentType<RendererProps>>

/** The desktop over `store`. The host gives its entries to the store (`setListed`), the one place they are read. */
export function Desktop(given: {
  store: DesktopStore
  renderers: Renderers
  /** What the host draws in the workspaces' box, between the sidebars and in the shell's skin.
   * --workspace-bottom keeps that much room above the bottom chrome for the host's controls. */
  children?: ReactNode
  /** The shells to choose from; the library's own when not given. */
  shells?: Shell[]
  /** What the host puts at the end of the bar, and on a narrow screen beside the pages' controls: an account's avatar and its menu, say. */
  status?: ReactNode
  /** What the Control Center holds: the library's `ControlPanel` when not given; null, no Control Center. */
  controlCenter?: ReactNode
  /** What an open folder holds: the library's `FolderPanel` when not given; null, no folders: none is made, and one saved
   * is drawn as its icons. */
  folder?: ComponentType<FolderProps> | null
  /** What a closed folder is drawn as: the library's `FolderTile` when not given. */
  folderTile?: ComponentType<FolderTileProps>
  /** What the menu of an icon or a folder holds: the library's `IconMenu` when not given. */
  iconMenu?: ComponentType<IconMenuProps>
  /** What the menu of Home itself holds, where nothing is, off a phone: the library's `HomeMenu` when not given; null, no menu there. */
  homeMenu?: ComponentType<HomeMenuProps> | null
  /** The desktop's name, shown where nothing is in front. */
  name?: string
  /** What the bar calls the front where nothing is in front and the name already stands beside the mark; "Desktop" when not given. */
  home?: string
  /** The host's mark, at the head of the bar. */
  brand?: ReactNode
  /** The themes a user may choose from; `themes` from the package's ./themes are forty-nine. */
  themes?: Theme[]
  /** The wallpapers a user may choose from, the first drawn where the skin names none listed; `presets` when not given,
   * and no wallpaper drawn when empty. */
  wallpapers?: Wallpaper[]
  /** False where users add no shells of their own; the host's are then the only ones. */
  ownShells?: boolean
  /** Runs an app's tool for the agent's `open_app` with arguments, by its entry's id or its tool's name, as
   * `fromMcpServer` gives one: the view's address and the result the window opened shows. */
  call?: CallTool
  /** The app shown in each sidebar, beside every workspace. The user may resize and close one; which app it holds is the host's alone. */
  sidebars?: Partial<Record<Side, Item>>
}) {
  const ownShells = useStore(given.store, (s) => s.doc.shells)
  const all = useMemo(
    () => withOwn(given.shells ?? shells, given.ownShells === false ? [] : ownShells),
    [given.shells, given.ownShells, ownShells],
  )
  // Kept while only the desktop's own state changes, as a sidebar's drag does, so the context's readers are not drawn again.
  const p = useMemo(() => ({ ...given, shells: all, wallpapers: given.wallpapers ?? presets }), [given, all])
  const shown = useStore(p.store, (s) => s.shown),
    key = useStore(p.store, (s) => keyAt(s, s.shown)), // past the last, the ready workspace's
    skin = useStore(p.store, (s) => s.doc.skin)
  const shell = shellNamed(p.shells, skin),
    wallpaper = drawn(wallpaperNamed(p.wallpapers, skin.wallpaper))
  const dark = useSyncExternalStore(hostDark.subscribe, hostDark.get) ? skin.mode !== 'light' : skin.mode === 'dark'
  // Over the whole desktop, for what a sidebar's app or the bar draws over itself.
  const [overlay, setOverlay] = useState<HTMLElement | null>(null)
  // The workspaces' box is watched as it is attached (a ref callback's cleanup, React 19), and what is drawn in it is
  // drawn once it is, so the first drawing reads the desktop's box.
  const [watched, setWatched] = useState(false)
  const box = useCallback((el: HTMLElement | null) => {
    const stop = watch(el!)
    setWatched(true)
    return () => {
      stop()
      setWatched(false)
    }
  }, [])
  // A sidebar's width while its edge is dragged; the document takes it when the drag ends.
  const [dragged, setDragged] = useState<Partial<Record<Side, number>>>({})
  const drag = useCallback((side: Side, width?: number) => setDragged((d) => ({ ...d, [side]: width })), [])
  const narrow = useNarrow()
  // The store is told, as it reads no page itself: no overview and no sidebar on a phone.
  useLayoutEffect(() => p.store.getState().setNarrow(narrow), [p.store, narrow])
  const sidebars = useStore(p.store, (s) => s.sidebars)
  useOverviewWays(p.store)
  // Read when a tool runs, so the tools are registered once and still see the props drawn: set once they are
  // committed, not while a render React may yet discard.
  const now = useRef(p)
  useLayoutEffect(() => {
    now.current = p
  })
  useEffect(() => {
    const registration = new AbortController()
    registerTools(
      p.store,
      {
        shells: () => now.current.shells,
        ownShells: p.ownShells !== false,
        themes: () => now.current.themes ?? [],
        wallpapers: () => now.current.wallpapers,
        folders: () => now.current.folder !== null,
        call: (entry, args) => now.current.call?.(entry, args),
      },
      registration.signal,
    )
    return () => registration.abort()
  }, [p.store, p.ownShells])
  const { left, right } = given.sidebars ?? {}
  // The host's sidebar apps are the store's to hold, as its entries are, not the document's.
  useLayoutEffect(() => p.store.getState().setSidebars({ left, right }), [p.store, left, right])
  return (
    <DesktopContext value={p}>
      <IconsContext value={shell.layout.icons ?? 'artwork'}>
      <div
        data-desktop
        data-shell={shell.name}
        data-phone={narrow ? '' : undefined}
        data-sidebars={variantOf(shell, skin)}
        // `paper` where the shell's windows are always light (desktop.css); `dark` as shadcn's themes read it.
        className={`${dark ? 'dark ' : ''}${shell.layout.windows === 'paper' ? 'paper' : ''}`}
        // A row: a sidebar, the workspaces' box, a sidebar. As a size container, cqw and cqh are its own.
        style={{
          position: 'relative',
          display: 'flex',
          width: '100%',
          height: '100%',
          containerType: 'size',
          contain: 'layout',
          overflow: 'clip',
          colorScheme: dark ? 'dark' : 'light',
          // The shell's tokens, the skin's over them.
          ...shell.style,
          // The desktop's own, after the skin's, which may not set it: the room each open sidebar takes, for a bar that spans the desktop over them (desktop.css).
          ...Object.fromEntries(
            sides.map((side) => {
              const room = narrow ? 0 : roomOf(sidebars?.[side], dragged[side])
              // An inset sidebar stands a gap in from the edge.
              const gap = room && variantOf(shell, skin) === 'inset' ? ' + var(--window-gap, 8px)' : ''
              return [`--sidebar-${side}`, `calc(${room}px${gap})`]
            }),
          ),
        }}
      >
        <div aria-hidden className={`fixed inset-0 -z-10 ${wallpaper.className} ${wallpaper.className && 'wallpaper-grain'}`} style={wallpaper.style} />
        {!narrow && (
          <PortalContext value={overlay}>
            <Sidebar side="left" dragged={dragged.left} drag={drag} />
          </PortalContext>
        )}
        {/* The workspaces' box. Layout containment places what is fixed inside it in it. */}
        <div
          ref={box}
          className={
            narrow ? 'flex select-none flex-col pt-[env(safe-area-inset-top)] [-webkit-touch-callout:none]' : undefined
          }
          style={{ position: 'relative', flex: 1, minWidth: 0, height: '100%', boxSizing: 'border-box', paddingBottom: 'var(--workspace-bottom, 0px)', contain: 'layout' }}
        >
        {watched && <Home>
          {given.children}
          <Row />
          {narrow ? (
            <Phone status={p.status} />
          ) : (
            <WorkspaceContext value={{ n: shown, key }}>
              <Overview n={shown} />
              {/* The bar spans the desktop over the sidebars, so what opens from it is drawn over them too (chrome.tsx). */}
              <PortalContext value={overlay}>
                <Chrome status={p.status} />
              </PortalContext>
            </WorkspaceContext>
          )}
        </Home>}
        </div>
        {!narrow && (
          <PortalContext value={overlay}>
            <Sidebar side="right" dragged={dragged.right} drag={drag} />
          </PortalContext>
        )}
        <div ref={setOverlay} data-overlay style={{ position: 'absolute', inset: 0, zIndex: 60, pointerEvents: 'none' }} />
      </div>
      </IconsContext>
    </DesktopContext>
  )
}
