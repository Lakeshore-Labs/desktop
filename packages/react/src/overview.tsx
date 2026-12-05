// The overview: every window of the shown workspace spread out at once, minimised ones too, each at
// its own proportions with its name under it, over the dimmed desktop; and every workspace in a strip
// along the top, its wallpaper and windows drawn small. A window picked comes to the front as the
// overview ends; a workspace picked has its windows spread instead; a window dragged onto another
// workspace moves there. Opened by a pinch, on a trackpad, a touch screen or inside an app's page, by
// a swipe up from the screen's bottom edge, or by two fingers up over the dock or the wallpaper;
// ended by the pinch out, two fingers down, Escape, a click on its empty space, or a pick. Each window
// places itself in it (window.tsx); this draws what is under and over them, and listens for the ways in.
import { rectOf, view } from './view.ts'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useStore } from 'zustand'
import { DismissableLayer, FocusScope } from 'radix-ui/internal'
import { entryOf, nameOf } from './listed.ts'
import { windowBox, spread, type Box, type Open, type Workspace } from './core/index.ts'
import { hue, Tile } from './tile.tsx'
import { enterOverview, exitOverview, jumpTo } from './animate.ts'
import { geometryOf, insetsFor, shellNamed, type Shell } from './shell.ts'
import { narrow, useDesktop, useViewport, type DesktopStore, keyAt, pageOf } from './store.ts'
import { follow, inGesture, KEYS } from './window.tsx'
import { drawn } from './wallpaper.ts'

const STRIP = 16 // px between the workspaces' pictures
const LABEL = 26 // px under a window for its name
const GAP = 20 // px between windows
const EDGE = 8 // px from the screen's bottom where a swipe up begins
const none: Workspace[] = []

/** Where a window of `ws` stands as it draws itself: in its shell's arrangement or fitted, in the area its shell's chrome leaves. */
function boxOf(ws: Workspace, shell: Shell, o: Open): Box {
  const g = geometryOf(shell)
  return windowBox(ws, o, g.area, g.gap, g.automatic)
}

/** Each workspace's picture along the top, under the chrome's `top`: the screen's proportions, 13% of
 * its height or smaller so all fit, STRIP apart, centred. */
function stripOf(count: number, top: number): Box[] {
  const ratio = view.w / view.h
  const h = Math.min(view.h * 0.13, (view.w - 64 - STRIP * (count - 1)) / count / ratio),
    w = h * ratio
  const left = (view.w - count * w - STRIP * (count - 1)) / 2
  return Array.from({ length: count }, (_, k) => ({
    x: Math.round(left + k * (w + STRIP)),
    y: top + 12,
    w: Math.round(w),
    h: Math.round(h),
  }))
}

const made = new WeakMap<Workspace, { key: string; tiles: Map<string, { box: Box; tile: Box }> }>()
/** Each window of `ws` where it stands and its place in the overview: the windows shown read as they
 * stand, in thirds of the screen from the top and each third from the left, then the minimised by depth;
 * spread under the strip of `count` workspaces and over the chrome's kept bottom. */
export function tilesOf(ws: Workspace, shell: Shell, count: number): Map<string, { box: Box; tile: Box }> {
  // Worked out again when anything it is placed by changes: the screen, the chrome's insets, the gap, the arranging.
  const key = `${count} ${JSON.stringify(geometryOf(shell))}`,
    was = made.get(ws)
  if (was?.key === key) return was.tiles
  const insets = insetsFor(shell),
    strip = stripOf(count, insets.top)[0]
  const top = strip.y + strip.h + 24,
    bottom = view.h - insets.bottom - 12
  const area = {
    top,
    bottom: view.h - bottom,
    left: insets.left + 32,
    width: view.w - insets.left - 64,
    height: bottom - top,
  }
  const windows = ws.open.filter((o) => o.mode === 'window').map((o) => ({ o, box: boxOf(ws, shell, o) }))
  const third = (b: Box) => Math.round((b.y + b.h / 2) / (view.h / 3))
  const order = [
    ...windows
      .filter((w) => !w.o.minimised)
      .sort((a, b) => third(a.box) - third(b.box) || a.box.x + a.box.w / 2 - (b.box.x + b.box.w / 2)),
    ...windows.filter((w) => w.o.minimised),
  ]
  const boxes = spread(
    order.map((w) => w.box),
    area,
    GAP,
    LABEL,
  )
  const tiles = new Map(order.map((w, i) => [w.o.id, { box: w.box, tile: boxes[i] }]))
  made.set(ws, { key, tiles })
  return tiles
}

