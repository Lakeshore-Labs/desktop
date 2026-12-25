// The chrome: the bar or the island, the dock, the launcher and the Control Center, placed by the
// shell's layout and styled only by its tokens (desktop.css). It lists the host's items and draws
// none of its own; what stands at the bar's end, an account's avatar and its menu say, is the host's, in the status slot.
import { rectOf, view } from './view.ts'
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { useStore } from 'zustand'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { DismissableLayer, FocusScope } from 'radix-ui/internal'
import { useShallow } from 'zustand/react/shallow'
import { animate, stagger } from 'motion'
import { Button } from './ui/button.tsx'
import { useReturnFocus } from './ui/dialog.tsx'
import { byName, Command, CommandEmpty, CommandInput, CommandItem, CommandList } from './ui/command.tsx'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover.tsx'
import { MAX_WORKSPACES, addWorkspace, reorder } from './core/index.ts'
import { Look, WallpaperPicker } from './panes/appearance.tsx'
import { turnOverview } from './overview.tsx'
import { QUICK, reduced } from './animate.ts'
import { insetsFor, STRIP, type Layout } from './shell.ts'
import { PortalContext, useDesktop, useWorkspace } from './store.ts'
import { EditBar, Workspaces } from './arrange.tsx'
import { Badge, Badged, says, useBadge } from './badge.tsx'
import { HomeContext } from './home.tsx'
import { drawnThings, FolderFace, useOpenIcon } from './folder.tsx'
import type { Folder, Icon } from './core/index.ts'
import { AppIcon, Tile, hue } from './tile.tsx'
import { Check, ChevronLeft, Ellipsis, LayoutGrid, PanelLeft, PanelRight, Plus, Search } from 'lucide-react'
import { entryOf, isApp, listedItem, nameOf, ofIcon, iconTile, type Entry } from './listed.ts'
import { folderId, once, useShelves } from './shelves.ts'
import type { Of } from './core/workspace.ts'
import { variantOf, sidebarVariants, sidebarName, sides, type SidebarVariant } from './sidebars.ts'

type Launch = { launching: boolean; launch(): void }
type Place = 'bar' | 'dock'

// A button in the bar; square in a bar down the side.
const item =
  'flex h-(--item-h) shrink-0 items-center justify-center gap-1.5 rounded-(--item-r) px-2 hover:bg-foreground/10 data-[state=open]:bg-foreground/15'
const square = 'w-(--item-h) px-0'

// One shell draws the whole desktop (skin.shell), so turning a page mid-drag changes nothing of the chrome.
export function Chrome({ status }: { status?: ReactNode }) {
  const { shell, store, editing } = useDesktop()
  const l = shell.layout
  const { drawer: launching, apps: setLaunching } = useContext(HomeContext)!
  const launch = {
    launching,
    launch: () => {
      if (!launching) turnOverview(store, false)
      setLaunching(!launching)
    },
  }
  const overview = useStore(store, (s) => s.overview)
  useEffect(() => {
    if (overview) setLaunching(false)
  }, [overview, setLaunching])
  // Closed, the keyboard goes back to what opened it: Radix's focus scope, the launcher's and the island's, gives it back.
  const unlaunch = () => setLaunching(false)
  // The launcher grows out of the island only where there is one; elsewhere an island launcher is a sheet.
  const inIsland = l.bar === 'island' && l.launcher === 'island'
  return (
    <>
      {l.bar === 'island' ? (
        <Island {...launch} close={unlaunch} status={status} />
      ) : (
        <Bar {...launch} status={status} />
      )}
      {/* The rest belongs to the workspaces: what it opens stays in their box, which the overlay given for the bar is not. */}
      <PortalContext value={null}>
      {l.dock !== 'bar' && <Dock {...launch} />}
      {/* Where a swipe up from the bottom edge begins over a window, kept in this document; under the chrome, which takes its own presses there. */}
      {l.dock !== 'edge' && (
        <div aria-hidden className="fixed inset-x-0 bottom-0 h-2 touch-none" style={{ zIndex: 39 }} />
      )}
      {l.bar === 'left' && <Heading />}
      {launching && !inIsland && <Launcher close={unlaunch} />}
      {editing && <EditBar done={l.bar !== 'island'} />}
      </PortalContext>
    </>
  )
}

// The front entry's name; with nothing in front, the desktop's own, unless named beside it, else the host's `home`, else "Desktop".
function useFrontName(named?: boolean) {
  const { listed, name, home } = useDesktop()
  const { front } = useWorkspace()
  return (front && (front.item.name ?? entryOf(listed, front)?.name)) ?? ((!named && name) || home || 'Desktop')
}

// The host's mark, the desktop's name beside it where named, at the head of the bar or the island.
function Brand({ named }: { named?: boolean }) {
  const { name, brand } = useDesktop()
  const shown = named && name
  return brand || shown ? (
    <span title={name} className="flex shrink-0 items-center gap-1.5 pl-1.5 pr-1">
      {brand}
      {shown && <span className="max-w-[18ch] truncate font-semibold text-foreground/80">{name}</span>}
    </span>
  ) : null
}

// The bar along its edge, spanning it or hugging its far end (--bar-fill): the launcher's button
// and the entries when the dock is in it, the front entry's name across the screen, then the tools.
// Along the bottom it keeps a finger's drag, so a swipe up from the edge that begins on it is no scroll.
function Bar({ status, ...launch }: Launch & { status?: ReactNode }) {
  const { shell } = useDesktop()
  const { bar, dock } = shell.layout,
    vertical = bar === 'left',
    named = !vertical && dock !== 'bar',
    name = useFrontName(named)
  const place = {
    top: 'inset-x-(--bar-inset) top-(--bar-inset) justify-end',
    bottom: 'inset-x-(--bar-inset) bottom-(--bar-inset) justify-end',
    left: 'inset-y-(--bar-inset) left-(--bar-inset) flex-col',
    island: '',
  }[bar]
  const header = useRef<HTMLElement>(null)
  useMagnify(header, vertical)
  return (
    <div data-bar={bar} className={`pointer-events-none fixed z-40 flex ${place}`}>
      <header
        ref={header}
        aria-label="Top bar"
        data-magnify-from={dock === 'bar' ? (vertical ? 'left' : bar) : undefined}
        className={`glass-thin pointer-events-auto flex min-w-0 grow-(--bar-fill) items-center gap-0.5 rounded-(--bar-r) border border-(--bar-border) text-[13px] text-foreground ${vertical ? 'w-(--bar-h) flex-col py-3' : 'h-(--bar-h) px-1.5'} ${bar === 'bottom' ? 'touch-none' : ''}`}
      >
        <Brand named={named} />
        {dock === 'bar' && (
          <>
            <LauncherButton {...launch} place="bar" vertical={vertical} />
            <Entries place="bar" vertical={vertical} />
          </>
        )}
        {vertical ? <div className="flex-1" /> : <span className="min-w-0 flex-1 truncate px-2 font-bold">{name}</span>}
        <SidebarToggles />
        <ControlCenter />
        <Clock vertical={vertical} />
        <Status status={status} />
      </header>
    </div>
  )
}

