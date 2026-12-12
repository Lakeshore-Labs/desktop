// One window: the item's renderer inside the shell's frame, three lights or three buttons, placed
// by fit in the area the chrome leaves, or side by side with the others when the shell arranges its
// windows, and stacked by its depth in the workspace. Its element is placed by animate.ts, at once or on
// a spring, never by React's style, so a spring draws nothing here. During a gesture the store's preview of what the
// release would do is published (`previewing`), and every window of the page draws its own box from it, the one held
// following the pointer, over a shield that keeps every page from taking the pointer; the document changes only on
// release. Escape, or the browser taking the pointer, lets go of it, everything back where it was.
// Where a drag will land is drawn as it goes, the same in every shell: the whole area at the screen's
// top; a free window's half at a side; in an arrangement, the place the window takes among the others,
// which make room as it goes, outlined, the window held at its own size, as Windows, macOS and GNOME draw a snap. A
// floating window takes a place at a side, or anywhere with Shift held. The line between two arranged windows is
// dragged to divide the room between them. The screen's side is for tiling alone, as on Windows and GNOME: a window
// goes to another workspace from the overview or its menu, never by being held at the side.
// In the overview it goes to its place there, a minimised one too, and takes nothing until it ends.
import { rectOf, view } from './view.ts'
import {
  memo,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type CSSProperties,
  type ButtonHTMLAttributes,
} from 'react'
import { useStore } from 'zustand'
import { useStoreWithEqualityFn } from 'zustand/traditional'
import { PresenceContext, usePresence } from 'motion/react'
import { ExternalLink, RotateCw } from 'lucide-react'
import { Button } from './ui/button.tsx'
import {
  dropTarget,
  snapAction,
  placeOf,
  resolveColumns,
  windowBox,
  arranged,
  edgeAt,
  SIDE,
  fit,
  front,
  joinAt,
  WINDOW_MIN,
  type Action,
  type Area,
  type Arranged,
  type Box,
  type Geometry,
  type Item,
  type Line,
  type Open,
  type Workspace,
} from './core/index.ts'
import { geometryOf, shellNamed } from './shell.ts'
import { Outline, WindowLayouts } from './window-layouts.tsx'
import { hue } from './tile.tsx'
import { entryOf as listedEntry, nameOf } from './listed.ts'
import { Content } from './content.tsx'
import { WindowActionsContext } from './window-actions.tsx'
import { WindowMenu } from './windows.tsx'
import { tilesOf } from './overview.tsx'
import { enter, exit, exitOverview, enterOverview, fade, jumpTo, reset, restoreFrom, springTo } from './animate.ts'
import { DesktopContext, useViewport, WorkspaceContext, pageOf } from './store.ts'

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const INSET = 12 // px inside a place before a drag counts as over it
// The stacking order, declared once: every window under the one a gesture holds, that one under the shield that keeps
// the pages from the pointer, the shield under the chrome (desktop.css's 40).
const Z = { held: 38, shield: 39 } as const
// Two values the same as JSON writes them: for selectors that work out a new object of the same content.
const sameJson = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
// The arrows' directions: for Ctrl+Alt (Rectangle's and Spectacle's chord on macOS; Alt alone is the browser's back and
// forward), and between the overview's places.
export const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
// No native drag during a gesture, of a selection the press landed in say: it would cancel the pointer.
const noDrag = (e: DragEvent) => e.preventDefault()

// A window's size changed by `by`: it stops at the `room` the area leaves, as fit draws a window wholly inside it, and at
// the smallest window, but never goes against the change. A window larger than the room, on a host shorter than the
// smallest window, keeps its size when grown, so the least size never saves one the area forced smaller.
const resized = (size: number, by: number, room: number, least: number) =>
  by === 0 ? size : (by > 0 ? Math.max : Math.min)(size, Math.max(least, Math.min(size + by, room)))
// A box's right and bottom edges moved by dx, dy.
export const stretched = (b: Box, dx: number, dy: number, a: Area) => ({
  w: resized(b.w, dx, a.left + a.width - b.x, WINDOW_MIN.w),
  h: resized(b.h, dy, a.top + a.height - b.y, WINDOW_MIN.h),
})
// A gesture's pointer, followed on the window by its id, so the gesture ends even when the element that
// took the pointer goes mid-drag: a release or a loss after that lets go, and so do Escape and
// the page losing focus. While any gesture lasts, the keys that move windows do nothing.
let gestures = 0
/** Whether a window's gesture lasts. */
export const inGesture = () => gestures > 0
export function follow(
  target: HTMLElement,
  id: number,
  signal: AbortSignal,
  on: { move(e: PointerEvent): void; up(): void; cancel(): void },
) {
  const mine = (f: (e: PointerEvent) => void) => (e: PointerEvent) => {
    if (e.pointerId === id) f(e)
  }
  addEventListener(
    'pointermove',
    mine((e) => (target.isConnected ? on.move(e) : on.cancel())),
    { capture: true, signal },
  )
  addEventListener(
    'pointerup',
    mine(() => (target.isConnected ? on.up() : on.cancel())),
    { capture: true, signal },
  )
  addEventListener('pointercancel', mine(on.cancel), { capture: true, signal })
  // Fired at the document when the element taking the pointer has gone, at the element otherwise.
  addEventListener(
    'lostpointercapture',
    mine((e) => {
      if (e.target === target || !target.isConnected) on.cancel()
    }),
    { capture: true, signal },
  )
  addEventListener(
    'keydown',
    (k) => {
      if (k.key !== 'Escape') return
      k.preventDefault()
      k.stopPropagation()
      on.cancel()
    },
    { capture: true, signal },
  )
  addEventListener('dragstart', noDrag, { capture: true, signal })
  addEventListener('blur', () => on.cancel(), { signal })
  addEventListener('resize', () => on.cancel(), { signal })
  gestures++
  signal.addEventListener('abort', () => gestures--)
}

