// Home's one drag layer, for mouse and touch alike: an app's icon from Home, the dock or the launcher, and in edit mode a
// card. What is dragged is drawn in an overlay under the pointer; held at the screen's side the next page is shown and the
// drag goes on there, as a home screen turns its pages (iOS). Only a completed drop changes the document. The source
// stays mounted through a touch drag: touch events go to the element a touch began on (as dnd-kit's TouchSensor keeps).
import { rectOf, view } from './view.ts'
import { createContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from 'zustand'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu.tsx'
import { normalize, type Icon as DockIcon, type OldIcon as Icon, type Item, type Open } from './core/index.ts'
import { sameIcon, type Of } from './core/workspace.ts'
import { sameThing } from './core/home.ts'
import { entryOf, isApp, nameOf, ofIcon, type Entry } from './listed.ts'
import { edgeHold } from './row.tsx'
import { useDesktop, useNarrow, keyAt, pageOf } from './store.ts'
import { shellNamed } from './shell.ts'
import { WindowCommands } from './windows.tsx'
import { Tile } from './tile.tsx'

type Rect = { x: number; y: number; width: number; height: number }
/** Where a drop goes, and its commit: into the workspace of the key given (where it was moved), else the grid's own.
 * The commit says whether what was dropped moved: another icon placed meanwhile is not the drop. */
type HomeDrop = { box: Rect; commit(at?: string): boolean }
/** Where an item dropped on Home goes: as the icon of its id where it is one, else of its entry and address; or a card,
 * at its size. */
export type HomeGrid = (
  x: number,
  y: number,
  of: (Of & { id?: string }) | { card: Open; dx: number; dy: number },
) => HomeDrop | undefined
export const HomeContext = createContext<
  { drawer: boolean; apps(v: boolean): void; grid: RefObject<HomeGrid | undefined>; dragging: boolean } | undefined
>(undefined)
// What a press took up: an app, and the icon pressed where it was one on Home; or, in edit mode, a card. `name` says it.
type Picked = {
  app?: Entry
  icon?: Icon
  docked?: DockIcon
  entry?: string
  card?: Open
  name: string
  item: Item
  source?: string
  key: string
  opener: HTMLElement
}
type Menu = Picked & { app: Entry; box: Rect }

export function Home({ children }: { children: ReactNode }) {
  const { store, listed, shells, shell } = useDesktop(),
    narrow = useNarrow()
  const [drawer, apps] = useState(false),
    [menu, setMenu] = useState<Menu>(),
    [notice, announce] = useState('')
  // An app's menu is of the entries it was opened over: when the host's entries change, it closes, and stays closed.
  const [menuOver, setMenuOver] = useState(listed)
  if (menuOver !== listed) {
    setMenuOver(listed)
    setMenu(undefined)
  }
  // What is drawn while dragged: the app's tile, or a card's outline at its size, at the pointer less where it was taken.
  const [visual, draw] = useState<{ tile: Omit<Parameters<typeof Tile>[0], 'size'>; x: number; y: number; dx: number; dy: number; size?: Rect; target?: Rect }>()
  const grid = useRef<HomeGrid>(undefined)
  useEffect(() => {
    apps(false)
  }, [narrow])
  useEffect(() => {
    let press:
      | (Picked & { id: number; x: number; y: number; dx: number; dy: number; size?: Rect; armed: boolean; touch: boolean })
      | undefined
    let timer: ReturnType<typeof setTimeout> | undefined,
      edge: ReturnType<typeof edgeHold> | undefined,
      blockClick = false,
      moving = false
    let frame = 0,
      last = { x: 0, y: 0 }
    const pick = (target: EventTarget | null): Picked | undefined => {
      const s = store.getState()
      if (s.full || !(target instanceof Element)) return
      // A card is taken up in edit mode by its body, not its remove button, its address field or its resize handle, which
      // is the grid's. A card has no menu: the menu's callers ask for an app.
      const held =
        s.editing && !target.closest('[data-remove],input,.react-resizable-handle')
          ? target.closest<HTMLElement>('[data-card-id]')
          : null
      if (held) {
        const card = s.visible.workspaces[s.shown]?.open.find((o) => o.id === held.dataset.cardId && o.mode === 'card')
        return card && { card, name: nameOf(listed, card), item: card.item, key: keyAt(s, s.shown), opener: held }
      }
      // An app's entry from the dock or the launcher; or any icon on Home, an app's or a bookmark of none, as a home
      // screen moves every icon.
      const opener = target.closest<HTMLElement>('[data-app-icon], [data-home-icon]')
      if (!opener) return
      const n = s.shown,
        source = opener.dataset.appSource
      // The icon pressed, by its id; from the dock or the launcher, the entry's own address.
      const icon = source === 'home' ? s.visible.workspaces[n]?.icons.find((i) => i.id === opener.dataset.iconId) : undefined
      const docked = source === 'dock' ? s.visible.dock?.find((i) => i.id === opener.dataset.iconId) : undefined
      const app = listed.find((l) => l.id === opener.dataset.appIcon)
      const of = icon ?? (docked ? ofIcon(listed, docked) : app && { entry: app.id, item: { address: app.address } })
      if (!of) return
      return { app: entryOf(listed, of), icon, docked, name: nameOf(listed, of), item: of.item, entry: of.entry, source, key: keyAt(s, n), opener }
    }
    const target = (x: number, y: number, p: Picked & { dx: number; dy: number }): HomeDrop | undefined => {
      // Only where Home shows at that point: a window over it, or anything else drawn there, takes no drop.
      const over = document.elementFromPoint(x + view.x, y + view.y)
      if (over?.closest('[data-window]')) return
      if (p.card) {
        // A card goes on the page shown, at its size, its corner where the outline's is: moved there from its own first
        // where that is another.
        const card = p.card,
          drop = grid.current?.(x, y, { card, dx: p.dx, dy: p.dy })
        return (
          drop && {
            ...drop,
            commit() {
              const s = store.getState(),
                here = keyAt(s, s.shown)
              if (p.key === here) return drop.commit()
              const there = s.moveToWorkspace(p.key, here, { id: card.id })
              return !!there && drop.commit(there.workspace)
            },
          }
        )
      }
      const app = p.app
      const s = store.getState(),
        canPin = narrow || shellNamed(shells, s.doc.skin).layout.list === 'pinned'
      const dock = canPin ? document.querySelector<HTMLElement>('[data-app-dock]') : null,
        r = rectOf(dock)
      if (r && x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12) {
        const vertical = dock!.dataset.appDock === 'vertical',
          axis = vertical ? y : x
        // The app itself, from the launcher or its own icon on Home, else a file or a link.
        const own = !!app && normalize(p.item.address) === normalize(app.address)
        const thing: Omit<DockIcon, 'id'> = own ? { kind: 'icon', entry: app.id } : { kind: 'icon', item: p.item, ...(p.entry !== undefined && { entry: p.entry }) }
        const held = p.docked ?? s.visible.dock?.find((i) => sameThing(i, thing))
        const pins = [...dock!.querySelectorAll<HTMLElement>('[data-icon-id]')]
          .filter(
            (e) => e.getClientRects().length && e.dataset.iconId !== held?.id,
          )
        const before = pins.find((e) => {
          const b = rectOf(e)
          return axis < (vertical ? b.y + b.height / 2 : b.x + b.width / 2)
        })
        const next = rectOf(before),
          last = rectOf(pins.at(-1))
        const at = Math.max(
          (vertical ? r.top : r.left) + 5,
          Math.min(
            (vertical ? r.bottom : r.right) - 5,
            (next
              ? vertical
                ? next.top
                : next.left
              : last
                ? (vertical ? last.bottom : last.right) + 10
                : (vertical ? r.top : r.left) + 12) - 6,
          ),
        )
        const box = vertical
          ? { x: r.left + 4, y: at, width: Math.max(4, r.width - 8), height: 4 }
          : { x: at, y: r.top + 4, width: 4, height: Math.max(4, r.height - 8) }
        return {
          box,
          commit() {
            const s = store.getState()
            // An icon dragged that has gone since pins nothing: the drag was of it.
            if (p.icon && !s.visible.workspaces.find((w) => w.id === p.key)?.icons.some((i) => i.id === p.icon!.id))
              return false
            const at = { before: before?.dataset.iconId }
            const here = s.visible.dock?.find((i) => (p.docked ? i.id === p.docked.id : sameThing(i, thing)))
            // Taken out of the dock since: nothing comes back.
            if (p.docked && !here) return false
            const put = here
              ? s.home({ type: 'move', id: here.id, to: { dock: true }, at })
              : s.home({ type: 'add', to: { dock: true }, at, thing })
            // What it leaves (its Home icon) goes only once it is in the dock, as the store has it: one refused takes
            // nothing away.
            if (!here && !put) return false
            // On a phone an icon moves into the dock, as on iOS; on a desktop the dock keeps a reference to an app and its icon
            // stays, as the macOS Dock does. A file or a link is always moved.
            const left = p.icon && (narrow || !own) && s.dispatch(p.key, { type: 'removeIcon', id: p.icon.id })
            return !!put || !!left
          },
        }
      }
      // The icon dropped: the one pressed, else one of the app's own address.
      const of = p.icon ?? { item: p.item, entry: p.entry }
      const drop = grid.current?.(x, y, of)
      if (!drop) return
      return {
        ...drop,
        commit() {
          const s = store.getState(),
            here = keyAt(s, s.shown)
          // An icon from another workspace is moved here, then placed where it went; one that could not go stays. A
          // dock's app placed on Home leaves the dock it came from.
          let moved = false
          if (p.icon && p.key !== here) {
            const there = s.moveToWorkspace(p.key, here, { icon: p.icon.id })
            if (there) moved = drop.commit(there.workspace)
          } else moved = drop.commit()
          if (moved && p.docked) s.home({ type: 'remove', id: p.docked.id })
          return moved
        },
      }
    }
    const clear = () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      edge?.stop()
      edge = undefined
      if (press) {
        delete press.opener.dataset.held
        if (document.body.hasPointerCapture(press.id)) document.body.releasePointerCapture(press.id)
      }
      press = undefined
      moving = false
      draw(undefined)
    }
    const focusHome = () =>
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[data-app-launcher]')?.focus({ preventScroll: true }),
      )
    const paint = () => {
      if (!press || !moving) return
      // As its icon is drawn: a file under its own name, on its app's artwork.
      const tile = { ...press.app, name: press.name, tile: press.item.icon ?? press.app?.tile }
      const next = { tile, ...last, dx: press.dx, dy: press.dy, size: press.size, target: target(last.x, last.y, press)?.box }
      const at = (v?: { x: number; y: number; target?: Rect }) => JSON.stringify([v?.x, v?.y, v?.target])
      draw((was) => (at(was) === at(next) ? was : next))
    }
    // Each frame while held: at the screen's side, the next page after a hold, as a home screen flips its pages (iOS).
    const tick = () => {
      if (!moving) return
      edge?.at(last.x)
      paint()
      frame = requestAnimationFrame(tick)
    }
    const down = (e: PointerEvent) => {
      if (press && e.pointerId !== press.id) {
        clear()
        return
      }
      blockClick = false
      if (!e.isPrimary || e.button !== 0) return
      const p = pick(e.target)
      if (!p) return
      // Where in it it was taken: a card's outline stays under the pointer as it was; an icon's tile is centred.
      const r = rectOf(p.opener)
      press = {
        ...p,
        id: e.pointerId,
        x: e.clientX - view.x,
        y: e.clientY - view.y,
        dx: p.card ? e.clientX - view.x - r.x : 30,
        dy: p.card ? e.clientY - view.y - r.y : 42,
        ...(p.card && { size: r }),
        armed: e.pointerType !== 'touch',
        touch: e.pointerType === 'touch',
      }
      if (!press.touch) return
      timer = setTimeout(
        () => {
          if (!press) return
          press.armed = true
          press.opener.dataset.held = ''
          document.body.setPointerCapture(press.id)
          navigator.vibrate?.(10)
        },
        store.getState().editing && p.source !== 'drawer' ? 0 : 450,
      )
    }
    const move = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return
      const at = { x: e.clientX - view.x, y: e.clientY - view.y },
        distance = Math.hypot(at.x - press.x, at.y - press.y)
      if (!press.armed) {
        if (distance > 10) clear()
        return
      }
      if (!moving && distance < 8) return
      e.preventDefault()
      last = at
      if (!moving) {
        press.opener.dataset.held = ''
        document.body.setPointerCapture(press.id)
        moving = true
        // A held touch is the home screen's edit mode, as on iOS; a mouse drag moves the icon and nothing else.
        if (press.touch) store.getState().setEditing(true)
        const armEdgeHold = () => {
          const s = store.getState()
          edge = edgeHold(store, keyAt(s, s.shown), (to) => {
            store.getState().show(pageOf(store.getState(), to))
            armEdgeHold()
            paint()
          })
        }
        armEdgeHold()
        frame = requestAnimationFrame(tick)
      }
      paint()
    }
    const up = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return
      const p = press,
        dragged = moving
      if (dragged || (p.touch && p.armed)) {
        blockClick = true
        e.preventDefault()
      }
      if (dragged) {
        // Said as it is: placed where what was dropped moved, else nothing did.
        const drop = target(e.clientX - view.x, e.clientY - view.y, p)
        announce(drop?.commit() ? `${p.name} placed` : 'Move cancelled')
      } else if (p.touch && p.armed && p.app) {
        // A long press without a drag shows the icon's menu, as on iOS; edit mode comes from a drag or from Edit Home.
        setMenu({ ...p, app: p.app, box: rectOf(p.opener) })
      }
      clear()
      if (dragged) {
        apps(false)
        focusHome()
      }
    }
    const cancel = () => {
      if (press?.armed) blockClick = true
      if (moving) apps(false)
      clear()
    }
    const touch = (e: TouchEvent) => {
      if (press?.armed && e.cancelable) e.preventDefault()
    }
    const click = (e: MouseEvent) => {
      if (blockClick && e.detail) {
        blockClick = false
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    const context = (e: MouseEvent) => {
      const p = pick(e.target)
      if (!p?.app) return
      e.preventDefault()
      if (press) return // a held touch has its own release; never interrupt a drag
      setMenu({ ...p, app: p.app, box: rectOf(p.opener) })
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && press) {
        e.preventDefault()
        e.stopImmediatePropagation()
        cancel()
        focusHome()
      } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        const p = pick(e.target)
        if (p?.app) {
          e.preventDefault()
          setMenu({ ...p, app: p.app, box: rectOf(p.opener) })
        }
      }
    }
    const events = {
      pointerdown: down,
      pointermove: move,
      pointerup: up,
      pointercancel: cancel,
      click,
      contextmenu: context,
      keydown: key,
    }
    const stop = new AbortController(),
      signal = stop.signal
    for (const [name, fn] of Object.entries(events)) document.addEventListener(name, fn as EventListener, { capture: true, signal })
    document.addEventListener('touchmove', touch, { passive: false, capture: true, signal })
    addEventListener('blur', cancel, { signal })
    return () => {
      clear()
      stop.abort()
    }
  }, [narrow, store, listed, shells])
  // The menu's workspace, by its key as the menu opened, wherever it is now; and the icon the menu is of: the one
  // pressed, by its id; from the dock or the launcher, the app's own on Home.
  const menuWs = useStore(store, (s) => (menu ? s.visible.workspaces.find((w) => w.id === menu.key) : undefined))
  const placed =
    menu &&
    (menu.icon
      ? menuWs?.icons.find((i) => i.id === menu.icon!.id)
      : menuWs?.icons.find((i) => sameIcon(i, { item: menu.item, entry: menu.app.id }))),
    // Its icon in the dock: the one pressed there, else the app's own.
    pinned = useStore(store, (s) => menu && s.visible.dock?.find((i) => (menu.docked ? i.id === menu.docked.id : isApp(i) && i.entry === menu.app.id)))
  const dragging = !!visual
  const context = useMemo(() => ({ drawer, apps, grid, dragging }), [drawer, dragging])
  return (
    <HomeContext value={context}>
      {children}
      <p role="status" className="sr-only">
        {notice}
      </p>
      {visual &&
        createPortal(
          <div aria-hidden data-app-drag className="app-drag">
            {visual.target && (
              <div
                data-app-drop
                className="app-drop"
                style={{
                  left: visual.target.x,
                  top: visual.target.y,
                  width: visual.target.width,
                  height: visual.target.height,
                }}
              />
            )}
            {visual.size ? (
              <div
                className="app-drag-card glass rounded-(--card-r)"
                style={{ width: visual.size.width, height: visual.size.height, transform: `translate(${visual.x - visual.dx}px, ${visual.y - visual.dy}px)` }}
              />
            ) : (
              <div className="app-drag-icon" style={{ transform: `translate(${visual.x - visual.dx}px, ${visual.y - visual.dy}px)` }}>
                <Tile {...visual.tile} size="size-[60px]" />
              </div>
            )}
          </div>,
          view.el!,
        )}
      {menu && (
        <DropdownMenu
          open
          onOpenChange={() => setMenu(undefined)}
        >
          <DropdownMenuTrigger
            aria-label={`${menu.app.name} options`}
            style={{
              position: 'fixed',
              left: menu.box.x,
              top: menu.box.y,
              width: menu.box.width,
              height: menu.box.height,
              opacity: 0,
              pointerEvents: 'none',
            }}
          />
          <DropdownMenuContent
            className="w-72"
            align="start"
            sideOffset={6}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              menu.opener.focus({ preventScroll: true })
              if (document.activeElement !== menu.opener) document.querySelector<HTMLElement>('[data-app-launcher]')?.focus({ preventScroll: true })
            }}
          >
            <DropdownMenuLabel>{menu.app.name}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <WindowCommands of={{ item: menu.item, entry: menu.app.id }} workspace={menu.key} finish={() => setMenu(undefined)} />
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                const s = store.getState()
                // Said only where the document changed: an add that found one there already adds nothing.
                const was = s.doc
                if (placed) s.dispatch(menu.key, { type: 'removeIcon', id: placed.id })
                else s.dispatch(menu.key, { type: 'addIcon', item: menu.item, entry: menu.app.id })
                if (store.getState().doc !== was) announce(`${menu.app.name} ${placed ? 'removed from' : 'added to'} Home`)
              }}
            >
              {placed ? 'Remove from Home' : 'Add to Home'}
            </DropdownMenuItem>
            {(narrow || shell.layout.list === 'pinned') && (
              <DropdownMenuItem
                onSelect={() => {
                  const s = store.getState()
                  if (s.home(pinned ? { type: 'remove', id: pinned.id } : { type: 'add', to: { dock: true }, thing: { kind: 'icon', entry: menu.app.id } }))
                    announce(`${menu.app.name} ${pinned ? 'removed from' : 'added to'} Dock`)
                }}
              >
                {pinned ? 'Remove from Dock' : 'Add to Dock'}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </HomeContext>
  )
}