// The host's avatar and its menu: round, square where the bar's buttons are.
function Status({ status }: { status?: ReactNode }) {
  return status ? (
    <div className="flex h-(--item-h) shrink-0 items-center px-1 [&_[data-slot=avatar]]:size-[min(28px,var(--item-h))] [&_[data-slot=avatar]]:rounded-[calc(var(--item-r)*99)] [&_button]:size-auto [&_button]:rounded-[calc(var(--item-r)*99)] [&_span]:text-[10px]">
      {status}
    </div>
  ) : null
}

// Beside a bar down the left, the front entry's name heads the desktop in the space kept above it.
function Heading() {
  return (
    <div className="pointer-events-none fixed left-[calc(var(--bar-h)+2*var(--bar-inset)+28px)] right-6 top-0 z-10 flex h-(--heading-h) items-center truncate text-[15px] font-bold tracking-tight text-(--heading-fg)">
      {useFrontName()}
    </div>
  )
}

// The date and the time, side by side across a bar, the time over the date down one, the time alone in the island.
function Clock({ vertical, short }: { vertical: boolean; short?: boolean }) {
  const [now, setNow] = useState(() => new Date())
  // On each minute as it turns, not up to a quarter of a minute after.
  useEffect(() => {
    const t = setTimeout(() => setNow(new Date()), 60_000 - (now.getTime() % 60_000) + 50)
    return () => clearTimeout(t)
  }, [now])
  return (
    <span
      className={`flex shrink-0 tabular-nums ${vertical ? 'my-2 flex-col-reverse text-center text-[11px] leading-[1.35] text-foreground/50' : 'gap-[.5em] px-2 font-medium'}`}
    >
      {!short && (
        <span>
          {now.toLocaleDateString(
            undefined,
            vertical ? { weekday: 'short', day: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' },
          )}
        </span>
      )}
      <span>{now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
    </span>
  )
}

// A button for each sidebar the host named, in the bar's status area: it closes the sidebar and opens it again.
function SidebarToggles() {
  const { store, listed } = useDesktop()
  const sidebars = useStore(store, (s) => s.sidebars)
  return sides.map((side) => {
    const entry = sidebars?.[side]
    if (!entry) return null
    const app = listedItem(listed, entry.item),
      name = sidebarName(listed, entry)
    return (
      <button
        key={side}
        type="button"
        aria-label={`${name}, in the ${side} sidebar`}
        title={name}
        aria-pressed={!entry.closed}
        onClick={() => store.getState().setSidebarOpen(side, !!entry.closed)}
        className={`${item} ${square} aria-pressed:bg-foreground/10`}
      >
        <span aria-hidden className="sidebar-icon flex size-[15px] shrink-0">
          <AppIcon {...app} tile={entry.item.icon ?? app?.tile} fallback={side === 'left' ? <PanelLeft /> : <PanelRight />} />
        </span>
      </button>
    )
  })
}

// The Control Center's button is set apart from the bar's other items by a fill of its own: it is where the desktop is
// changed.
const controlFill = 'bg-foreground/[.08] ring-1 ring-foreground/10'
const sliders = (
  <svg aria-hidden viewBox="0 0 16 16" className="size-[18px] fill-none stroke-current stroke-[1.6]">
    <path d="M2 5h12M2 11h12" />
    <circle cx="5" cy="5" r="1.75" className="fill-current" />
    <circle cx="11" cy="11" r="1.75" className="fill-current" />
  </svg>
)

// The Control Center's button and its panel in a popover, for a shell with a bar.
function ControlCenter() {
  const { shell, controlCenter, editing } = useDesktop()
  const [open, setOpen] = useState(false)
  // Out of the way of the desktop it set to be edited.
  useEffect(() => {
    if (editing) setOpen(false)
  }, [editing])
  if (controlCenter === null) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Control Center"
          title="Control Center"
          className={`${item} ${shell.layout.bar === 'left' ? square : 'min-w-9'} ${controlFill}`}
        >
          {sliders}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={({ top: 'bottom', bottom: 'top', left: 'right', island: 'bottom' } as const)[shell.layout.bar]}
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="max-h-(--radix-popover-content-available-height) w-[min(40rem,calc(100vw-1rem))] max-w-(--radix-popover-content-available-width) overflow-y-auto overscroll-contain p-3"
      >
        {controlCenter ?? <ControlPanel />}
      </PopoverContent>
    </Popover>
  )
}

const choice = (on: boolean) =>
  `flex flex-col items-center gap-1.5 rounded-[calc(var(--menu-r)*.7)] p-1.5 text-[11px] font-medium transition-colors ${on ? 'bg-background text-foreground shadow-sm ring-2 ring-primary' : 'text-muted-foreground hover:bg-foreground/[.06] hover:text-foreground'}`
const heading = 'text-[13px] font-medium text-foreground'
const module =
  'flex flex-col gap-2.5 rounded-[calc(var(--menu-r)*.9)] bg-foreground/[.04] p-3'
// The Control Center's panel, the library's: the workspaces, the wallpaper and edit mode in one column, the shell, its
// look and the sidebar in the other, in modules of their own; children, the host's own modules, follow in the second.
// One column where the panel is narrow, by its own width: the island and a host's own Control Center size it, not
// the screen. A workspace's button dragged onto another's puts it there; the shown page
// follows its workspace. Each shell is shown by a sketch of its layout.
export function ControlPanel({ children }: { children?: ReactNode }) {
  const { store, shells, shell, skin, shown, editing, wallpapers } = useDesktop()
  const sidebar = useStore(store, (s) => sides.some((side) => s.sidebars[side]))
  const [workspaces, setWorkspaces] = useState(false)
  const { show, setDocument, setEditing, setSkin } = store.getState()
  const keys = useStore(store, useShallow((s) => s.doc.workspaces.map((w) => w.id))),
    dragged = useRef(false)
  const drop = (from: number, x: number, y: number) => {
    const to = Number(
      document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-workspace]')?.dataset.workspace ?? from,
    )
    if (to === from) return
    dragged.current = true
    // The store keeps showing the workspace by its id, wherever it moves.
    setDocument((d) => reorder(d, from, to))
  }
  const round =
    'grid size-7 place-items-center rounded-full bg-foreground/[.06] text-foreground hover:bg-foreground/[.12]'
  return (
    <div className="@container text-foreground">
      <div className="grid gap-2 @xl:grid-cols-2 @xl:items-start">
        <div className="flex flex-col gap-2">
          <section className={module}>
            <div className="flex items-center justify-between">
              <p className={heading}>Workspace</p>
              {workspaces && <Workspaces close={() => setWorkspaces(false)} />}
              <div className="flex gap-1">
                {keys.length < MAX_WORKSPACES && (
                  <button type="button" aria-label="Add a workspace" className={round} onClick={() => setDocument((d) => addWorkspace(d, store.getState().next.id))}>
                    <Plus aria-hidden className="size-4" />
                  </button>
                )}
                {keys.length > 1 && (
                  <button
                    type="button"
                    aria-label="Manage workspaces…"
                    className={round}
                    onClick={() => setWorkspaces(true)}
                  >
                    <Ellipsis aria-hidden className="size-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {keys.map((k, n) => (
                <button
                  key={k}
                  type="button"
                  data-workspace={n}
                  aria-current={n === shown || undefined}
                  className={`h-8 min-w-10 touch-none rounded-full px-3 text-[13px] font-semibold tabular-nums transition-colors ${n === shown ? 'bg-primary text-primary-foreground shadow-[0_2px_10px_-2px_var(--primary)]' : 'bg-foreground/[.06] text-foreground hover:bg-foreground/[.12]'}`}
                  onPointerDown={(e) => {
                    dragged.current = false
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerUp={(e) => drop(n, e.clientX, e.clientY)}
                  onClick={() => {
                    if (!dragged.current) show(n)
                  }}
                >
                  {n + 1}
                </button>
              ))}
            </div>
          </section>
          {wallpapers.length > 1 && (
            <section className={module}>
              <p className={heading}>Wallpaper</p>
              <WallpaperPicker size="small" />
            </section>
          )}
          <Button
            variant={editing ? 'default' : 'ghost'}
            aria-pressed={editing}
            className={`h-10 rounded-[calc(var(--menu-r)*.9)] ${editing ? '' : 'bg-foreground/[.07] hover:bg-foreground/[.12]'}`}
            onClick={() => setEditing(!editing)}
          >
            {editing ? <Check aria-hidden /> : <LayoutGrid aria-hidden />}
            {editing ? 'Done editing' : 'Edit desktop'}
          </Button>
        </div>
        <div className="flex flex-col gap-2">
          <section className={module}>
            <p className={heading}>Shell</p>
            <div className="grid grid-cols-3 gap-1.5">
              {shells.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  aria-pressed={s.name === shell.name}
                  onClick={() => setSkin({ ...store.getState().doc.skin, shell: s.name })}
                  className={choice(s.name === shell.name)}
                >
                  <ShellSketch layout={s.layout} />
                  {s.title}
                </button>
              ))}
            </div>
            <Look />
          </section>
          {/* Shown where there is a sidebar to draw. */}
          {sidebar && (
            <section className={module}>
              <p className={heading}>Sidebar</p>
              <div className="grid grid-cols-3 gap-1.5">
                {sidebarVariants.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={f === variantOf(shell, skin)}
                    onClick={() => {
                      // The shell's own form is kept as no choice, so it is followed as it changes, in every shell.
                      const { sidebar: _, ...rest } = store.getState().doc.skin
                      setSkin(f === variantOf(shell, rest) ? rest : { ...rest, sidebar: f })
                    }}
                    className={choice(f === variantOf(shell, skin))}
                  >
                    <FormSketch form={f} />
                    {f[0].toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
            </section>
          )}
          {children}
        </div>
      </div>
    </div>
  )
}

// A sidebar's form in miniature: the screen, the bar along the top, and a sidebar on the right.
function FormSketch({ form }: { form: SidebarVariant }) {
  const W = 64,
    H = 40,
    w = 18
  const side = {
    inset: <rect x={W - w - 2} y={6} width={w} height={H - 8} rx={2} />,
    under: <rect x={W - w} y={4} width={w} height={H - 4} />,
    full: <rect x={W - w} width={w} height={H} />,
  }[form]
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} className="h-9 w-full">
      <rect width={W} height={H} rx={4} className="fill-current opacity-[.08]" />
      <rect width={form === 'full' ? W - w : W} height={4} className="fill-current opacity-70" />
      <g className="fill-current opacity-40">{side}</g>
    </svg>
  )
}

