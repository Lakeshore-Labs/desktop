// A sidebar: one app shown beside every workspace, on the left or the right. It is a column of the
// desktop next to the workspaces' own box, so it keeps its width from them: no window is under it,
// and what is arranged or zoomed fills the room that is left. The host says which app is in one
// (<Desktop sidebars>); it is drawn by its own renderer alone, which draws any header and closes the sidebar as it
// closes a window; its state and title are kept as a window's are. The shell says how it is drawn
// (layout.sidebar), unless the user has chosen otherwise in the Control Center (variantOf). A phone has no room for one, and draws none.
import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { useStore } from 'zustand'
import { Content } from './content.tsx'
import type { Action, Open } from './core/index.ts'
import { listedItem } from './listed.ts'
import { variantOf, ownerOf, withSidebarState, sidebarName, widthOf, widthRange, type SidebarState, type Side } from './sidebars.ts'
import { useDesktop, WorkspaceContext, keyAt } from './store.ts'

// A key's step of a sidebar's width, in px.
const STEP = 16

/** `dragged` is its width while its edge is dragged, kept by the desktop so a bar that spans the sidebar follows it too. */
export function Sidebar({ side, dragged, drag }: { side: Side; dragged?: number; drag: (side: Side, width?: number) => void }) {
  const { store, shell, skin, listed } = useDesktop()
  const entry = useStore(store, (s) => s.sidebars[side]),
    shown = useStore(store, (s) => s.shown),
    key = useStore(store, (s) => keyAt(s, s.shown)) // past the last, the ready workspace's
  const from = useRef<{ x: number; width: number }>(undefined)
  // The app as a renderer takes one: a window's shape, its id the sidebar's own, of the entry that owns its item, as a
  // window opened keeps it, so another app in the sidebar is another app.
  const app = entry && listedItem(listed, entry.item)?.id,
    owner = entry && ownerOf(listed, entry.item),
    saved = owner ? entry.apps?.[owner] : undefined
  const open = useMemo<Open | undefined>(
    () =>
      entry && {
        id: `sidebar:${side}`,
        item: entry.item,
        ...(app !== undefined && { entry: app }),
        mode: 'window',
        minimised: false,
        // What this app saved, under its own key: another app in the side starts without it.
        ...(saved?.state && { state: saved.state }),
        ...(saved?.title && { title: saved.title }),
      },
    [entry, side, app, saved],
  )
  const closed = !entry || entry.closed
  // A drag the sidebar is closed or taken away in the middle of gets no pointerup: its width is dropped here.
  useEffect(() => () => drag(side), [closed, side, drag])
  if (closed || !open) return null
  const patch = (next: (now: SidebarState) => Partial<SidebarState>) =>
    store.getState().setDocument((d) => {
      const now = d.sidebars?.[side] ?? {}
      return withSidebarState(d, side, { ...now, ...next(now) })
    })
  // What a renderer asks of its window: its state and title are kept under its own key, however late they come, and
  // closing it closes the sidebar while the side still shows it.
  const dispatch = (a: Action) => {
    const s = store.getState()
    if (a.type === 'state')
      patch((now) => ({
        apps: {
          ...now.apps,
          [owner!]: { ...now.apps?.[owner!], ...(a.state !== undefined && { state: a.state }), ...(a.title !== undefined && { title: a.title }) },
        },
      }))
    else if (a.type === 'close' && s.sidebars[side] && ownerOf(s.listed, s.sidebars[side].item) === owner) s.setSidebarOpen(side, false)
  }
  const width = dragged ?? widthOf(entry),
    range = widthRange(),
    form = variantOf(shell, skin),
    bar = shell.layout.bar
  // Under a bar that spans the screen, the sidebar keeps clear of it; a `full` one stands beside it.
  const span = 'calc(var(--bar-h) + 2 * var(--bar-inset))',
    gap = form === 'inset' ? 'var(--window-gap, 8px)' : '0px'
  const style: CSSProperties = {
    width,
    marginTop: form !== 'full' && bar === 'top' ? `calc(${span} + ${gap})` : gap,
    marginBottom: form !== 'full' && bar === 'bottom' ? `calc(${span} + ${gap})` : gap,
    [side === 'left' ? 'marginLeft' : 'marginRight']: gap,
  }
  const name = sidebarName(listed, entry)
  return (
    <>
    <aside
      aria-label={`${name}, in the ${side} sidebar`}
      data-sidebar={side}
      style={style}
      className={`relative flex shrink-0 flex-col text-foreground ${
        form === 'inset'
          ? 'glass rounded-(--window-r) border border-(--surface-border) shadow-(--window-shadow)'
          : // shadcn's own sidebar tokens, which a theme sets.
            `border-sidebar-border bg-sidebar text-sidebar-foreground ${side === 'left' ? 'border-r' : 'border-l'}`
      }`}
    >
      {/* The corners clip what is inside, not the edge that is dragged, half of which stands outside. */}
      <div className="min-h-0 flex-1 overflow-hidden rounded-[inherit]">
        <WorkspaceContext value={{ n: shown, key }}>
          {/* Keyed by its owner: another app in the side, though the same renderer draws it, is mounted afresh. */}
          <Content key={owner} open={open} front dispatch={dispatch} />
        </WorkspaceContext>
      </div>
    </aside>
      {/* Its inner edge, dragged to change its width: half over the sidebar and half over the workspaces, so it is the
          desktop's own, above both, and not the sidebar's, which the workspaces' box is drawn over. */}
      {/* A window splitter (WAI-ARIA APG): focusable, its value the width; the arrow keys size it a step, toward the
          workspaces wider, and Home and End take it to its least and most. */}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={`Width of the ${side} sidebar`}
        aria-valuenow={width}
        aria-valuemin={range.min}
        aria-valuemax={range.max}
        className="absolute z-1 w-2 cursor-ew-resize touch-none outline-none focus-visible:bg-ring/50"
        style={{ top: style.marginTop, bottom: style.marginBottom, [side]: `calc(var(--sidebar-${side}) - 4px)` }}
        onKeyDown={(e) => {
          const wider = side === 'left' ? 'ArrowRight' : 'ArrowLeft',
            narrower = side === 'left' ? 'ArrowLeft' : 'ArrowRight'
          const to =
            e.key === wider ? width + STEP : e.key === narrower ? width - STEP : e.key === 'Home' ? range.min : e.key === 'End' ? range.max : undefined
          if (to === undefined) return
          e.preventDefault()
          patch(() => ({ width: widthOf({ ...entry, width: to }) }))
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          from.current = { x: e.clientX, width }
        }}
        onPointerMove={(e) => {
          if (!from.current) return
          const by = (e.clientX - from.current.x) * (side === 'left' ? 1 : -1)
          drag(side, widthOf({ ...entry, width: from.current.width + by }))
        }}
        onPointerUp={() => {
          if (dragged !== undefined) patch(() => ({ width: dragged }))
          from.current = undefined
          drag(side)
        }}
        onPointerCancel={() => {
          from.current = undefined
          drag(side)
        }}
      />
    </>
  )
}