/** The overview opened, unless the desktop is the phone's or a window's gesture lasts; or ended. Whether it turned. */
export function turnOverview(store: DesktopStore, on: boolean): boolean {
  if ((on && (narrow() || inGesture())) || store.getState().overview === on) return false
  store.getState().setOverview(on)
  return true
}

/** The ways in besides the bar's button: F3, Mission Control's key, which opens and closes it; and a press on the screen's
 * bottom edge dragged up, as a swipe up opens Mission Control and GNOME's overview. A pinch and a wheel are the page's:
 * the browser's zoom and scroll, never a way in. On the phone there is no overview. */
export function useOverviewWays(store: DesktopStore): void {
  useEffect(() => {
    const on = new AbortController(),
      signal = on.signal
    const turn = (v: boolean) => turnOverview(store, v)
    // The desktop's own: on it; never a field, nor what a host draws beside it, nor the page itself with nothing focused,
    // as a desktop embedded in a host's page cannot tell that from the host's own text.
    const ours = (t: EventTarget | null) => {
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return false
      return t instanceof Node && !!view.el?.closest('[data-desktop]')?.contains(t)
    }
    // A press within EDGE px of the bottom, on whatever is there, dragged up 64 px more than sideways.
    // Past 6 px a shield takes the pointer, so a frame it crosses never does and the press clicks nothing.
    let swipe: { id: number; x: number; y: number; shield?: HTMLElement } | undefined
    const unswipe = () => {
      swipe?.shield?.remove()
      swipe = undefined
    }
    addEventListener(
      'pointerdown',
      (e) => {
        if (
          e.isPrimary &&
          e.button === 0 &&
          (e.clientY - view.y) >= view.h - EDGE &&
          !narrow() &&
          ours(e.target) &&
          !(e.target instanceof Element && e.target.closest('[data-app-icon]'))
        )
          swipe = { id: e.pointerId, x: (e.clientX - view.x), y: (e.clientY - view.y) }
      },
      { capture: true, signal },
    )
    addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== swipe?.id) return
        const up = swipe.y - (e.clientY - view.y)
        if (up > 6 && !swipe.shield)
          swipe.shield = view.el!.appendChild(
            Object.assign(document.createElement('div'), {
              style: 'position:fixed;inset:0;z-index:70;touch-action:none',
            }),
          )
        if (up > 64 && up > Math.abs((e.clientX - view.x) - swipe.x)) {
          unswipe()
          turn(true)
        }
      },
      { capture: true, signal },
    )
    for (const type of ['pointerup', 'pointercancel'])
      addEventListener(
        type,
        (e) => {
          if ((e as PointerEvent).pointerId === swipe?.id) unswipe()
        },
        { capture: true, signal },
      )
    signal.addEventListener('abort', unswipe)
    // F3, Mission Control's key, unless a field or an app's own page has the keyboard. Taken from the browser (its Find
    // Next) only when the overview turns.
    addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'F3' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented || !ours(e.target))
          return
        if (turn(!store.getState().overview)) e.preventDefault()
      },
      { signal },
    )
    return () => on.abort()
  }, [store])
}

// The window's place nearest `from`'s in the arrow's direction, as Mission Control and GNOME's overview move between
// windows: of those whose centre lies that way, the nearest, a step across costing twice a step along.
function nearest(box: HTMLElement, from: HTMLElement, [dx, dy]: [number, number]): HTMLElement | undefined {
  const centre = (e: HTMLElement) => {
    const r = e.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }
  const [x, y] = centre(from)
  let best: HTMLElement | undefined,
    cost = Infinity
  for (const t of box.querySelectorAll<HTMLElement>('[data-tile]')) {
    const [tx, ty] = centre(t),
      along = (tx - x) * dx + (ty - y) * dy,
      across = Math.abs((tx - x) * dy + (ty - y) * dx)
    if (t === from || along <= 0) continue
    if (along + 2 * across < cost) {
      cost = along + 2 * across
      best = t
    }
  }
  return best
}

/** What the overview draws for the shown workspace `n`: the scrim under the windows, and over them the
 * strip of workspaces and a button on each window's place, named, that picks it or drags it. */