// A shell's layout in miniature, from its data alone: the screen, the bar or the island, the dock, two windows free or side by side.
export function ShellSketch({ layout: l }: { layout: Layout }) {
  const W = 64,
    H = 40
  const top = l.bar === 'top' ? 6 : l.bar === 'island' ? 9 : 3
  const bottom = H - ((l.bar === 'bottom' ? 7 : 0) + (l.dock === 'bottom' ? 7 : 3))
  const left = l.bar === 'left' ? 9 : l.dock === 'left' ? 8 : 3,
    right = W - 3
  const bar = {
    top: <rect width={W} height={4} />,
    bottom: <rect y={H - 5} width={W} height={5} />,
    left: <rect width={6} height={H} />,
    island: <rect x={W / 2 - 9} y={2} width={18} height={4.5} rx={2.25} />,
  }[l.bar]
  const dock =
    l.dock === 'bottom' ? (
      <rect x={W / 2 - 12} y={bottom + 2} width={24} height={4} rx={1.5} />
    ) : l.dock === 'left' ? (
      <rect x={l.bar === 'left' ? 7 : 1} y={H / 2 - 9} width={4} height={18} rx={1.5} />
    ) : l.dock === 'edge' ? (
      <rect x={W / 2 - 8} y={H - 2} width={16} height={1} rx={0.5} />
    ) : null
  const half = (right - left - 2) / 2
  const windows =
    l.arrange === 'columns' ? (
      <>
        <rect x={left} y={top} width={half} height={bottom - top} rx={1.5} />
        <rect x={left + half + 2} y={top} width={half} height={(bottom - top - 2) / 2} rx={1.5} />
        <rect
          x={left + half + 2}
          y={top + (bottom - top + 2) / 2}
          width={half}
          height={(bottom - top - 2) / 2}
          rx={1.5}
        />
      </>
    ) : (
      <>
        <rect x={left + 3} y={top + 3} width={30} height={18} rx={1.5} />
        <rect x={left + 17} y={top + 10} width={30} height={18} rx={1.5} className="fill-current opacity-50" />
      </>
    )
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} className="h-9 w-full">
      <rect width={W} height={H} rx={4} className="fill-current opacity-[.08]" />
      <g className="fill-none stroke-current opacity-60" strokeWidth={1}>
        {windows}
      </g>
      <g className="fill-current opacity-70">
        {bar}
        {dock}
      </g>
    </svg>
  )
}

// Opens the entry's first item as a window, or brings its open window forward (the reducer's `activate`), out of the
// overview.
function useOpen() {
  const { store } = useDesktop()
  const { dispatch } = useWorkspace()
  return (l: Entry) => {
    dispatch({ type: 'open', item: { address: l.address }, entry: l.id, activate: true, viewport: { w: view.w, h: view.h } })
    turnOverview(store, false)
  }
}