const edges: Record<Edge, string> = {
  // Just outside the edge as well as inside, as a window is grabbed a few pixels off it.
  n: 'inset-x-3 -top-1 h-2 cursor-ns-resize',
  s: 'inset-x-3 -bottom-1 h-2 cursor-ns-resize',
  e: 'inset-y-3 -right-1 w-2 cursor-ew-resize',
  w: 'inset-y-3 -left-1 w-2 cursor-ew-resize',
  ne: '-right-1.5 -top-1.5 size-4 cursor-nesw-resize',
  nw: '-left-1.5 -top-1.5 size-4 cursor-nwse-resize',
  se: '-bottom-1.5 -right-1.5 size-5 cursor-nwse-resize',
  sw: '-bottom-1.5 -left-1.5 size-5 cursor-nesw-resize',
}

// The entry of this window's app in the dock or the bar, by the app's id (a page's own title names no entry), to leave
// into and come back out of; while the dock is down below the screen, its handle. From the desktop's corner, as every
// box is.
const entryOf = (id: string | undefined) => {
  const shown = id === undefined ? undefined : [...document.querySelectorAll(`[data-entry="${CSS.escape(id)}"]`)].find((e) => e.getClientRects().length)
  const r = rectOf(shown)
  return r && r.top < view.h ? r : r && rectOf(document.querySelector('[data-dock-edge] > span'))
}

