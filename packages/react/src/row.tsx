// The row of workspaces: a full-size page each and a blank one past the last, swiped a page at a
// time by the browser's scroll snapping. A page clips what hangs off it, a window below the screen
// say, so nothing scrolled into view moves the row up; and a page not shown is inert, so the keyboard
// never lands in it and scrolls the row there. Pages stay in the document in the order this tab first
// had them and are placed on screen by CSS order, so a close or a reorder moves no element and
// reloads no frame. A page is drawn once it is next to the one shown and kept under Activity,
// hidden when further off. A card or an icon dragged on Home and held at the screen's side is
// moved to the next page that way, after a cue. On the phone a page is its grid at the phone's cells,
// with no windows, and a long press on its empty space enters edit mode.
import { view } from './view.ts'
import { Activity, useContext, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { AnimatePresence } from 'motion/react'
import { resolveColumns } from './core/index.ts'
import { Grid } from './grid.tsx'
import { HomeContext } from './home.tsx'
import { gapOf, insetsFor, shellNamed } from './shell.ts'
import { DesktopContext, lastPage, useDesktop, useNarrow, useViewport, useWorkspace, WorkspaceContext, type DesktopStore, keyAt, pageOf } from './store.ts'
import { Window } from './window.tsx'

const EDGE = 24,
  CUE = 800,
  TURN = 1100 // px from the side; ms held there before the cue, and before the page turns
const HOLD = 500 // a long press, in ms
const SLOP = 10 // a finger moved this far first is a swipe or a scroll

/** A drag on the workspace of `key`, given each pointer x: held at a side with a page that way, the cue, then `go` with
 * that page's key, where the workspaces are when it goes. */
export function edgeHold(store: DesktopStore, key: string, go: (to: string) => void) {
  let side = 0,
    last = 0,
    timer: ReturnType<typeof setTimeout> | undefined
  const sideOf = (x: number) => (x < EDGE ? -1 : x > view.w - EDGE ? 1 : 0)
  const stop = () => {
    clearTimeout(timer)
    side = 0
    if (store.getState().cue) store.setState({ cue: 0 })
  }
  return {
    stop,
    at(x: number) {
      last = x
      const s = sideOf(x)
      if (s === side) return
      stop()
      side = s
      const here = () => pageOf(store.getState(), key),
        to = () => here() + s
      if (s && to() >= 0 && to() <= lastPage(store.getState().doc))
        timer = setTimeout(() => {
          store.setState({ cue: s })
          timer = setTimeout(() => {
            stop()
            // Still at that side, as the screen is now: one that grew since moved its edge away from the pointer.
            if (sideOf(last) !== s) return
            const at = to()
            if (here() >= 0 && at >= 0 && at <= lastPage(store.getState().doc)) go(keyAt(store.getState(), at))
          }, TURN - CUE)
        }, CUE)
    },
  }
}

/** A bar down the side a held drag is about to be moved to. */
function Cue() {
  const { store } = useDesktop()
  const cue = useStore(store, (s) => s.cue)
  return cue ? <div aria-hidden data-cue={cue < 0 ? 'left' : 'right'} className="cue" /> : null
}

export function Row() {
  const { store } = useContext(DesktopContext)!
  const keys = useStore(store, useShallow((s) => s.doc.workspaces.map((w) => w.id))),
    shown = useStore(store, (s) => s.shown),
    last = useStore(store, (s) => lastPage(s.doc))
  const narrow = useNarrow()
  const next = useStore(store, (s) => s.next.id)
  const pages = last === keys.length ? [...keys, next] : keys
  const made = useRef<string[]>([])
  made.current = [...made.current.filter((k) => pages.includes(k)), ...pages.filter((k) => !made.current.includes(k))]
  const [seen, setSeen] = useState(() => new Set<string>())
  const near = pages.filter((k, i) => Math.abs(i - shown) <= 1 && !seen.has(k))
  if (near.length) setSeen(new Set([...seen, ...near]))

  const el = useRef<HTMLDivElement>(null)
  const drawn = useRef(false)
  useLayoutEffect(() => {
    const s = el.current!
    // Coalesce reversals before the browser starts the next smooth-scroll frame.
    const behavior = drawn.current ? 'smooth' : 'instant'
    const pending = requestAnimationFrame(() => s.scrollTo({ left: shown * s.clientWidth, behavior }))
    drawn.current = true
    return () => cancelAnimationFrame(pending)
  }, [shown])
  useLayoutEffect(() => {
    const s = el.current!,
      settled = () => store.getState().show(Math.round(s.scrollLeft / s.clientWidth))
    s.addEventListener('scrollend', settled)
    return () => s.removeEventListener('scrollend', settled)
  }, [store])

  // A long press on the wallpaper enters edit mode; a press on an icon or a card is Home's drag layer's (home.tsx).
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined),
    from = useRef({ x: 0, y: 0 })
  const stop = () => clearTimeout(hold.current)
  useEffect(() => stop, [])
  const press = {
    onPointerDown(e: PointerEvent) {
      stop()
      const target = e.target as Element
      if (store.getState().editing || target.closest('.react-grid-item, button, input')) return
      from.current = { x: (e.clientX - view.x), y: (e.clientY - view.y) }
      hold.current = setTimeout(() => {
        store.getState().setEditing(true)
        navigator.vibrate?.(10)
      }, HOLD)
    },
    onPointerMove(e: PointerEvent) {
      if (Math.hypot((e.clientX - view.x) - from.current.x, (e.clientY - view.y) - from.current.y) > SLOP) stop()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
  }

  return (
    <div
      ref={el}
      data-row
      style={{
        position: 'absolute',
        inset: narrow ? 'env(safe-area-inset-top) 0 var(--workspace-bottom, 0px)' : '0 0 var(--workspace-bottom, 0px)',
        flex: 1,
        minHeight: 0,
        display: 'flex',
        overflowX: 'auto',
        overflowY: 'hidden',
        scrollSnapType: 'x mandatory',
        overscrollBehaviorX: 'contain',
        scrollbarWidth: 'none',
      }}
    >
      {made.current.map((k) => {
        const i = pages.indexOf(k)
        return (
          <div
            key={k}
            data-key={k}
            data-shown={i === shown ? '' : undefined}
            inert={i !== shown}
            {...(narrow && press)}
            style={{
              order: i,
              position: 'relative',
              overflow: 'clip',
              flex: '0 0 100%',
              height: '100%',
              scrollSnapAlign: 'start',
              scrollSnapStop: 'always',
            }}
          >
            {seen.has(k) && (
              <Activity mode={Math.abs(i - shown) <= 1 ? 'visible' : 'hidden'}>
                <WorkspaceContext value={{ n: i, key: k }}>
                  <Page />
                </WorkspaceContext>
              </Activity>
            )}
          </div>
        )
      })}
      <Cue />
    </div>
  )
}

function Page() {
  const { ws } = useWorkspace(),
    { shells, store } = useContext(DesktopContext)!,
    narrow = useNarrow(),
    setFull = useStore(store, (s) => s.setFull)
  const shell = shellNamed(shells, useStore(store, (s) => s.doc.skin))
  const home = useContext(HomeContext)
  const windows = ws.open.filter((o) => o.mode === 'window')
  // Arranged windows fill the area: the grid under them is kept and not drawn.
  useViewport()
  const insets = insetsFor(shell),
    area = { ...insets, width: view.w - insets.left, height: view.h - insets.top - insets.bottom }
  const columns = !narrow && resolveColumns(ws, area, gapOf(shell), shell.layout.arrange === 'columns')
  const covered =
    !!columns &&
    columns.length > 0 &&
    columns.every((c) => c.rows.every((r) => windows.some((o) => o.id === r.window && !o.minimised)))
  return (
    <>
      <Grid onOpen={narrow ? (o, workspace) => setFull({ workspace, windowId: o.id }) : undefined} covered={covered} />
      {narrow && !ws.icons.length && !ws.open.some((o) => o.mode === 'card') && (
        <div className="phone-empty">
          <span aria-hidden className="phone-empty-mark">
            <svg viewBox="0 0 48 48" className="size-10 fill-none stroke-current stroke-[1.5]">
              <rect x="7" y="7" width="13" height="13" rx="4" />
              <rect x="28" y="7" width="13" height="13" rx="4" />
              <rect x="7" y="28" width="13" height="13" rx="4" />
              <path d="M28 34.5h13M34.5 28v13" />
            </svg>
          </span>
          <h2 className="text-xl font-semibold tracking-tight">{ws.name || 'Make room for your day'}</h2>
          <p className="max-w-60 text-center text-sm leading-6 text-white/65">
            Keep your apps and cards together, just how you like them.
          </p>
          <button type="button" className="desktop-tool mt-2 bg-white/15 px-5" onClick={() => home?.apps(true)}>
            Add apps
          </button>
        </div>
      )}
      {/* By id, never by depth: an element moved in the DOM reloads its frame and drops its pointer. A window opened
          after the page was drawn comes in, and one gone is drawn going (motion's AnimatePresence). */}
      <AnimatePresence initial={false}>
        {!narrow && windows.toSorted((a, b) => (a.id < b.id ? -1 : 1)).map((o) => <Window key={o.id} open={o} />)}
      </AnimatePresence>
    </>
  )
}