// The dock's entries grown under the pointer, as macOS's are: each toward the shell's --dock-magnify by
// how near the pointer is along the dock, within three of its own sizes, out of the side the dock
// stands on, with room made beside it, so its neighbours part and the dock widens. Written to each
// entry's style once a frame, every rect read before any is written; nothing renders. A touch, which
// has no hover, grows nothing; as the pointer leaves, every entry eases back.
function useMagnify(box: RefObject<HTMLElement | null>, vertical: boolean) {
  useEffect(() => {
    const el = box.current!
    let frame = 0,
      at: number | undefined
    const draw = () => {
      frame = 0
      // In the document's order, which is the order they are drawn in along the dock.
      const all = [...el.querySelectorAll<HTMLElement>('[data-magnify]')].filter((e) => e.getClientRects().length),
        most = parseFloat(getComputedStyle(el).getPropertyValue('--dock-magnify')) || 1
      const rest = all.map((e) => (vertical ? e.offsetHeight : e.offsetWidth))
      const mid = all.map((e) => {
        const r = rectOf(e)
        return vertical ? r.top + r.height / 2 : r.left + r.width / 2
      })
      // Past the entries by more than one of them, over a bar's clock say, nothing grows.
      const near = at !== undefined && all.length > 0 && at >= mid[0] - rest[0] && at <= mid.at(-1)! + rest.at(-1)!
      all.forEach((e, i) => {
        const d = !near || !rest[i] ? 1 : Math.abs(at! - mid[i]) / (3 * rest[i])
        const m = d < 1 ? 1 + ((most - 1) * (1 + Math.cos(Math.PI * d))) / 2 : 1
        e.style.setProperty('--m', m.toFixed(3))
        e.style.setProperty('--grow', `${(((m - 1) * rest[i]) / 2).toFixed(1)}px`)
      })
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      at = vertical ? (e.clientY - view.y) : (e.clientX - view.x)
      el.dataset.magnifying = ''
      frame ||= requestAnimationFrame(draw)
    }
    const leave = () => {
      at = undefined
      delete el.dataset.magnifying
      frame ||= requestAnimationFrame(draw)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
    }
  }, [box, vertical])
}

// The dock along the bottom or down the left: the launcher's button and the entries.
// Tiles sit on the shell's surface; strips stand on the edge itself, the launcher's button at the
// bottom of a dock down the left. Along the edge it rises while the pointer is at the
// bottom edge or on it, while the keyboard is in it, or while no window shows, and falls a moment
// after they leave; raised by a touch, it stays until a pick or a touch elsewhere.
function Dock(launch: Launch) {
  const { shell } = useDesktop(),
    home = useContext(HomeContext)!
  const { ws } = useWorkspace()
  const left = shell.layout.dock === 'left',
    tiles = shell.layout.items === 'tiles',
    edge = shell.layout.dock === 'edge'
  const insets = insetsFor(shell)
  const [near, setNear] = useState(false),
    fall = useRef<ReturnType<typeof setTimeout>>(undefined)
  const up = !edge || home.dragging || near || !ws.windows.some((o) => !o.minimised)
  const surface = useRef<HTMLDivElement>(null)
  useMagnify(surface, left)
  useEffect(() => () => clearTimeout(fall.current), [])
  const rise = () => {
    clearTimeout(fall.current)
    setNear(true)
  }
  const away = () => {
    clearTimeout(fall.current)
    fall.current = setTimeout(() => setNear(false), 400)
  }
  // A finger leaves as it lifts: only a mouse's leaving lets it fall; a touch elsewhere, or a pick, does.
  const leaving = (e: { pointerType: string }) => {
    if (e.pointerType === 'mouse') away()
  }
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!edge || !near) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (!surface.current?.contains(t) && !strip.current?.contains(t)) setNear(false)
    }
    addEventListener('pointerdown', down, true)
    return () => removeEventListener('pointerdown', down, true)
  }, [edge, near])
  const button = <LauncherButton key="launcher" {...launch} place="dock" vertical={left} />
  const entries = <Entries key="entries" place="dock" vertical={left} />
  const parts = left && !tiles ? [entries, <div key="space" className="flex-1" />, button] : [
        button,
        tiles && <span key="rule" aria-hidden className={`bg-foreground/15 ${left ? 'h-px w-11 self-center' : 'mb-1 h-11 w-px self-end'}`} />,
        entries,
      ]
  return (
    <>
      {edge && (
        <div
          ref={strip}
          aria-hidden
          data-dock-edge
          className="fixed inset-x-0 bottom-0 z-40 flex h-2 touch-none justify-center"
          onPointerEnter={rise}
          onPointerLeave={leaving}
        >
          {!up && (
            <span className="mt-auto mb-1 h-1 w-28 rounded-full bg-foreground/35 shadow-[0_0_8px_rgb(0_0_0/.25)]" />
          )}
        </div>
      )}
      <nav
        aria-label="Dock"
        data-risen={edge ? String(up) : undefined}
        className={`pointer-events-none fixed z-40 flex ${left ? 'flex-col items-start' : 'inset-x-0 bottom-(--dock-inset) justify-center'}`}
        style={
          left
            ? {
                left: shell.layout.bar === 'left' ? 'calc(var(--bar-h) + 2 * var(--bar-inset))' : 0,
                top: insets.top,
                bottom: insets.bottom,
              }
            : undefined
        }
      >
        <div
          ref={surface}
          data-magnify-from={left ? 'left' : 'bottom'}
          onPointerEnter={edge ? rise : undefined}
          onPointerLeave={edge ? leaving : undefined}
          onFocus={edge ? rise : undefined}
          onBlur={edge ? away : undefined}
          onClick={
            edge
              ? (e) => {
                  if (
                    (e.nativeEvent as PointerEvent).pointerType &&
                    (e.nativeEvent as PointerEvent).pointerType !== 'mouse'
                  )
                    away()
                }
              : undefined
          }
          // Tucked, it is moved down by its own height, the gap it stands from the edge, and its shadow, as a sheet hides.
          style={up ? undefined : { transform: 'translateY(calc(100% + var(--dock-inset) + 24px))' }}
          className={`pointer-events-auto flex gap-2 motion-safe:transition-transform motion-safe:duration-300 ${left ? 'flex-col items-start' : 'items-end'} ${tiles ? `glass rounded-(--dock-r) p-(--dock-pad) ${left ? 'm-(--dock-inset)' : ''}` : left ? 'h-full p-(--dock-inset)' : ''}`}
        >
          {parts}
        </div>
      </nav>
    </>
  )
}