export const Window = memo(function Window({ open: given }: { open: Open }) {
  const { store, shells } = useContext(DesktopContext)!,
    listed = useStore(store, (s) => s.listed)
  const { n, key: pageKey } = useContext(WorkspaceContext)!
  const ws = useStore(store, (s) => s.visible.workspaces[n])
  const open = ws?.open.find((o) => o.id === given.id) ?? given
  const isFront = !!ws && front(ws)?.id === given.id
  const shown = useStore(store, (s) => s.shown === n),
    editing = useStore(store, (s) => s.editing)
  const skin = useStore(store, (s) => s.doc.skin) // the desktop's, one for every workspace
  const shell = shellNamed(shells, skin)
  const automatic = shell.layout.arrange === 'columns'
  // Its place from the back among the page's windows alone, an arrangement's floating ones over the
  // rest, counted densely so no two tie under the front window's.
  const all = ws?.open.filter((o) => o.mode === 'window') ?? [],
    lifted = (o: Open) => (ws?.arrangement ? !placeOf(ws.arrangement, { window: o.id }) : automatic && (!!o.floating || !!o.pip))
  const depth = [...all.filter((o) => !lifted(o)), ...all.filter(lifted)].findIndex((o) => o.id === given.id) + 1
  useViewport()
  const dispatch = (a: Action) => store.getState().dispatch(pageKey, a)
  // Its own workspace as it is now, found by its key: a gesture or an animation that ends later reads this one, wherever
  // it has moved since.
  const ownWorkspace = () => {
    const s = store.getState()
    return s.visible.workspaces[pageOf(s, pageKey)]
  }
  const el = useRef<HTMLElement>(null)
  const [gesture, setGesture] = useState<string>()
  const geometry = geometryOf(shell),
    { area, gap } = geometry
  // The columns its page draws, chosen or automatic.
  const cs = ws && resolveColumns(ws, area, gap, automatic)
  const chosen = !!ws?.arrangement,
    mine = cs && placeOf(cs, { window: open.id })
  // Where it is drawn: as the gesture under way on its page would leave it, unless it is the one held, which follows the
  // pointer; else as its workspace is.
  const previewing = useStore(store, (s) => (s.previewing?.key === pageKey ? s.previewing : undefined))
  const drawnWs = previewing && previewing.held !== given.id ? previewing.workspace : ws,
    box = windowBox(drawnWs, drawnWs?.open.find((o) => o.id === open.id) ?? open, area, gap, automatic)
  // Where the one held would land: its box in the preview, outlined under it.
  const landing = previewing?.held === given.id && previewing.workspace.open.find((o) => o.id === open.id)
  const outlined = landing ? windowBox(previewing.workspace, landing, area, gap, automatic) : undefined
  const drawn = useRef(box)
  useLayoutEffect(() => {
    drawn.current = box
  })
  // In the automatic arrangement, not floating.
  const inOrder = !chosen && automatic && !!mine
  // Its place in the columns, zoomed or not; the lines by it drawn only when it is not zoomed.
  const where = mine && cs ? { col: mine.col, row: mine.row, cols: cs.length, rows: cs[mine.col].rows.length } : undefined,
    slot = open.zoomed ? undefined : where
  // Whether the place before it, across or above, is empty as drawn: its line there is this window's to draw.
  const visible = (id?: string) => !!ws?.open.some((o) => o.id === id && !o.minimised)
  const vacantBefore =
    cs && slot && chosen
      ? (slot.col > 0 && !cs[slot.col - 1].rows.some((r) => visible(r.window)) ? 1 : 0) |
        (slot.row > 0 && !visible(cs[slot.col].rows[slot.row - 1].window) ? 2 : 0)
      : 0
  const entry = listedEntry(listed, open),
    appName = nameOf(listed, open)
  const name = open.title || appName // what the page reports names the app already
  const { page, loads } = usePage(open.item)

  // Its place in the overview while that is on over its page, kept while the same, so it draws again only when it changes.
  const tile = useStoreWithEqualityFn(
    store,
    (s) => {
      const ws = s.overview && s.shown === n ? s.visible.workspaces[n] : undefined
      return ws && tilesOf(ws, shellNamed(shells, s.doc.skin), s.visible.workspaces.length).get(given.id)?.tile
    },
    sameJson,
  )
  const tileKey = tile ? `${tile.x} ${tile.y} ${tile.w} ${tile.h}` : ''
  const spreadAt = useRef('')
  // Kept drawn while it goes into its dock entry, minimised: from its box, or from its place in the overview as that ends.
  const [going, setGoing] = useState(false)
  const goInto = (animation: Promise<void>) => {
    setGoing(true)
    animation.then(() => {
      setGoing(false)
      requestAnimationFrame(() => {
        if (el.current && !spreadAt.current) reset(el.current, drawn.current)
      })
    })
  }

  // Placed at once when first drawn, on a page not shown, or while a divider is dragged, else on a spring from wherever it
  // is, but not while its own pointer holds it or the overview does; let go, to the box the release gave it, or back to
  // the one it had. A window opened after its page was drawn (not among
  // AnimatePresence's first children) comes in, and one closed goes; one restored grows out of its dock entry, unless
  // picked in the overview.
  const entering = useContext(PresenceContext)?.initial !== false,
    [present, gone] = usePresence()
  const placed = useRef(false),
    wasMinimised = useRef(open.minimised),
    held = !!gesture && !/^(col|row)-resize$/.test(gesture)
  useLayoutEffect(() => {
    const e = el.current!
    if (placed.current && (held || tileKey)) return
    if (placed.current && shown && !previewing?.instant) springTo(e, box)
    else jumpTo(e, box)
    if (!placed.current && entering && shown) enter(e, box)
    placed.current = true
  }, [box.x, box.y, box.w, box.h, held]) // eslint-disable-line react-hooks/exhaustive-deps
  // Gone, it is drawn going; given back before it is gone (AnimatePresence keeps the element), whole again at once.
  useLayoutEffect(() => {
    if (!present) exit(el.current!, box).then(gone)
    else if (placed.current) reset(el.current!, box)
  }, [present]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (wasMinimised.current && !open.minimised && !spreadAt.current) {
      if (editing) fade(el.current!, box, true)
      else restoreFrom(el.current!, box, entryOf(entry?.id))
    }
    wasMinimised.current = open.minimised
  }, [open.minimised]) // eslint-disable-line react-hooks/exhaustive-deps
  // Into its place in the overview, a minimised one out of its dock entry; as the overview ends, back to
  // its box, or into its entry while still minimised and then hidden.
  useLayoutEffect(() => {
    const e = el.current!
    if (tile) {
      enterOverview(e, box, tile, !spreadAt.current && open.minimised ? entryOf(entry?.id) : undefined)
      spreadAt.current = tileKey
      return
    }
    if (!spreadAt.current) return
    spreadAt.current = ''
    if (!open.minimised) {
      exitOverview(e, box)
      return
    }
    goInto(exitOverview(e, box, entryOf(entry?.id)))
  }, [tileKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // While the grid is edited, faded away (and inert, so taking no pointer), so every card and icon can be reached.
  useLayoutEffect(() => fade(el.current!, box, editing), [editing]) // eslint-disable-line react-hooks/exhaustive-deps

  // A click inside a cross-origin page reaches this document only as the window's blur.
  const blur = useEffectEvent(() => {
    if (document.activeElement && el.current?.contains(document.activeElement)) dispatch({ type: 'focus', id: open.id })
  })
  useEffect(() => {
    addEventListener('blur', blur)
    return () => removeEventListener('blur', blur)
  }, [])

  // The automatic arrangement's order as drawn now, each window with its weight.
  const orderNow = (): Arranged[] => {
    const w = ownWorkspace()
    return w && !w.arrangement && automatic ? arranged(w).map((o) => ({ id: o.id, weight: o.weight })) : []
  }

  // The front window's keys, as Rectangle and Spectacle give them on macOS: Ctrl+Alt+Left or Right snaps it to that half
  // (the edge command's halves; an arranged one goes to the place beside it that way), Ctrl+Alt+Up maximises it,
  // Ctrl+Alt+Down restores it, out of its zoom or its half, or minimises one in neither. Ctrl+Alt+Shift with an arrow moves an arranged window's line that way.
  // Alt+` brings the window at the back to the front, as GNOME's Alt+` steps through windows. Nothing moves while the
  // grid is edited, in the overview, or while a field has the keys.
  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.defaultPrevented || gestures || editing || store.getState().overview) return
    const t = e.target as HTMLElement | null
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
    if (e.altKey && !e.ctrlKey && e.code === 'Backquote') {
      const back = ownWorkspace()?.open.find((o) => o.mode === 'window' && !o.minimised && o.id !== open.id)
      if (!back) return
      e.preventDefault()
      return dispatch({ type: 'focus', id: back.id })
    }
    const by = KEYS[e.key]
    if (!by || !e.altKey || !e.ctrlKey) return
    e.preventDefault()
    if (e.shiftKey) {
      if (!cs || !where) return
      // Its own right or lower line where it has one, else its left or upper one: moved the arrow's way.
      const horizontal = !!by[0],
        amount = 32 * Math.sign(by[0] || by[1]),
        last = horizontal ? where.col === where.cols - 1 : where.row === where.rows - 1
      const edge: Line = horizontal ? (last ? 'w' : 'e') : last ? 'n' : 's'
      return dispatch({ type: 'resize', id: open.id, edge, by: amount, geometry: geometryNow() })
    }
    if (by[1] < 0) return dispatch({ type: 'zoom', id: open.id, zoomed: true })
    if (by[1] > 0) {
      if (open.zoomed) return dispatch({ type: 'zoom', id: open.id, zoomed: false })
      // Out of the half it was snapped to, at its own box, as Win+Down restores a snapped window.
      if (chosen && where) return dispatch({ type: 'float', id: open.id, floating: true })
      return dispatch({ type: 'minimise', id: open.id })
    }
    const w = ownWorkspace(),
      snap = w && snapAction(w, open.id, by[0], geometryNow())
    if (snap) dispatch(snap)
  }
  // A sideways wheel inside a window scrolls the window's page or nothing; it never reaches the row.
  useEffect(() => {
    const s = el.current!
    const scrollsSideways = (t: Element | null) => {
      for (let e = t; e && e !== s; e = e.parentElement)
        if (e.scrollWidth > e.clientWidth && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true
      return false
    }
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !scrollsSideways(e.target as Element)) e.preventDefault()
    }
    s.addEventListener('wheel', wheel, { passive: false })
    return () => s.removeEventListener('wheel', wheel)
  }, [])
  const onKey = useEffectEvent(key)
  useEffect(() => {
    if (!isFront || !shown) return
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [isFront, shown])

  // The area, gap and arranging of its page as they are now: a gesture works out what it does on the screen as it is,
  // not as it was when the gesture began.
  const geometryNow = (): Geometry => geometryOf(shellNamed(shells, store.getState().doc.skin))
  // What the gesture under way would leave the page as, drawn by every window of it while it lasts; worked out by the
  // store only when the command changes. None once the gesture ends.
  let shownCommand = ''
  const showPreview = (command: Action | null | undefined, held?: string, instant?: boolean) => {
    const k = JSON.stringify(command ?? null)
    if (k === shownCommand) return store.getState().previewing?.key === pageKey ? store.getState().previewing?.workspace : undefined
    shownCommand = k
    const workspace = command ? store.getState().preview(pageKey, command) : undefined
    store.getState().setPreviewing(workspace && { key: pageKey, workspace, ...(held && { held }), ...(instant && { instant }) })
    return workspace
  }
  const endPreview = () => {
    shownCommand = ''
    if (store.getState().previewing?.key === pageKey) store.getState().setPreviewing(undefined)
  }
  const drag = (e: ReactPointerEvent<HTMLElement>, edge?: Edge) => {
    if (e.button === 0) grab(e.currentTarget, e.pointerId, { x: (e.clientX - view.x), y: (e.clientY - view.y) }, edge)
  }
  const grab = (target: HTMLElement, id: number, from: { x: number; y: number }, edge?: Edge) => {
    target.setPointerCapture(id)
    const begun = box
    let start = begun,
      now: Box | undefined,
      pointer = from
    // What the release does: the command aimed at (into a place, beside one, into the automatic order, an arrangement
    // begun at an edge, the zoom at the top), drawn while held as the store previews it; else the window put down where
    // it is or sized as it is; none where nothing would change. Let go, the command is dispatched, worked out on the
    // workspace as it is then.
    let command: Action | null | undefined,
      // The automatic order's place the pointer holds, kept while it still holds it.
      place = inOrder ? orderNow().findIndex((a) => a.id === open.id) : -1
    // The command at x, y: a layout command, `null` for none (a top already zoomed), else
    // undefined, the window put down where it is.
    const intentAt = (x: number, y: number, shift: boolean, w: Workspace): Action | null | undefined => {
      const g = geometryNow(),
        near = edgeAt(x, y, g.area),
        side = near === 'top' ? undefined : near
      const corner =
        (x < g.area.left + SIDE || x > g.area.left + g.area.width - SIDE) &&
        (y < g.area.top + SIDE || y > g.area.top + g.area.height - SIDE)
      // Over a chosen arrangement's place, or at an edge where none is chosen (in the automatic one, at a corner). A window
      // not in the arrangement takes a place only at a side or with Shift held, as in the automatic one; elsewhere it is
      // put down where it is let go.
      const placed = !!w.arrangement && !!placeOf(w.arrangement, { window: open.id })
      // At the top, away from its corners, the zoom, whatever lies under the pointer, as the top edge maximises on
      // Windows and GNOME; it is checked first.
      const zoom = (): Action | null =>
        w.open.find((o) => o.id === open.id)?.zoomed ? null : { type: 'zoom', id: open.id, zoomed: true }
      if (near === 'top' && !corner) return zoom()
      if ((w.arrangement && (placed || side || shift)) || (!w.arrangement && (!g.automatic || corner))) {
        const t = dropTarget(w, open.id, g.area, g.gap, x, y)
        if (t)
          return 'at' in t
            ? { type: 'place', id: open.id, at: t.at, ...(t.side && { side: t.side }), geometry: g }
            : { type: 'edge', id: open.id, side: t.edge, ...(t.end && { end: t.end }), geometry: g }
      }
      // At the top (a corner where nothing above took it), zoomed: as it is now, which another tab may have changed.
      if (near === 'top') return zoom()
      if (!g.automatic || w.arrangement) return
      // At a side, the outer column at the pointer's height; a place taken is kept while it holds the pointer.
      const order = orderNow(),
        self = order.find((a) => a.id === open.id) ?? { id: open.id, weight: open.weight },
        rest = order.filter((a) => a.id !== open.id)
      const k = joinAt(
        rest,
        self,
        g.area,
        g.gap,
        side === 'left' ? g.area.left + g.gap + INSET + 1 : side === 'right' ? g.area.left + g.area.width - g.gap - INSET - 1 : x,
        y,
        INSET,
        place,
      )
      if (!inOrder && !side && !shift) place = -1
      else if (k >= 0) place = k
      if (place >= 0) return { type: 'join', id: open.id, ...(rest[place] && { before: rest[place].id }), geometry: g }
      return inOrder ? null : undefined
    }
    // Put down where it is: a free window at the place the drag gave it, fitted, its own size kept (where it has one).
    const putDown = (): Action | null => {
      if (inOrder || !now) return null
      const b = fit({ box: now }, geometryNow().area)
      return { type: 'size', id: open.id, box: open.box ? { ...open.box, x: b.x, y: b.y } : b }
    }
    const aim = (x: number, y: number, shift: boolean) => {
      const w = ownWorkspace()
      if (!w) return
      const intent = intentAt(x, y, shift, w)
      // Drawn as the store would leave the page, the place it lands outlined; a layout command the store would not do
      // (one that changes nothing, say) is no aim: the window is put down where it is let go.
      const next = intent ? showPreview(intent, open.id) : showPreview(undefined)
      command = intent === undefined || (intent && !next) ? putDown() : intent
    }
    setGesture(edge ? `${edge}-resize` : 'grabbing')
    const move = (m: PointerEvent) => {
      const dx = m.clientX - view.x - from.x,
        dy = m.clientY - view.y - from.y
      if (!now && Math.abs(dx) + Math.abs(dy) < 3) return
      const g = geometryNow()
      if (!edge && !now && (mine || open.zoomed || open.pip)) {
        // Out of its zoom or snap at its own size under the pointer, an automatically arranged window at its place's;
        // the document is changed on release, so Escape finds it as it was.
        const own = inOrder ? windowBox(ownWorkspace(), { ...open, zoomed: false }, g.area, g.gap, g.automatic) : open.box
        if (own)
          start = { x: Math.round(from.x - (own.w * (from.x - begun.x)) / begun.w), y: begun.y, w: own.w, h: own.h }
      }
      let { x, y, w, h } = start
      if (!edge) {
        x += dx
        y += dy
      }
      // An edge stops at the area's, as fit draws a window wholly inside it, so the other edge stays where it is.
      const a = g.area,
        far = stretched(start, dx, dy, a)
      if (edge?.includes('e')) w = far.w
      if (edge?.includes('s')) h = far.h
      if (edge?.includes('w')) {
        w = resized(start.w, -dx, start.x + start.w - a.left, WINDOW_MIN.w)
        x = start.x + start.w - w
      }
      if (edge?.includes('n')) {
        h = resized(start.h, -dy, start.y + start.h - a.top, WINDOW_MIN.h)
        y = start.y + start.h - h
      }
      jumpTo(el.current!, (now = { x, y, w, h }))
      pointer = { x: m.clientX - view.x, y: m.clientY - view.y }
      if (edge) {
        command = inOrder ? { type: 'float', id: open.id, floating: true, box: now } : { type: 'size', id: open.id, box: now }
        // The others as the release leaves them: an arranged window sized out of its place leaves it to them.
        if (inOrder) showPreview(command, open.id, true)
      } else aim(pointer.x, pointer.y, m.shiftKey)
    }
    // Released, the command dispatched; or let go of, back where the document has it, the others too.
    const end = (release = true) => {
      listening.abort()
      setGesture(undefined)
      if (release && command && now) dispatch(command)
      endPreview()
    }
    const cancel = () => end(false)
    // Shift, pressed or let go, changes what a floating window would do there.
    const keys = (k: KeyboardEvent) => {
      if (k.key === 'Shift' && now && !edge && el.current) aim(pointer.x, pointer.y, k.type === 'keydown')
    }
    const listening = new AbortController()
    follow(target, id, listening.signal, { move, up: end, cancel })
    for (const type of ['keydown', 'keyup'] as const)
      addEventListener(type, keys, { capture: true, signal: listening.signal })
  }

  // The line on this window's edge, dragged: every window of the page follows at once, drawn as the store previews the
  // resize; let go, the resize is dispatched, worked out on the workspace as it is then. Escape, or the browser taking the
  // pointer, puts them back. A double-click puts the line back in the middle of the two.
  const split = (e: ReactPointerEvent<HTMLElement>, edge: Line) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const across = edge === 'e' || edge === 'w'
    // Where the line is now, as the page draws its window: the move is measured from it, wherever the screen or another
    // tab has moved it since the press; the pointer keeps the offset it was pressed at.
    const line = () => {
      const g = geometryNow(),
        w = ownWorkspace(),
        o = w?.open.find((x) => x.id === open.id)
      if (!w || !o) return NaN
      const b = windowBox(w, o, g.area, g.gap, g.automatic)
      return edge === 'e' ? b.x + b.w + g.gap / 2 : edge === 'w' ? b.x - g.gap / 2 : edge === 's' ? b.y + b.h + g.gap / 2 : b.y - g.gap / 2
    }
    const handle = e.currentTarget,
      offset = (across ? e.clientX - view.x : e.clientY - view.y) - line()
    handle.setPointerCapture(e.pointerId)
    handle.dataset.active = ''
    setGesture(across ? 'col-resize' : 'row-resize')
    let command: Action | undefined
    const move = (m: PointerEvent) => {
      const by = (across ? m.clientX - view.x : m.clientY - view.y) - offset - line()
      command = { type: 'resize', id: open.id, edge, by, geometry: geometryNow() }
      showPreview(command, undefined, true)
    }
    const end = (release = true) => {
      listening.abort()
      delete handle.dataset.active
      setGesture(undefined)
      if (release && command) dispatch(command)
      endPreview()
    }
    const listening = new AbortController()
    follow(handle, e.pointerId, listening.signal, { move, up: end, cancel: () => end(false) })
  }
  const even = (edge: Line) => dispatch({ type: 'even', id: open.id, edge, geometry: geometryNow() })

  // Moved or sized by the keyboard, as GNOME's window menu does (Move, Resize): the arrows move it or size it 16 px a press,
  // previewed as a pointer's gesture is; Enter dispatches it, Escape lets go. A floating window's alone: an arranged one is
  // its place's. The same bounds as the pointer's: a move is fitted inside the area, a size stops at the area's edge.
  const [keys, setKeys] = useState<'move' | 'resize'>()
  useEffect(() => {
    const e = el.current!
    if (!keys) return
    // Its workspace no longer shown ends it at once, as Escape does: the keys are then the shown workspace's. The browser
    // takes the focus from the inert page only at its next rendering, too late for a key pressed before it.
    if (!shown) return setKeys(undefined)
    // The window's own box as each press leaves it (not the one fitted on screen): the next press steps from it.
    let at = ownWorkspace()?.open.find((o) => o.id === open.id)?.box ?? box,
      command: Action | undefined
    const end = (keep: boolean) => {
      setKeys(undefined)
      if (keep && command) dispatch(command)
    }
    const press = (k: KeyboardEvent) => {
      const by = KEYS[k.key]
      if (!by && k.key !== 'Enter' && k.key !== 'Escape') return
      k.preventDefault()
      k.stopPropagation()
      if (!by) return end(k.key === 'Enter')
      const [dx, dy] = by.map((d) => d * 16),
        { area } = geometryNow(),
        to = fit({ box: { ...at, x: at.x + dx, y: at.y + dy } }, area)
      at = keys === 'move' ? { ...at, x: to.x, y: to.y } : { ...at, ...stretched(at, dx, dy, area) }
      command = { type: 'size', id: open.id, box: at }
      showPreview(command, undefined, true)
    }
    // Focus gone from the window ends it as Escape does, as GNOME's keyboard move ends when the window loses focus: the
    // keys are then whatever has the focus's.
    const left = (f: FocusEvent) => {
      if (!e.contains(f.relatedTarget as Node | null)) end(false)
    }
    const listening = new AbortController()
    addEventListener('keydown', press, { capture: true, signal: listening.signal })
    e.addEventListener('focusout', left, { signal: listening.signal })
    return () => {
      listening.abort()
      endPreview()
    }
  }, [keys, shown]) // eslint-disable-line react-hooks/exhaustive-deps
  const minimise = () => {
    // Minimised at once, as every desktop does: the document changes now, and the window is drawn going after.
    if (dispatch({ type: 'minimise', id: open.id })) goInto(exit(el.current!, box, entryOf(entry?.id)))
  }

  const Frame = shell.layout.frame === 'lights' ? Lights : Buttons
  const [actions, setActions] = useState<HTMLElement | null>(null)
  // By depth, an arrangement's floating windows over the rest, the front window over every one.
  return (
    <>
      <section
        data-window
        data-window-id={open.id}
        hidden={open.minimised && !tile && !going}
        inert={!!tile || editing || !present || going}
        ref={el}
        role="dialog"
        aria-label={name}
        data-front={isFront ? '' : undefined}
        className="window absolute left-0 top-0 flex flex-col"
        onKeyDown={(e) => key(e.nativeEvent)}
        style={
          {
            '--hue': entry?.color ?? `hsl(${hue(appName)} 80% 55%)`,
            zIndex: held ? Z.held : isFront ? Z.held - 1 : Math.min(Z.held - 2, depth),
          } as CSSProperties
        }
        onPointerDown={() => {
          if (!isFront) dispatch({ type: 'focus', id: open.id })
        }}
      >
        <Frame
          name={name}
          front={isFront}
          page={page}
          menu={
            <WindowMenu
              of={open}
              workspace={pageKey}
              keyboard={!mine && !open.zoomed ? { move: () => setKeys('move'), resize: () => setKeys('resize') } : undefined}
            />
          }
          title={{ onPointerDown: drag, onDoubleClick: () => dispatch({ type: 'zoom', id: open.id }) }}
          layout={(zoom) => <WindowLayouts id={open.id} name={name} geometry={geometry} zoom={zoom} />}
          float={
            chosen && mine
              ? { floating: false, toggle: () => dispatch({ type: 'float', id: open.id, floating: true }) }
              : automatic && !chosen
                ? {
                    floating: !!open.floating,
                    toggle: () => dispatch({ type: 'float', id: open.id, floating: !open.floating }),
                  }
                : undefined
          }
          minimise={minimise}
          zoom={() => dispatch({ type: 'zoom', id: open.id })}
          close={() => dispatch({ type: 'close', id: open.id })}
          actions={setActions}
        />
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-b-[calc(var(--window-r)-1px)] border-t border-foreground/[.07]">
          <WindowActionsContext.Provider value={actions}>
            {present && <Content key={loads} open={open} front={isFront} dispatch={dispatch} />}
          </WindowActionsContext.Provider>
        </div>
        {slot ? (
          <>
            {!!(vacantBefore & 1) && (
              <div aria-hidden data-split="w" onPointerDown={(e) => split(e, 'w')} onDoubleClick={() => even('w')} />
            )}
            {!!(vacantBefore & 2) && (
              <div aria-hidden data-split="n" onPointerDown={(e) => split(e, 'n')} onDoubleClick={() => even('n')} />
            )}
            {slot.col < slot.cols - 1 && (
              <div aria-hidden data-split="e" onPointerDown={(e) => split(e, 'e')} onDoubleClick={() => even('e')} />
            )}
            {slot.row < slot.rows - 1 && (
              <div aria-hidden data-split="s" onPointerDown={(e) => split(e, 's')} onDoubleClick={() => even('s')} />
            )}
          </>
        ) : (
          (Object.keys(edges) as Edge[]).map((edge) => (
            <div
              key={edge}
              aria-hidden
              className={`absolute touch-none ${edges[edge]}`}
              onPointerDown={(e) => drag(e, edge)}
            />
          ))
        )}
      </section>
      {outlined && <Outline box={outlined} name={name} />}
      {gesture && (
        <div data-shield className="fixed inset-0" style={{ zIndex: Z.shield, pointerEvents: 'auto', cursor: gesture }} />
      )}
    </>
  )
})