export function Overview({ n }: { n: number }) {
  const { store, shells, listed, wallpaper } = useDesktop()
  const picture = drawn(wallpaper)
  // Read only while on, so a change to the document draws nothing here otherwise.
  const on = useStore(store, (s) => s.overview)
  const workspaces = useStore(store, (s) => (s.overview ? s.visible.workspaces : none))
  useViewport()
  const ws = workspaces[n] ?? { id: '', open: [], icons: [] }
  const shell = shellNamed(shells, useStore(store, (s) => s.doc.skin))
  const box = useRef<HTMLDivElement>(null)
  // The workspace a drag is over, by its key: what is lit is what a release delivers to.
  const [over, setOver] = useState<string>(),
    [held, setHeld] = useState<string>()

  if (!on) return null
  const tiles = tilesOf(ws, shell, workspaces.length),
    strip = stripOf(workspaces.length, insetsFor(shell).top)
  const pick = (o: Open) => {
    store.getState().dispatch(keyAt(store.getState(), n), { type: 'focus', id: o.id })
    turnOverview(store, false)
  }
  const front = ws.open.findLast((o) => o.mode === 'window' && !o.minimised)

  // Pressed and dragged: the window follows the pointer at its place's scale, held over the others, the
  // workspace under it marked; let go on another, it shrinks into its picture and moves there; anywhere
  // else, or by Escape, back to its place. A press that never moves is a click, which picks it, as a
  // click on its name does.
  const press = (o: Open, at: { box: Box; tile: Box }) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    const el = document.querySelector<HTMLElement>(`[data-shown] [data-window-id="${CSS.escape(o.id)}"]`),
      id = e.pointerId,
      x = (e.clientX - view.x),
      y = (e.clientY - view.y)
    if (!el) return
    const done = new AbortController(),
      signal = done.signal
    // The workspace the window is dragged from, by its key as the drag began.
    const fromKey = keyAt(store.getState(), n)
    let moved = false,
      // The workspace hovered, by the key its picture under the pointer carries: one gone by the release takes nothing.
      targetKey: string | undefined
    const end = (toKey?: string) => {
      done.abort()
      setOver(undefined)
      setHeld(undefined)
      delete el.dataset.held
      if (!moved) return
      // The click that follows the release is the drag's, not a pick.
      const swallow = (c: MouseEvent) => {
        c.preventDefault()
        c.stopPropagation()
      }
      addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', swallow, { capture: true }))
      if (toKey === undefined || toKey === fromKey) return enterOverview(el, at.box, at.tile)
      const r = rectOf(document.querySelector(`[data-workspace-key="${CSS.escape(toKey)}"]`))
      // The move, once the window has shrunk into the picture, goes between the two workspaces by their keys, wherever
      // they are by then. Back to its place when the move changed nothing.
      exitOverview(el, at.box, r).then(() => {
        store.getState().moveToWorkspace(fromKey, toKey, { id: o.id })
        const s = store.getState()
        if (s.visible.workspaces[pageOf(s, fromKey)]?.open.some((x) => x.id === o.id)) enterOverview(el, at.box, at.tile)
      })
    }
    follow(e.currentTarget, id, signal, {
      move(p) {
        if (!moved && Math.abs((p.clientX - view.x) - x) + Math.abs((p.clientY - view.y) - y) < 4) return
        if (!moved) {
          setHeld(o.id)
          el.dataset.held = ''
        }
        moved = true
        jumpTo(el, { ...at.box, x: at.tile.x + (p.clientX - view.x) - x, y: at.tile.y + (p.clientY - view.y) - y })
        // The picture under the pointer, beneath the window held over it.
        const picture = document
          .elementsFromPoint(p.clientX, p.clientY)
          .map((e) => e.closest<HTMLElement>('[data-workspace-key]'))
          .find(Boolean)
        const key = picture?.dataset.workspaceKey
        if (key !== targetKey) {
          targetKey = key
          setOver(key !== fromKey ? key : undefined)
        }
      },
      up: () => end(targetKey),
      cancel: () => end(),
    })
  }

  // Positioned with no stacking of its own, so the scrim and the pictures stand under the windows (a
  // window dragged onto a picture shows over it) and the buttons on the windows over them, under the chrome.
  return (
    <>
      <div
        aria-hidden
        data-scrim
        className="fixed inset-0 bg-black/30"
        style={{ zIndex: 0 }}
        onClick={() => turnOverview(store, false)}
      />
      {/* A modal dialog's keyboard (Radix): kept in it while open, starting on the front window's place, given back to what
          had it as it ends; Escape ends it. A press outside it, on the scrim, ends it too; one on a window is its own. */}
      <DismissableLayer.Root
        asChild
        onEscapeKeyDown={() => turnOverview(store, false)}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
      <FocusScope.Root
        asChild
        trapped
        loop
        onMountAutoFocus={(e) => {
          const front = box.current?.querySelector<HTMLElement>('[data-front-tile]')
          if (front) {
            e.preventDefault()
            front.focus()
          }
        }}
      >
      <div
        ref={box}
        data-overview
        role="dialog"
        aria-modal="true"
        aria-label="Overview"
        className="pointer-events-none absolute inset-0"
        // The arrow keys move between the windows' places, as in Mission Control and GNOME's overview.
        onKeyDown={(e) => {
          const step = KEYS[e.key],
            at = e.target
          if (!step || !box.current || !(at instanceof HTMLElement) || at.dataset.tile === undefined) return
          e.preventDefault()
          nearest(box.current, at, step)?.focus()
        }}
      >
        {workspaces.map((w, k) => {
          const b = strip[k],
            scale = b.w / view.w
          return (
            <button
              key={w.id}
              type="button"
              data-workspace-picture={k}
              data-workspace-key={w.id}
              aria-label={w.name ?? `Workspace ${k + 1}`}
              aria-current={k === n ? 'true' : undefined}
              onClick={() => store.getState().show(k)}
              className={`pointer-events-auto absolute overflow-hidden rounded-[10px] shadow-lg transition-shadow focus-visible:outline-none focus-visible:ring-3 ${over === w.id ? 'ring-3 ring-primary' : k === n ? 'ring-2 ring-white/90' : 'ring-1 ring-white/25 hover:ring-white/60'}`}
              style={{ left: b.x, top: b.y, width: b.w, height: b.h, zIndex: 0 }}
            >
              <span
                aria-hidden
                data-picture
                className={`absolute left-0 top-0 ${picture.className}`}
                style={{ ...picture.style, width: view.w, height: view.h, transform: `scale(${scale})`, transformOrigin: '0 0' }}
              >
                {w.open
                  .filter((o) => o.mode === 'window' && !o.minimised)
                  .map((o) => {
                    const at = boxOf(w, shell, o),
                      entry = entryOf(listed, o),
                      name = nameOf(listed, o)
                    return (
                      <span
                        key={o.id}
                        className="absolute flex items-center justify-center rounded-[28px] border-[6px] border-white/25 bg-background/75"
                        style={{
                          left: at.x,
                          top: at.y,
                          width: at.w,
                          height: at.h,
                          boxShadow: `inset 0 18px 0 color-mix(in oklab, ${entry?.color ?? `hsl(${hue(name)} 70% 55%)`} 50%, transparent)`,
                        }}
                      >
                        <Tile {...entry} name={name} tile={o.item.icon ?? entry?.tile} size="size-40" />
                      </span>
                    )
                  })}
              </span>
            </button>
          )
        })}
        {[...tiles].map(([id, at]) => {
          const o = ws.open.find((o) => o.id === id)!,
            name = o.title || nameOf(listed, o),
            t = at.tile
          return (
            <div key={id}>
              <button
                type="button"
                aria-label={o.minimised ? `${name}, minimised` : name}
                data-front-tile={o === front ? '' : undefined}
                data-tile={id}
                onPointerDown={press(o, at)}
                onClick={() => pick(o)}
                className="pointer-events-auto absolute touch-none rounded-[12px] outline-none ring-primary/80 transition-shadow hover:ring-3 focus-visible:ring-3"
                style={{ left: t.x, top: t.y, width: t.w, height: t.h, zIndex: 39 }}
              />
              {held !== id && (
                <span
                  aria-hidden
                  onClick={() => pick(o)}
                  className="glass pointer-events-auto absolute max-w-60 -translate-x-1/2 cursor-default truncate rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-foreground"
                  style={{ left: t.x + t.w / 2, top: t.y + t.h + 6, zIndex: 39 }}
                >
                  {name}
                  {o.minimised && <span className="font-normal text-muted-foreground"> · minimised</span>}
                </span>
              )}
            </div>
          )
        })}
      </div>
      </FocusScope.Root>
      </DismissableLayer.Root>
    </>
  )
}