// The launcher's button: a tile in the dock, the first button in the bar.
function LauncherButton({ launching, launch, place, vertical }: Launch & { place: Place; vertical: boolean }) {
  const { shell } = useDesktop()
  const label = shell.labels?.launcher ?? (place === 'bar' ? 'Apps' : 'Launcher'),
    dock = place === 'dock'
  return (
    <button
      type="button"
      data-app-launcher
      data-magnify={dock ? '' : undefined}
      aria-label={label}
      aria-expanded={launching}
      onClick={launch}
      className={`flex items-center justify-center text-(--launcher-fg) shadow-[0_2px_6px_rgba(0,0,0,.25)] ${dock ? 'relative size-(--tile) shrink-0 rounded-(--launcher-r)' : `${item} font-semibold ${vertical ? `${square} mb-2` : 'mr-1'}`}`}
      style={{ background: 'var(--launcher)' }}
    >
      {dock || vertical ? (
        <span aria-hidden className={`grid ${dock ? 'size-[46%]' : 'size-3.5'} grid-cols-3 gap-[12%]`}>
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="rounded-full bg-current" />
          ))}
        </span>
      ) : (
        label
      )}
    </button>
  )
}

// The dock's icons and folders, then the open entries with no icon of their own there (one in a folder is not seen running); or the open ones alone (layout.list). Each a tile
// or a strip in its hue; an open one marked, the front one's strip thicker.
function Entries({ place, vertical }: { place: Place; vertical: boolean }) {
  const { listed, shell, store, folder: folders } = useDesktop(),
    { openFolder } = useContext(HomeContext)!,
    list = shell.layout.list
  const { ws, front } = useWorkspace()
  const open = useOpen(),
    openIcon = useOpenIcon(),
    badgeIn = useBadge()
  // Open: a window of it, not a card on Home, which a click on the entry does not bring forward.
  const isOpen = (l: Entry) => ws.windows.some((o) => o.entry === l.id)
  // One dock for the whole desktop (doc.dock), as macOS, Windows and GNOME have one across their desktops.
  const dock = useStore(store, (s) => s.visible.dock) ?? [],
    icons = list === 'pinned' ? drawnThings(dock, folders !== null) : []
  // `app` where the button is the app itself: what is running, and in front, is an app and not one of its files.
  type Shown = { key: string; icon?: Icon; of: Of; name: string; entry?: Entry; app?: Entry }
  const shown: (Shown | Folder)[] = [
    ...icons.flatMap((icon): (Shown | Folder)[] => {
      if (icon.kind === 'folder') return [icon]
      const of = ofIcon(listed, icon)
      if (!of) return []
      const entry = entryOf(listed, of)
      return [{ key: icon.id, icon, of, name: nameOf(listed, of), entry, app: isApp(listed, icon) ? entry : undefined }]
    }),
    ...listed
      .filter((l) => isOpen(l) && !icons.some((i) => i.kind === 'icon' && isApp(listed, i) && i.entry === l.id))
      .map((l) => ({ key: JSON.stringify(['open', l.id]), of: { entry: l.id, item: { address: l.address } }, name: l.name, entry: l, app: l })),
  ]
  return (
    <div
      data-app-dock={list === 'pinned' ? (vertical ? 'vertical' : 'horizontal') : undefined}
      className={`flex shrink-0 ${vertical ? 'flex-col' : 'items-center'}`}
      style={{ gap: 'inherit', minWidth: 32, minHeight: 32 }}
    >
      {shown.map((it) => {
        if ('kind' in it)
          return (
            <button
              key={it.id}
              type="button"
              data-folder
              data-name={it.name}
              data-icon-id={it.id}
              data-app-source="dock"
              data-magnify
              aria-haspopup="dialog"
              aria-label={`${it.name}, folder${says(badgeIn(it))}`}
              onClick={() => openFolder(it.id)}
              style={shell.layout.items === 'strips' ? { [vertical ? 'width' : 'height']: `calc(var(--tile) * ${STRIP})` } : undefined}
              className={
                shell.layout.items === 'strips'
                  ? `group relative flex shrink-0 ${vertical ? 'h-(--tile)' : 'w-(--tile) items-end'}`
                  : `relative flex shrink-0 items-center justify-center ${place === 'bar' ? 'h-(--item-h) w-[calc(var(--tile)+12px)] rounded-(--item-r) hover:bg-foreground/10' : ''}`
              }
            >
              {shell.layout.items === 'strips' ? (
                <span
                  aria-hidden
                  className={`app-strip relative bg-foreground opacity-40 transition-all group-hover:opacity-100 ${vertical ? 'h-full w-1 group-hover:w-2' : 'h-1 w-full group-hover:h-2'}`}
                />
              ) : (
                <FolderFace folder={it} size="size-(--tile)" badge={badgeIn(it)} />
              )}
            </button>
          )
        const { key, icon, of, name, entry, app } = it
        const on = !!app && isOpen(app),
          isFront = !!app && front?.entry === app.id,
          strip = shell.layout.items === 'strips',
          badge = app && badgeIn(app.id)
        const mark = place === 'bar' ? (vertical ? 'left-0' : 'bottom-0') : vertical ? '-left-1.5' : '-bottom-1.5'
        return (
          <button
            key={key}
            type="button"
            data-app-icon={entry?.id ?? ''}
            data-icon-id={icon?.id}
            data-app-source={list === 'pinned' ? 'dock' : 'open'}
            data-entry={app?.id}
            data-magnify
            // Running in its name, as VoiceOver says of a Dock item; the front one is the current one.
            aria-label={`${name}${on ? ', running' : ''}${says(badge)}`}
            data-name={name}
            aria-current={isFront || undefined}
            onClick={() => {
              if (app) open(app)
              else if (icon) openIcon(icon)
            }}
            style={strip ? { [vertical ? 'width' : 'height']: `calc(var(--tile) * ${STRIP})` } : undefined}
            className={
              strip
                ? `group relative flex shrink-0 ${vertical ? 'h-(--tile)' : 'w-(--tile) items-end'}`
                : `relative flex shrink-0 items-center justify-center ${place === 'bar' ? 'h-(--item-h) w-[calc(var(--tile)+12px)] rounded-(--item-r) hover:bg-foreground/10' : ''}`
            }
          >
            {/* A strip is too thin for a number. */}
            {strip && <Badge badge={badge && true} />}
            {strip ? (
              <span
                aria-hidden
                className={`app-strip relative transition-all ${vertical ? 'h-full' : 'w-full'} ${isFront ? (vertical ? 'w-1.5' : 'h-1.5') : `${vertical ? 'w-1 group-hover:w-2' : 'h-1 group-hover:h-2'} ${on ? 'opacity-60' : 'opacity-40'} group-hover:opacity-100`}`}
                style={{
                  backgroundColor: `hsl(${hue(name)} 80% 62%)`,
                  backgroundImage: entry?.color ? `linear-gradient(${entry.color}, ${entry.color})` : undefined,
                }}
              />
            ) : (
              <>
                <Badged badge={badge} size="size-(--tile)">
                  <Tile {...iconTile(listed, icon ?? {}, of)} size="size-full" />
                </Badged>
                {on && <span aria-hidden className={`absolute size-1 rounded-full bg-foreground/70 ${mark}`} />}
              </>
            )}
          </button>
        )
        })}
    </div>
  )
}