type FrameProps = {
  name: string
  front: boolean
  /** A window showing an app's page: the address a new tab opens, and what its Reload does. */
  page?: { address: string; reload(): void }
  menu?: ReactNode
  minimise(): void
  zoom(): void
  close(): void
  layout(zoom: ReactNode): ReactNode
  title: { onPointerDown(e: ReactPointerEvent<HTMLElement>): void; onDoubleClick(): void }
  /** In an arrangement: whether the window floats, and the button that changes it. */
  float?: { floating: boolean; toggle(): void }
  /** Where the content's own controls go (WindowActions). */
  actions(slot: HTMLElement | null): void
}
// The buttons take their own clicks: no drag, no zoom by a double-click on them.
const own = {
  onPointerDown: (e: ReactPointerEvent) => e.stopPropagation(),
  onDoubleClick: (e: MouseEvent) => e.stopPropagation(),
}

// Float or back into the arrangement: two columns when floating, a window over another when arranged.
function FloatButton({ name, float }: { name: string; float: NonNullable<FrameProps['float']> }) {
  return (
    <Button
      {...own}
      variant="ghost"
      size="icon-sm"
      aria-label={`${float.floating ? 'Arrange' : 'Float'} ${name}`}
      onClick={float.toggle}
      className="text-muted-foreground hover:text-foreground"
    >
      <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.4]">
        {float.floating ? (
          <>
            <rect x="1.5" y="2.5" width="5.5" height="11" rx="1.5" />
            <rect x="9" y="2.5" width="5.5" height="11" rx="1.5" />
          </>
        ) : (
          <>
            <rect x="1.5" y="4.5" width="9" height="9" rx="1.5" />
            <path d="M5.5 2.5h7.5a1.5 1.5 0 0 1 1.5 1.5v7" />
          </>
        )}
      </svg>
    </Button>
  )
}

// An app's page, not the Browser, which has its own controls. Reload remounts the renderer, as a
// card's new address does, so the page loads in a new frame at the address it last reported; the
// caller keys its Content on loads. An address that is no web page's has neither button.
export function usePage(item: Item) {
  const [loads, setLoads] = useState(0)
  const page: FrameProps['page'] = ['http:', 'https:'].includes(URL.parse(item.address)?.protocol ?? '')
    ? { address: item.address, reload: () => setLoads((l) => l + 1) }
    : undefined
  return { page, loads }
}

// Reload and Open in new tab. The link is an anchor so a middle-click or the browser's link menu work too.
export function PageButtons({ name, page }: { name: string; page: NonNullable<FrameProps['page']> }) {
  const quiet = 'text-muted-foreground hover:text-foreground'
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Reload ${name}`}
        title="Reload"
        onClick={page.reload}
        className={quiet}
      >
        <RotateCw aria-hidden className="size-3.5" />
      </Button>
      <Button asChild variant="ghost" size="icon-sm" className={quiet}>
        <a
          href={page.address}
          target="_blank"
          rel="noopener"
          aria-label={`Open ${name} in a new tab`}
          title="Open in new tab"
        >
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      </Button>
    </>
  )
}

// Three lights at the left, the name centred.
function Lights({ name, front, title, minimise, zoom, close, float, page, menu, layout, actions }: FrameProps) {
  return (
    <header {...title} className="relative flex h-(--frame-h) shrink-0 touch-none select-none items-center px-3.5">
      <div {...own} className="group/lights z-10 flex items-center gap-2">
        <Light label={`Close ${name}`} color="#ff5f57" front={front} onClick={close}>
          <path d="M3 3l6 6M9 3l-6 6" />
        </Light>
        <Light label={`Minimise ${name}`} color="#febc2e" front={front} onClick={minimise}>
          <path d="M2.5 6h7" />
        </Light>
        {layout(
          <Light label={`Zoom ${name}`} color="#28c840" front={front} onClick={zoom}>
            <path d="M2.5 6h7M6 2.5v7" />
          </Light>,
        )}
      </div>
      <span
        className={`pointer-events-none absolute ${page ? 'inset-x-32' : 'inset-x-24'} truncate text-center text-[13px] font-semibold ${front ? '' : 'text-muted-foreground'}`}
      >
        {name}
      </span>
      <div {...own} className="z-10 ml-auto flex items-center">
        <div ref={actions} className="flex items-center gap-1 empty:hidden" />
        {page && <PageButtons name={name} page={page} />}
        {menu}
        {float && <FloatButton name={name} float={float} />}
      </div>
    </header>
  )
}

// `props`: what the layouts menu marks the zoom light with (aria-haspopup, aria-expanded, its title), by cloneElement.
function Light({
  label,
  color,
  front,
  onClick,
  children,
  ...props
}: { label: string; color: string; front: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-3 items-center justify-center rounded-full ring-[.5px] ring-black/20"
      style={{ background: front ? color : 'color-mix(in oklab, var(--foreground) 22%, transparent)' }}
    >
      <svg
        aria-hidden
        viewBox="0 0 12 12"
        className="size-2 fill-none stroke-black/60 stroke-[1.6] opacity-0 group-hover/lights:opacity-100"
      >
        {children}
      </svg>
    </button>
  )
}

// The name at the left, three quiet buttons at the right.
function Buttons({ name, front, title, minimise, zoom, close, float, page, menu, layout, actions }: FrameProps) {
  const icon = (d: string) => (
    <svg aria-hidden viewBox="0 0 12 12" className="fill-none stroke-current stroke-[1.2]">
      <path d={d} />
    </svg>
  )
  return (
    <header {...title} className="flex h-(--frame-h) shrink-0 touch-none select-none items-center gap-2 pl-3">
      <span className={`min-w-0 flex-1 truncate text-[13px] font-semibold ${front ? '' : 'opacity-70'}`}>{name}</span>
      <div {...own} className="flex h-full items-center py-1 pr-1">
        <div ref={actions} className="flex items-center gap-1 empty:hidden" />
        {page && <PageButtons name={name} page={page} />}
        {menu}
        {float && <FloatButton name={name} float={float} />}
        <Button variant="ghost" size="icon-sm" aria-label={`Minimise ${name}`} onClick={minimise}>
          {icon('M2 6h8')}
        </Button>
        {layout(
          <Button variant="ghost" size="icon-sm" aria-label={`Zoom ${name}`} onClick={zoom}>
            {icon('M2.5 2.5h7v7h-7z')}
          </Button>,
        )}
        <Button variant="ghost" size="icon-sm" aria-label={`Close ${name}`} onClick={close}>
          {icon('M2.5 2.5l7 7M9.5 2.5l-7 7')}
        </Button>
      </div>
    </header>
  )
}