// Every entry, found by name: over the whole screen, as a panel down the left, as a sheet in the
// desktop's top left, or inside the island, its entries coming in one after another. Escape or a
// click outside an entry closes it; the island closes its own.
/** inside: grown out of the island, `tools` beside its field. */
function Launcher({ close, inside, tools }: { close(): void; inside?: boolean; tools?: ReactNode }) {
  const returnFocus = useReturnFocus()
  const { shell } = useDesktop()
  const [query, setQuery] = useState('')
  const { entries: shelved, folders, inside: within, enter } = useShelves(query)
  // The highlighted entry: a folder's first as it opens, and the folder as it is left.
  const [chosen, choose] = useState(''),
    input = useRef<HTMLInputElement>(null),
    left = useRef<string>(undefined)
  const leave = () => {
    if (within === undefined) return
    left.current = within
    // Before the folder's entries go: Command highlights the first entry as the highlighted one goes.
    flushSync(() => choose(folderId(within)))
    enter(undefined)
    input.current?.focus()
  }
  // Each list from its top, but for the folder just left, which is brought into view.
  useLayoutEffect(() => {
    grid.current!.scrollTop = 0
    if (within === undefined && left.current !== undefined)
      grid.current!.querySelector(`[data-launcher-folder=${CSS.escape(left.current)}]`)?.scrollIntoView({ block: 'nearest' })
  }, [within])
  const open = useOpen()
  const portal = useContext(PortalContext) ?? view.el
  const grid = useRef<HTMLDivElement>(null),
    badgeIn = useBadge()
  useLayoutEffect(() => {
    if (inside && !reduced())
      animate(
        [...grid.current!.querySelectorAll('[cmdk-item]')],
        { opacity: [0, 1], y: [10, 0] },
        { ...QUICK, delay: stagger(0.018, { startDelay: 0.06 }) },
      )
  }, [inside])
  const how = inside ? 'island' : shell.layout.launcher === 'island' ? 'sheet' : shell.layout.launcher
  const screen = how === 'screen',
    panel = how === 'panel',
    island = how === 'island'
  const insets = insetsFor(shell)
  const pick = (l: Entry) => {
    open(l)
    close()
  }
  const place = screen
    ? { paddingTop: insets.top + 28, paddingBottom: insets.bottom + 16 }
    : panel
      ? { left: insets.left, top: insets.top, bottom: insets.bottom }
      : island
        ? undefined
        : {
            left: insets.left + 12,
            top: insets.top + 12,
            maxHeight: `calc(100% - ${insets.top + insets.bottom + 24}px)`,
            maxWidth: `calc(100% - ${insets.left + 24}px)`,
          }
  // Found by name (Command, cmdk): the arrow keys move the highlighted entry, Enter opens it, and a name beginning with
  // what is typed comes first.
  const field = (
    <span className={`relative flex shrink-0 items-center ${screen ? 'mb-10 w-80 max-w-[calc(100%-2rem)] text-white' : island ? 'm-3 mb-2 min-w-0 flex-1' : 'm-3'}`}>
    <Search aria-hidden className="pointer-events-none absolute left-3.5 size-4 opacity-60" />
    <CommandInput
      ref={input}
      autoFocus={!island}
      value={query}
      onValueChange={setQuery}
      onKeyDown={(e) => {
        // Out of a folder, as Escape is.
        if (e.key === 'Backspace' && !query) leave()
      }}
      onClick={(e) => e.stopPropagation()}
      placeholder={shell.labels?.search ?? 'Search'}
      aria-label="Search"
      className={`w-full min-w-0 border-0 pl-10 text-[15px] shadow-none ${island ? 'h-10 rounded-full' : 'h-11 rounded-[calc(var(--menu-r)*.9)]'} ${screen ? 'bg-white/15 text-white placeholder:text-white/60 focus-visible:ring-white/30' : 'bg-foreground/[.07]'}`}
    />
    </span>
  )
  const itemClass = `group flex items-center ${panel ? 'rounded-(--item-r)' : 'rounded-[calc(var(--item-r)*2)]'} ${panel ? 'gap-3 px-3 py-2 text-left text-sm hover:bg-foreground/[.06]' : 'flex-col gap-2 p-2 text-center font-medium'} ${screen ? 'text-[13px] text-white data-[selected=true]:bg-white/15' : panel ? '' : island ? 'text-[12px] hover:bg-foreground/[.07]' : 'text-[12px] hover:bg-foreground/[.05]'}`,
    tileSize = screen ? 'size-[84px]' : panel ? 'size-7' : island ? 'size-12' : 'size-11',
    nameClass = `line-clamp-1 ${island ? 'w-full' : ''} ${screen ? '[text-shadow:0_1px_3px_rgba(0,0,0,.5)]' : ''}`
  // The keyboard stays in the field when a folder is opened or left with the mouse.
  const keep = (e: { preventDefault(): void }) => e.preventDefault()
  // So does a double-click's second press, wherever in the launcher it falls: what the first was on may be gone. In the
  // field it chooses a word.
  const keepSecond = (e: { detail: number; target: EventTarget; preventDefault(): void }) => e.detail > 1 && e.target !== input.current && e.preventDefault()
  const back = within !== undefined && (
    <button
      type="button"
      data-launcher-back
      aria-label={`Back from ${within}`}
      onMouseDown={keep}
      onKeyDown={(e) => {
        // Enter is this button's own, not the highlighted entry's (Command).
        if (e.key === 'Enter') e.stopPropagation()
      }}
      onClick={(e) => {
        e.stopPropagation()
        leave()
      }}
      className={`mx-3 mb-2 flex shrink-0 items-center gap-1 self-start rounded-(--item-r) py-1.5 pl-1.5 pr-3 text-sm font-semibold ${screen ? 'text-white hover:bg-white/15' : 'hover:bg-foreground/[.07]'}`}
    >
      <ChevronLeft aria-hidden className="size-4" />
      {within}
    </button>
  )
  const entries = (
    <CommandList
      ref={grid}
      // A folder is opened in the launcher, which a press on an entry closes.
      onClickCapture={once}
      onClick={(e) => (e.target as Element).closest('[data-launcher-folder]') && e.stopPropagation()}
      className={`min-h-0 ${screen ? 'w-full max-w-5xl px-8 *:grid *:grid-cols-4 *:gap-x-6 *:gap-y-8 sm:*:grid-cols-6 lg:*:grid-cols-7' : panel ? 'flex-1 px-2 pb-3 *:flex *:flex-col' : island ? 'max-h-[min(56vh,440px)] px-3 pb-3 *:grid *:grid-cols-5 *:gap-1' : 'px-3 pb-3 *:grid *:grid-cols-4 *:gap-1'}`}
    >
      <CommandEmpty>No app is named so.</CommandEmpty>
      {shelved.map((l) => (
        <CommandItem
          key={l.id}
          value={l.id}
          keywords={[l.name]}
          onSelect={() => pick(l)}
          data-app-icon={l.id}
          data-app-source="drawer"
          aria-label={l.name + says(badgeIn(l.id))}
          className={itemClass}
        >
          <span className="transition-transform group-hover:scale-105">
            <Badged badge={badgeIn(l.id)} size={tileSize}>
              <Tile {...l} size="size-full" />
            </Badged>
          </span>
          <span className={nameClass}>{l.name}</span>
        </CommandItem>
      ))}
      {folders.map((f) => (
        <CommandItem
          key={f.id}
          value={f.id}
          keywords={[f.name]}
          onMouseDown={keep}
          onSelect={() => {
            enter(f.name)
            choose(f.icons[0].entry!)
          }}
          data-launcher-folder={f.name}
          aria-label={`${f.name}, folder${says(badgeIn(f))}`}
          className={itemClass}
        >
          <span className="transition-transform group-hover:scale-105">
            <FolderFace folder={f} size={tileSize} badge={badgeIn(f)} />
          </span>
          <span className={nameClass}>{f.name}</span>
        </CommandItem>
      ))}
    </CommandList>
  )
  if (island)
    return (
      <div
        role="dialog"
        aria-label="Launcher"
        aria-modal
        data-launcher="island"
        onMouseDown={keepSecond}
        className="flex w-[min(600px,calc(100cqw-24px))] flex-col"
      >
        <Command
          filter={byName}
          loop
          label="Launcher"
          value={chosen}
          onValueChange={choose}
        >
          <div className="flex items-center pr-2">
            {field}
            {tools}
          </div>
          {back}
          {entries}
        </Command>
      </div>
    )
  // A modal dialog (Radix): the keyboard kept in it, the rest of the page inert, and Escape or a press anywhere outside
  // it, a sidebar included, closes it; focus goes back to what opened it.
  return (
    <DialogPrimitive.Root open onOpenChange={(v) => !v && close()}>
      <DialogPrimitive.Portal container={portal}>
        <DialogPrimitive.Content
          aria-label="Launcher"
          aria-modal
          onCloseAutoFocus={returnFocus}
          onEscapeKeyDown={(e) => {
            if (within === undefined) return
            e.preventDefault()
            leave()
          }}
          data-launcher={how}
          style={place}
          onMouseDown={keepSecond}
          onClick={screen ? (e) => e.detail < 2 && close() : undefined}
          className={`pop-in fixed z-50 flex flex-col outline-none ${screen ? 'inset-0 items-center bg-black/30 backdrop-blur-3xl' : 'surface-blur overflow-hidden border border-(--surface-border) bg-(--menu-bg) text-foreground shadow-2xl'} ${panel ? 'w-[380px] max-w-[calc(100%-16px)] border-y-0 border-l-0' : screen ? '' : 'w-[460px] rounded-(--menu-r)'}`}
        >
          <Command filter={byName} loop label="Launcher" value={chosen} onValueChange={choose} className={`min-h-0 ${screen ? 'items-center pt-1' : ''}`}>
            {field}
            {back}
            {entries}
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

// The island: a pill floating at the top centre with the front app, the time, the
// Control Center's button and the host's status slot. It grows on a spring into the launcher or the Control
// Center, and for a moment into an alert: the workspace a step reached, or edit mode with Done. The
// slot stays in it whatever it holds. Escape, a click outside or a pick shrinks
// it back. Its size is measured, so it fits what it holds, and no taller than the screen. The
// keyboard follows it: into the Control Center as it grows, round what it holds while open, back to
// what opened it as it shrinks.
function Island({
  launching,
  launch,
  close,
  status,
}: Launch & { close(): void; status?: ReactNode }) {
  const { store, shell, listed, shown, editing, controlCenter } = useDesktop()
  const { ws, front } = useWorkspace()
  const count = useStore(store, (s) => s.doc.workspaces.length)
  const [control, setControl] = useState(false),
    [notice, setNotice] = useState<number>()
  const showing =
    launching && shell.layout.launcher === 'island'
      ? 'launcher'
      : control
        ? 'control'
        : editing
          ? 'editing'
          : notice !== undefined
            ? 'notice'
            : 'rest'
  // Out of the way of the desktop it set to be edited, for Done.
  useEffect(() => {
    if (editing) setControl(false)
  }, [editing])
  const grown = showing === 'launcher' || showing === 'control'
  const shrink = () => {
    setControl(false)
    close()
  }
  const overview = useStore(store, (s) => s.overview)
  useEffect(() => {
    if (overview) setControl(false)
  }, [overview])
  const entry = front && entryOf(listed, front),
    name = useFrontName()

  // A step to another workspace, said for a moment, unless the island is open.
  // The effect sees grown as it was drawn when shown changed.
  const was = useRef(shown)
  useEffect(() => {
    if (was.current === shown) return
    was.current = shown
    if (grown) {
      setNotice(undefined)
      return
    }
    setNotice(shown)
    const t = setTimeout(() => setNotice(undefined), 1600)
    return () => clearTimeout(t)
  }, [shown])
  // The keyboard into what it grows into (the launcher's field, or the Control Center's first control), and back as it
  // shrinks to what had it, or to the island's own button where that is gone (the island grew over it, and the page's
  // body had the focus). What had it is taken before the focus moves, so the launcher's field is focused here rather
  // than by autoFocus, which runs first.
  const opener = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (grown) {
      opener.current ??= document.activeElement
      el.current
        ?.querySelector<HTMLElement>(
          showing === 'launcher'
            ? '[data-launcher=island] input'
            : '[role=dialog][aria-label="Control Center"] :is(button, [href], input, [tabindex]:not([tabindex="-1"]))',
        )
        ?.focus()
      return
    }
    const was = opener.current
    opener.current = null
    if (!was || !(el.current?.contains(document.activeElement) || document.activeElement === document.body)) return
    ;((was.isConnected && was !== document.body ? was : el.current?.querySelector('[data-app-launcher]')) as HTMLElement | null)?.focus()
  }, [grown, showing])
  // From the size it had to the size of what it now holds; at rest it follows its content at once.
  const el = useRef<HTMLDivElement>(null),
    rest = useRef<DOMRect>(undefined),
    turn = useRef(0)
  useLayoutEffect(() => {
    const e = el.current!,
      ro = new ResizeObserver(() => {
        if (!e.style.width) rest.current = rectOf(e)
      })
    ro.observe(e)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    const e = el.current!,
      from = e.style.width ? rectOf(e) : rest.current
    e.style.width = e.style.height = ''
    const to = (rest.current = rectOf(e))
    if (!from || reduced() || (Math.abs(from.width - to.width) < 1 && Math.abs(from.height - to.height) < 1)) return
    const n = ++turn.current
    e.style.width = `${from.width}px`
    e.style.height = `${from.height}px`
    animate(e, { width: [from.width, to.width], height: [from.height, to.height] }, QUICK).then(() => {
      if (n === turn.current) e.style.width = e.style.height = ''
    })
    animate(
      e.firstElementChild!,
      { opacity: [0, 1], filter: ['blur(6px)', 'blur(0px)'] },
      { duration: 0.24, ease: 'easeOut' },
    )
  }, [showing])

  // The Control Center's button and the status slot, in one place in the tree whatever the
  // island holds, so an open menu or pane of the host's stays open as it changes: in the row at rest,
  // in the corner over the launcher and the Control Center, with room left for them there.
  const tools = useRef<HTMLSpanElement>(null),
    hasTools = !!status || controlCenter !== null
  useLayoutEffect(() => {
    const t = tools.current!,
      ro = new ResizeObserver(() => el.current?.style.setProperty('--tools-w', `${t.offsetWidth}px`))
    ro.observe(t)
    return () => ro.disconnect()
  }, [])
  const said = notice === undefined ? '' : notice < count ? (ws.name ?? `Workspace ${notice + 1}`) : 'A new workspace'
  const controls = (
    <button
      type="button"
      aria-label="Control Center"
      aria-expanded={showing === 'control'}
      onClick={() => {
        if (showing === 'control') return shrink()
        // Over the launcher too: the launcher goes, and the Control Center is what the island holds.
        close()
        setControl(true)
      }}
      className={`${item} ${square} ${controlFill}`}
    >
      {sliders}
    </button>
  )
  const ring =
    'glass-thin pointer-events-auto overflow-hidden border border-(--bar-border) text-[13px] text-foreground shadow-[var(--surface-shadow)]'
  return (
    <>
      <p role="status" className="sr-only">
        {said}
      </p>
      <div className="pointer-events-none fixed inset-x-0 top-(--bar-inset) z-42 flex justify-center">
        {/* Grown, it is a modal layer (Radix): Escape or a press anywhere outside it, a sidebar included, shrinks it, and
            nothing outside it takes the pointer meanwhile. At rest it dismisses nothing. */}
        <DismissableLayer.Root
          asChild
          disableOutsidePointerEvents={grown}
          onDismiss={grown ? shrink : undefined}
          // In a folder of the launcher, Escape leaves that alone, wherever in the island the keyboard is.
          onEscapeKeyDown={(e) => {
            const back = view.el?.querySelector<HTMLElement>('[data-launcher=island] [data-launcher-back]')
            if (!back) return
            e.preventDefault()
            back.click()
          }}
        >
        {/* Grown, the keyboard is kept round all it holds, the Control Center's button and the host's tools in the corner
            included (Radix's focus scope, trapped while grown); at rest it is part of the page. */}
        <FocusScope.Root
          asChild
          trapped={grown}
          loop={grown}
          onMountAutoFocus={(e) => e.preventDefault()}
          onUnmountAutoFocus={(e) => e.preventDefault()}
        >
        <div
          ref={el}
          data-island={showing}
          className={`${ring} relative flex items-start justify-center ${grown ? 'rounded-[calc(var(--menu-r)*1.4)]' : 'rounded-[min(var(--bar-r),calc(var(--bar-h)/2))]'}`}
        >
          {/* What it grows into: the launcher, or the Control Center. */}
          {showing === 'launcher' ? (
            <Launcher
              close={shrink}
              inside
              tools={hasTools ? <span aria-hidden className="w-(--tools-w) shrink-0" /> : undefined}
            />
          ) : showing === 'control' ? (
            <div
                role="dialog"
                aria-label="Control Center"
                aria-modal
                className="max-h-[calc(100cqh-var(--bar-inset)-12px)] w-[min(40rem,calc(100cqw-24px))] overflow-y-auto overscroll-contain p-2.5 outline-none"
              >
                {hasTools && <div aria-hidden className="mb-1.5 h-(--item-h)" />}
                {controlCenter ?? <ControlPanel />}
              </div>

          ) : showing === 'editing' ? (
            <div className="flex h-(--bar-h) w-max items-center gap-3 pl-4">
              <span aria-hidden className="size-2 rounded-full bg-primary motion-safe:animate-pulse" />
              <span className="font-semibold">Editing the desktop</span>
              <Button
                size="sm"
                className="h-[calc(var(--bar-h)-10px)] rounded-full px-4"
                onClick={() => store.getState().setEditing(false)}
              >
                Done
              </Button>
            </div>
          ) : showing === 'notice' ? (
            <div aria-hidden className="flex h-(--bar-h) w-max items-center gap-3 pl-4">
              <span className="flex gap-1">
                {Array.from({ length: count }, (_, i) => (
                  <span key={i} className={`size-1.5 rounded-full ${i === shown ? 'bg-foreground' : 'bg-foreground/30'}`} />
                ))}
              </span>
              <span className="font-semibold">{said}</span>
              <span className="text-muted-foreground">{shell.title}</span>
            </div>
          ) : (
            <div className="flex h-(--bar-h) w-max items-center gap-0.5 pl-1">
              <Brand />
              <button
                type="button"
                data-app-launcher
                aria-label={`${name}, ${shell.labels?.launcher ?? 'Launcher'}`}
                aria-expanded={launching}
                onClick={launch}
                className={`${item} gap-2 pl-1 pr-3`}
              >
                {entry ? (
                  <Tile {...entry} size="size-6" />
                ) : (
                  <svg aria-hidden viewBox="0 0 16 16" className="mx-1 size-4 fill-none stroke-current stroke-[1.6]">
                    <circle cx="7" cy="7" r="4.5" />
                    <path d="M10.5 10.5L14 14" />
                  </svg>
                )}
                <span className="max-w-[24ch] truncate font-semibold">{name}</span>
              </button>
              <span aria-hidden className="mx-1 h-4 w-px bg-foreground/15" />
              <Clock vertical={false} short />
            </div>
          )}
          <span
            ref={tools}
            className={`flex shrink-0 items-center gap-0.5 ${!grown ? 'h-(--bar-h) pl-0.5 pr-1' : showing === 'launcher' ? 'absolute right-2 top-3 h-10' : 'absolute right-2.5 top-2.5 h-(--item-h)'}`}
          >
            {!grown && <SidebarToggles />}
            {/* Kept while grown, its toggle expanded, so the focus scope gives the keyboard back to it as the island shrinks. */}
            {controlCenter !== null && controls}
            <Status status={status} />
          </span>
        </div>
        </FocusScope.Root>
        </DismissableLayer.Root>
      </div>
    </>
  )
}
