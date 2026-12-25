// Home's one drag layer, for mouse and touch alike: an app's icon from Home, the dock or the launcher, and in edit mode a
// card. What is dragged is drawn in an overlay under the pointer; held at the screen's side the next page is shown and the
// drag goes on there, as a home screen turns its pages (iOS). Only a completed drop changes the document. The source
// stays mounted through a touch drag: touch events go to the element a touch began on (as dnd-kit's TouchSensor keeps).
import { rectOf, view } from './view.ts'
import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from 'zustand'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from './ui/dropdown-menu.tsx'
import { GRID, type Card, type DockThing, type Folder, type HomeThing, type Icon, type Item } from './core/index.ts'
import { findThing, standsIn } from './core/home.ts'
import { entryOf, isApp, isThing, nameOf, ofIcon, iconTile, type Entry } from './listed.ts'
import { edgeHold } from './row.tsx'
import { useDesktop, useNarrow, keyAt, pageOf, selectedThings } from './store.ts'
import { groupOnto, removeAll } from './selection.ts'
import { front } from './core/workspace.ts'
import { shellNamed } from './shell.ts'
import { focusFolder, OpenFolder } from './folder.tsx'
import { IconMenu } from './icon-menu.tsx'
import { HomeMenu } from './home-menu.tsx'
import { AppPicker } from './arrange.tsx'
import { Tile } from './tile.tsx'
import { animate } from 'motion'
import { reduced } from './animate.ts'

type Rect = { x: number; y: number; width: number; height: number }
/** Where a drop goes, and its commit, which gives the ids of what stands there then (what was dropped, the one held first, or
 * the folder it went into), and none where nothing moved: another icon placed meanwhile is not the drop. */
type HomeDrop = {
  box: Rect
  /** Where each of those held with it goes, on the grid. */
  rest?: Rect[]
  commit(): string[] | undefined
  /** What it would put together with what is dropped: said as it is done. */
  group?: string
}
/** Where what is dropped on Home goes: the icon of its id, here or anywhere, else one of its entry, address and shortcut, with
 * the others held (`rest`), each as far from it as it was; or a card, at its size. */
export type HomeGrid = (
  x: number,
  y: number,
  of: { id?: string; entry?: string; item?: Item; shortcut?: string; rest?: { id: string; dx: number; dy: number }[] } | { card: Card; dx: number; dy: number },
) => HomeDrop | undefined
export const HomeContext = createContext<
  | {
      drawer: boolean
      apps(v: boolean): void
      grid: RefObject<HomeGrid | undefined>
      dragging: boolean
      /** Opens the folder of an id, its name to be written where `naming`; of none, closes the one open. */
      openFolder(id?: string, naming?: boolean): void
      announce(says: string): void
      /** Opens the picker of a card to add. */
      addCard(): void
    }
  | undefined
>(undefined)
// What a press took up: an icon or a folder of Home, the dock or a folder (`thing`), and what an icon is of (`of`), which is
// all an app of the launcher has; or, in edit mode, a card. `name` says it, `app` is its entry.
type Picked = {
  app?: Entry
  thing?: Icon | Folder
  of?: Omit<Icon, 'id'>
  card?: Card
  name: string
  item: Item
  source?: string
  key: string
  opener: HTMLElement
}
type Menu = Picked & { box: Rect; several?: DockThing[] }
/** Another icon selected with the one held, and how far its tile is from that one's. */
type Along = Picked & { thing: DockThing; dx: number; dy: number }
type TileProps = Omit<Parameters<typeof Tile>[0], 'size'>
type Size = { width: number; height: number }
const TILE = 60 // px, a dragged icon's tile where what was pressed draws none of a tile's size

export function Home({ children }: { children: ReactNode }) {
  const { store, listed, shells, folder: folders, iconMenu: MenuItems = IconMenu, homeMenu: SpotItems = HomeMenu } = useDesktop(),
    narrow = useNarrow()
  const [drawer, apps] = useState(false),
    [menu, setMenu] = useState<Menu>(),
    [notice, announce] = useState(''),
    // Where Home itself was asked for its menu, and what had the focus then; and whether a card is being picked.
    [spot, setSpot] = useState<{ x: number; y: number; key: string; was: Element | null }>(),
    [adding, setAdding] = useState(false)
  // An app's menu is of the entries it was opened over: when the host's entries change, it closes, and stays closed.
  const [menuOver, setMenuOver] = useState(listed)
  if (menuOver !== listed) {
    setMenuOver(listed)
    setMenu(undefined)
  }
  // What is drawn while dragged: the app's tile, or a card's outline, at its size and at the pointer less where it was
  // taken; and, let go, while it settles into its place (`landing`), when it is dragged no more.
  const [visual, draw] = useState<{ tile?: TileProps; rest?: { tile: TileProps; dx: number; dy: number }[]; others?: Rect[]; x: number; y: number; dx: number; dy: number; size: Size; target?: Rect; group?: boolean; landing?: boolean }>()
  const copy = useRef<HTMLDivElement>(null)
  // The band drawn over Home, which selects the icons it touches.
  const [banded, drawBand] = useState<Rect>()
  const grid = useRef<HomeGrid>(undefined)
  // The open folder; and whether an icon taken out of it is being dragged over Home, which hides it until the drag ends.
  const [opened, setOpened] = useState<{ id: string; naming?: boolean }>(),
    [out, setOut] = useState(false)
  const openFolder = useCallback((id?: string, naming?: boolean) => setOpened(id === undefined ? undefined : { id, naming }), []),
    closeFolder = useCallback(() => setOpened(undefined), []),
    addCard = useCallback(() => setAdding(true), [])
  const shownKey = useStore(store, (s) => keyAt(s, s.shown)),
    covered = useStore(store, (s) => s.overview || !!s.full)
  const asks = SpotItems !== null
  useEffect(() => {
    apps(false)
  }, [narrow])
  // Another page, the overview or an app full screen closes it; not a page turned while its icon is dragged.
  const taken = useRef(false)
  useEffect(() => {
    if (!taken.current) setOpened(undefined)
    setSpot(undefined)
    setAdding(false)
  }, [narrow, shownKey, covered])
  useEffect(() => {
    let press:
      | (Picked & { id: number; x: number; y: number; dx: number; dy: number; size: Size; armed: boolean; touch: boolean; rest?: Along[] })
      | undefined
    let band: { id: number; x: number; y: number; was: readonly string[]; on: boolean } | undefined,
      // Where the last press was, and the window in front then: with nothing in focus the keys are that place's, and a window
      // opened since has them.
      pressed: { on?: Element; front?: string } = {},
      keyed: EventTarget | null = null // what the last key went to
    let timer: ReturnType<typeof setTimeout> | undefined,
      edge: ReturnType<typeof edgeHold> | undefined,
      blockClick = false,
      moving = false
    let frame = 0,
      last = { x: 0, y: 0 },
      landing: (() => void) | undefined, // ends the settling of what was let go last
      outside = 0 // when what is held left the open folder it is dragged from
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
        const card = s.visible.workspaces[s.shown]?.home.find((t) => t.id === held.dataset.cardId)
        return card?.kind === 'card' ? { card, name: nameOf(listed, card), item: card.item, key: keyAt(s, s.shown), opener: held } : undefined
      }
      // An app's entry from the dock or the launcher; or any icon on Home, an app's or a bookmark of none, as a home
      // screen moves every icon.
      // A shortcut in an icon's menu: dragged out of it, an icon of its own.
      const offered = target.closest<HTMLElement>('[data-shortcut]')
      if (offered) {
        const of = { kind: 'icon' as const, entry: offered.dataset.shortcutOf, shortcut: offered.dataset.shortcut },
          is = ofIcon(listed, of)
        return is && { app: entryOf(listed, is), of, name: nameOf(listed, is), item: is.item, source: 'menu', key: keyAt(s, s.shown), opener: offered }
      }
      const opener = target.closest<HTMLElement>('[data-app-icon], [data-home-icon], [data-folder]')
      if (!opener || target.closest('[data-remove]')) return
      const n = s.shown,
        source = opener.dataset.appSource
      // What was pressed, by its id; from the launcher, or an open app the dock lists without an icon, the app itself.
      const id = opener.dataset.iconId,
        thing = id === undefined ? undefined : findThing(s.visible, id)?.thing,
        key = keyAt(s, n)
      if (thing?.kind === 'folder') return { thing, name: thing.name, item: { address: '' }, source, key, opener }
      if (thing?.kind === 'card' || (id !== undefined && !thing)) return
      const app = listed.find((l) => l.id === opener.dataset.appIcon)
      const is = thing ? ofIcon(listed, thing) : app && { entry: app.id, item: { address: app.address } }
      if (!is) return
      const { id: _, cells: __, ...own } = thing ?? { kind: 'icon' as const }
      const of: Omit<Icon, 'id'> = !thing || isApp(listed, thing) ? { kind: 'icon', entry: is.entry } : own
      return { app: entryOf(listed, is), thing, of, name: nameOf(listed, is), item: is.item, source, key, opener }
    }
    // What is dropped put together with what it is dropped on: the two in a new folder, or it in the folder there. None where
    // it is that itself, is in it already, or is no icon.
    const grouping = (p: Picked, onto: HomeThing | undefined, box: Rect, inDock: boolean, copy: boolean): HomeDrop | undefined => {
      const s = store.getState(),
        { of, thing } = p
      if (folders === null || !of || !onto || onto.kind === 'card' || onto.id === thing?.id) return
      const from = thing && standsIn(s.visible, thing.id)
      // The one like it that stands there already is the one put with it, where what is dropped is not of that place.
      const like =
        !thing || (inDock && from && !('dock' in from))
          ? (inDock ? s.visible.dock : s.visible.workspaces[s.shown]?.home)?.find((t) => isThing(listed, t, of))
          : undefined
      if (onto.kind === 'folder' && onto.icons.some((i) => i.id === thing?.id)) return
      if (onto.kind === 'icon' && isThing(listed, onto, of)) return
      const its = onto.kind === 'icon' ? ofIcon(listed, onto) : undefined
      return {
        box,
        group: onto.kind === 'folder' ? `${p.name} added to ${onto.name}` : `${p.name} grouped with ${its ? nameOf(listed, its) : ''}`,
        commit() {
          const s = store.getState(),
            was = s.doc
          if (thing && !findThing(s.visible, thing.id)) return
          const made = s.home({ type: 'group', icon: like?.id ?? (thing && !copy ? thing.id : of), onto: onto.id, name: shellNamed(shells, s.doc.skin).labels?.folder })
          const done = store.getState().doc !== was
          if (done && like && thing && !copy) s.home({ type: 'remove', id: thing.id })
          return done && made ? [made.id] : undefined
        },
      }
    }
    // An icon of the open folder, in another place in it.
    const reorder = (x: number, y: number, p: Picked, panel: HTMLElement): HomeDrop | undefined => {
      const { thing } = p,
        folder = findThing(store.getState().visible, panel.dataset.folderPanel!)?.thing
      if (!thing || folder?.kind !== 'folder' || !folder.icons.some((i) => i.id === thing.id)) return
      const others = [...panel.querySelectorAll<HTMLElement>('[data-icon-id]')].filter((e) => e.dataset.iconId !== thing.id)
      const before = others.find((e) => {
        const b = rectOf(e)
        return y < b.y || (y < b.y + b.height && x < b.x + b.width / 2)
      })
      const by = before ?? others.at(-1)
      if (!by) return
      const b = rectOf(by)
      return {
        box: { x: before ? b.x - 6 : b.x + b.width + 2, y: b.y, width: 4, height: Math.min(b.height, 60) },
        commit() {
          const moved = store.getState().home({ type: 'move', id: thing.id, to: { folder: folder.id }, at: { before: before?.dataset.iconId } })
          return moved && [moved.id]
        },
      }
    }
    const inside = (x: number, y: number, r: Rect) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height
    const panelOf = () => document.querySelector<HTMLElement>('[data-folder-panel]')
    const drawnOf = (id: string) =>
      [...document.querySelectorAll<HTMLElement>(`[data-app-source=home][data-icon-id="${CSS.escape(id)}"]`)].find((e) => e.getClientRects().length)
    const tileOf = (el: HTMLElement): Rect => rectOf(el.querySelector('[data-tile], .app-tile') ?? el)
    // The ring drawn round a tile.
    const around = (el: HTMLElement): Rect => {
      const { x, y, width, height } = tileOf(el)
      return { x: x - 6, y: y - 6, width: width + 12, height: height + 12 }
    }
    const called = (p: Picked & { rest?: Along[] }) => (p.rest?.length ? `${p.rest.length + 1} icons` : p.name)
    const target = (x: number, y: number, p: Picked & { dx: number; dy: number; rest?: Along[] }): HomeDrop | undefined => {
      // Only where Home shows at that point: a window over it, or anything else drawn there, takes no drop.
      const over = document.elementFromPoint(x + view.x, y + view.y)
      if (over?.closest('[data-window]')) return
      // Over the open folder, only that folder; and beside it nothing, until what is held there takes the drag out of it.
      const panel = panelOf()
      if (panel && !taken.current) return inside(x, y, rectOf(panel)) ? reorder(x, y, p, panel) : undefined
      // A card goes on the page shown, at its size, its corner where the outline's is.
      if (p.card) return grid.current?.(x, y, { card: p.card, dx: p.dx, dy: p.dy })
      const { thing, of, rest = [] } = p
      const s = store.getState(),
        from = thing && standsIn(s.visible, thing.id),
        docked = from && 'dock' in from ? thing : undefined,
        // On a phone an icon moves into the dock, as on iOS, and a file, a link or a folder always does; on a desktop the dock
        // keeps a reference to an app and its icon on Home stays, as the macOS Dock does.
        copy = !!thing && !docked && !narrow && thing.kind === 'icon' && isApp(listed, thing)
      const like = (things?: HomeThing[]) => of && things?.find((t) => isThing(listed, t, of))
      const canPin = narrow || shellNamed(shells, s.doc.skin).layout.list === 'pinned'
      const dock = canPin ? document.querySelector<HTMLElement>('[data-app-dock]') : null,
        r = rectOf(dock)
      if (r && x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12) {
        const vertical = dock!.dataset.appDock === 'vertical',
          axis = vertical ? y : x
        const held = docked ?? like(s.visible.dock),
          alike = rest.map((q) => s.visible.dock?.find((t) => q.of && isThing(listed, t, q.of))?.id)
        const pins = [...dock!.querySelectorAll<HTMLElement>('[data-icon-id]')]
          .filter(
            (e) => e.getClientRects().length && e.dataset.iconId !== held?.id && !alike.includes(e.dataset.iconId),
          )
        // In the middle half of an icon there, onto it.
        const onto = pins.find((e) => {
          const b = rectOf(e),
            size = vertical ? b.height : b.width
          return Math.abs(axis - ((vertical ? b.y : b.x) + size / 2)) <= size / 4
        })
        const group = onto && !rest.length && grouping(p, s.visible.dock?.find((t) => t.id === onto.dataset.iconId), around(onto), true, copy)
        if (group) return group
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
            // The dock's own, in another place; one there already of what was dropped, put there; else it moves, or the
            // dock keeps one of its own. One dragged that has gone since is not moved.
            const at = { before: before?.dataset.iconId },
              to = { dock: true } as const,
              was = s.doc
            const there = (docked && 'dock' in (findThing(s.visible, docked.id)?.in ?? {}) ? docked : undefined) ?? like(s.visible.dock)
            if (thing && !findThing(s.visible, thing.id)) return
            let id = there?.id
            if (there) {
              s.home({ type: 'move', id: there.id, to, at })
              if (thing && thing.id !== there.id && !copy) s.home({ type: 'remove', id: thing.id })
            } else if (thing && !copy) id = s.home({ type: 'move', id: thing.id, to, at })?.id
            else if (of) id = s.home({ type: 'add', to, at, thing: of })?.id
            // Those held with it after it, each as it would go alone.
            const ids = rest.map((q) => {
              const s = store.getState(),
                one = q.of && s.visible.dock?.find((t) => isThing(listed, t, q.of!))
              if (!findThing(s.visible, q.thing.id)) return
              if (!one && q.of && isApp(listed, q.of)) return s.home({ type: 'add', to, at, thing: q.of })?.id
              const id = s.home({ type: 'move', id: one?.id ?? q.thing.id, to, at })?.id
              if (one && !(q.of && isApp(listed, q.of))) s.home({ type: 'remove', id: q.thing.id })
              return id
            })
            return store.getState().doc !== was ? [id, ...ids].filter((i) => i !== undefined) : undefined
          },
        }
      }
      // On an icon or a folder of the page shown, near its middle: onto it. A home screen's reach (Launcher3): halfway between
      // the tile's half and the cell's.
      const here = s.visible.workspaces[s.shown]?.home
      const together = rest.map((q) => q.thing.id)
      if (grid.current && of && rest.every((q) => q.thing.kind === 'icon'))
        for (const t of here ?? []) {
          const el = t.kind !== 'card' && t.id !== thing?.id && !together.includes(t.id) && drawnOf(t.id)
          if (!el) continue
          const tile = tileOf(el),
            cell = rectOf(el)
          const reach = (tile.width / 2 + (Math.min(cell.width, cell.height) + GRID.gap) / 2) / 2
          if (Math.hypot(x - tile.x - tile.width / 2, y - tile.y - tile.height / 2) > reach) continue
          const group = grouping({ ...p, name: called(p) }, t, around(el), false, false)
          if (!group) continue
          return {
            ...group,
            commit() {
              const into = group.commit()
              if (into) groupOnto(store, together, into[0])
              return into
            },
          }
        }
      // What is dropped: the one pressed, from here, another page, the dock or a folder; from the launcher, one of the app.
      // One from the dock whose like is on this page already is that one, put there.
      const same = docked && like(here)
      const drop = grid.current?.(x, y, { ...of, id: same?.id ?? thing?.id, rest: rest.map((q) => ({ id: q.thing.id, dx: q.dx, dy: q.dy })) })
      if (!drop || !same) return drop
      return {
        ...drop,
        commit() {
          const moved = drop.commit()
          if (moved) store.getState().home({ type: 'remove', id: docked.id })
          return moved
        },
      }
    }
    // As its icon is drawn: a file under its own name, on its app's artwork; a card, as its outline.
    const pictured = (p: Picked): TileProps =>
      p.of?.shortcut === undefined ? { ...p.app, name: p.name, tile: p.item.icon ?? p.app?.tile } : iconTile(listed, p.of, { entry: p.of.entry, item: p.item })
    const drawn = (p: NonNullable<typeof press>) => ({
      dx: p.dx,
      dy: p.dy,
      size: p.size,
      tile: p.card ? undefined : pictured(p),
      rest: p.rest?.map((q) => ({ tile: pictured(q), dx: q.dx, dy: q.dy })),
    })
    // Where what is held would go: an icon by the middle of its tile as drawn, wherever in it it was taken; and by the pointer
    // where nothing takes it there and its middle is off the screen, or the pointer is on the dock or in the open folder. A card
    // by its corner.
    const over = (p: NonNullable<typeof press>, x: number, y: number) => {
      if (p.card) return target(x, y, p)
      const mx = x - p.dx + p.size.width / 2,
        my = y - p.dy + p.size.height / 2
      const on = [document.querySelector<HTMLElement>('[data-app-dock]'), panelOf()].some((e) => e && inside(x, y, rectOf(e)))
      return target(mx, my, p) ?? (on || !inside(mx, my, { x: 0, y: 0, width: view.w, height: view.h }) ? target(x, y, p) : undefined)
    }
    // Let go at x, y, what was dragged settles from there into its place: into the icon or the card of `id`, which stands there
    // at once, its tile shown when this gets to it; or into the folder it was put in. With no `id` it goes back to where it
    // was taken, but not into a launcher or a menu, which closes. Not under reduced motion.
    const settle = (p: NonNullable<typeof press>, x: number, y: number, ids?: string[], drop?: HomeDrop) => {
      const id = ids?.[0]
      if (reduced() || (id === undefined && (p.source === 'drawer' || p.source === 'menu'))) return
      const into = drop?.group !== undefined,
        // Those held with it settle with it, as they are held, but in the dock, where they are not.
        rigid = id === undefined || !!drop?.rest,
        shownOf = (id: string) => [...document.querySelectorAll<HTMLElement>(`[${p.card ? 'data-card-id' : 'data-icon-id'}="${CSS.escape(id)}"]`)].find((n) => n.getClientRects().length)
      const others = new Set<HTMLElement>()
      let place: HTMLElement | undefined,
        motion: ReturnType<typeof animate> | undefined,
        frames = 0
      const end = () => {
        landing = undefined
        cancelAnimationFrame(next)
        motion?.stop()
        delete place?.dataset.landing
        for (const o of others) delete o.dataset.landing
        draw(undefined)
      }
      // The grid draws a drop a frame or two after the document has it: until then it is not at the cell it was let go at.
      const arrived = (el: HTMLElement) => {
        const cell = !into && id !== undefined && rectOf(el.closest('.react-grid-item'))
        return !cell || !drop || Math.hypot(cell.x - drop.box.x, cell.y - drop.box.y) < 2
      }
      const go = () => {
        const e = copy.current
        place = id === undefined ? p.opener : shownOf(id)
        if (place && !into) place.dataset.landing = '' // stilled, so it is measured where it stands
        if (rigid && !into)
          for (const q of p.rest ?? []) {
            const its = id === undefined ? q.opener : shownOf(q.thing.id)
            if (its) others.add(its).forEach((o) => (o.dataset.landing = ''))
          }
        if (++frames < 10 && (!place || !arrived(place))) {
          next = requestAnimationFrame(go)
          return
        }
        if (!e || !place?.getClientRects().length) return end()
        const to = p.card ? rectOf(place) : tileOf(place)
        // Taken from a page no more shown, it has no place to go back to.
        if (to.x + to.width <= 0 || to.x >= view.w) return end()
        const { width, height } = p.size,
          at = (r: Rect, scale: number) => `translate(${r.x + (r.width - width) / 2}px, ${r.y + (r.height - height) / 2}px) scale(${scale})`
        motion = animate(
          e,
          {
            transform: [at({ x: x - p.dx, y: y - p.dy, width, height }, 1), at(to, into ? 0.3 : p.card ? 1 : to.width / width)],
            opacity: [1, p.card || into ? 0 : 1],
          },
          { duration: 0.24, ease: [0.2, 0.8, 0.2, 1] },
        )
        void motion.then(() => landing === end && end())
      }
      let next = requestAnimationFrame(go)
      landing = end
      const picture = drawn(p)
      draw({ ...picture, rest: rigid || into ? picture.rest : undefined, x, y, landing: true })
    }
    const openers = (p: NonNullable<typeof press>) => [p.opener, ...(p.rest ?? []).map((q) => q.opener)]
    const clear = () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      edge?.stop()
      edge = undefined
      if (press) {
        // What was dragged out of the menu leaves it closed; it stood hidden meanwhile, as a touch goes on where it began.
        if (moving && press.source === 'menu') setMenu(undefined)
        for (const o of openers(press)) delete o.dataset.held
        if (document.body.hasPointerCapture(press.id)) document.body.releasePointerCapture(press.id)
      }
      press = undefined
      moving = false
      draw(undefined)
      outside = 0
      if (taken.current) {
        taken.current = false
        setOut(false)
        setOpened(undefined)
      }
    }
    const focusHome = () =>
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[data-app-launcher]')?.focus({ preventScroll: true }),
      )
    const paint = () => {
      if (!press || !moving) return
      const drop = over(press, last.x, last.y)
      const next = { ...drawn(press), ...last, target: drop?.box, others: drop?.rest, group: !!drop?.group }
      const at = (v?: { x: number; y: number; target?: Rect; group?: boolean }) => JSON.stringify([v?.x, v?.y, v?.target, v?.group])
      draw((was) => (at(was) === at(next) ? was : next))
    }
    // Each frame while held: at the screen's side, the next page after a hold, as a home screen flips its pages (iOS).
    const tick = () => {
      if (!moving) return
      // Held outside the open folder for a moment, the drag goes on over Home without it (Launcher3's 400 ms).
      const panel = panelOf()
      if (panel && !taken.current) {
        if (inside(last.x, last.y, rectOf(panel))) outside = 0
        else if (!outside) outside = performance.now()
        else if (performance.now() - outside >= 400) {
          taken.current = true
          setOut(true)
        }
      } else edge?.at(last.x)
      paint()
      frame = requestAnimationFrame(tick)
    }
    const down = (e: PointerEvent) => {
      landing?.()
      if (press && e.pointerId !== press.id) {
        clear()
        return
      }
      blockClick = false
      endBand()
      const p = pick(e.target),
        s = store.getState(),
        on = e.target instanceof Element ? e.target : undefined
      // In a menu, or anything else that floats over what asked for it, it is still where that was asked for; so is a press
      // that only closes one, which goes to the root as nothing under it takes any.
      if (on !== document.documentElement && !on?.closest('[role=menu],[data-radix-popper-content-wrapper]')) pressed = { on: on?.closest('[data-window],[data-card-id],[data-sidebar]') ?? on, front: inFront() }
      // Pressed anywhere else, what was selected is no more; not in a menu, which may be of it.
      const adds = e.shiftKey || e.ctrlKey || e.metaKey,
        chosen = !!p && isSelected(p)
      if (!(adds && (p?.source === 'home' || atSpot(on))) && !chosen && !on?.closest('[role=menu]')) s.select([])
      if (!e.isPrimary || e.button !== 0) return
      if (!p) {
        // Over Home itself, but on its scroll bar.
        if (e.pointerType !== 'touch' && atSpot(on) && !coveredHome() && !(on!.matches('[data-cards]') && e.offsetX >= on!.clientWidth))
          band = { id: e.pointerId, x: e.clientX - view.x, y: e.clientY - view.y, was: adds ? s.selected : [], on: false }
        return
      }
      const main = chosen ? tileOf(p.opener) : undefined
      const rest =
        main &&
        selectedThings(s).flatMap((thing): Along[] => {
          const el = thing.id !== p.thing!.id && drawnOf(thing.id),
            its = el && pick(el)
          if (!its) return []
          const r = tileOf(el)
          return [{ ...its, thing, dx: r.x - main.x, dy: r.y - main.y }]
        })
      // Where in it it was taken: a card's outline and an icon's tile stay under the pointer as they were. One drawn as no
      // tile, or a small one (a menu's shortcut, a strip's button), is a tile centred there.
      const own = p.card ? p.opener : p.source === 'menu' ? null : p.opener.querySelector('[data-tile], .app-tile'),
        r = rectOf(own),
        x = e.clientX - view.x,
        y = e.clientY - view.y,
        whole = r && (p.card || r.width >= TILE / 2) ? r : { x: x - TILE / 2, y: y - TILE / 2, width: TILE, height: TILE }
      press = {
        ...p,
        id: e.pointerId,
        x,
        y,
        dx: x - whole.x,
        dy: y - whole.y,
        size: { width: whole.width, height: whole.height },
        armed: e.pointerType !== 'touch',
        touch: e.pointerType === 'touch',
        ...(rest?.length && { rest }),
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
    const isSelected = (p: Picked) => p.source === 'home' && !!p.thing && store.getState().selected.includes(p.thing.id)
    const endBand = () => {
      if (band?.on && document.body.hasPointerCapture(band.id)) document.body.releasePointerCapture(band.id)
      band = undefined
      drawBand(undefined)
    }
    // The icons whose tile or name the band touches, with those selected before it where it adds to them.
    const stretch = (e: PointerEvent, b: NonNullable<typeof band>) => {
      const x = e.clientX - view.x,
        y = e.clientY - view.y
      if (!b.on) {
        if (Math.hypot(x - b.x, y - b.y) < 4) return
        b.on = true
        document.body.setPointerCapture(b.id)
      }
      e.preventDefault()
      const box = { x: Math.min(x, b.x), y: Math.min(y, b.y), width: Math.abs(x - b.x), height: Math.abs(y - b.y) }
      const touches = (r: Rect) => r.x < box.x + box.width && box.x < r.x + r.width && r.y < box.y + box.height && box.y < r.y + r.height
      drawBand(box)
      const s = store.getState()
      const within = (s.visible.workspaces[s.shown]?.home ?? []).flatMap((t) => {
        const el = t.kind !== 'card' && drawnOf(t.id)
        return el && [...el.children].some((c) => touches(rectOf(c))) ? [t.id] : []
      })
      s.select([...new Set([...b.was, ...within])])
    }
    const move = (e: PointerEvent) => {
      if (band && e.pointerId === band.id) return stretch(e, band)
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
        for (const o of openers(press)) o.dataset.held = ''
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
      if (band && e.pointerId === band.id) {
        if (band.on) blockClick = true
        return endBand()
      }
      if (!press || e.pointerId !== press.id) return
      const p = press,
        dragged = moving
      let stands: string[] | undefined, drop: HomeDrop | undefined
      if (dragged || (p.touch && p.armed)) {
        blockClick = true
        e.preventDefault()
      }
      if (dragged) {
        // Said as it is: placed where what was dropped moved, else nothing did.
        drop = over(p, e.clientX - view.x, e.clientY - view.y)
        const s = store.getState()
        // The icons it pushes aside and those held with it are one change with it.
        stands = drop && s.together(drop.commit)
        announce(stands ? (drop?.group ?? `${called(p)} placed`) : 'Move cancelled')
        if (stands && p.rest) s.select(drop?.rest ? stands : [])
        used()
      } else if (p.touch && p.armed && !p.card) {
        // A long press without a drag shows the icon's menu, as on iOS; edit mode comes from a drag or from Edit Home.
        if (p.source === 'menu') p.opener.click()
        else openMenu(p)
      }
      const stays = panelOf() && !taken.current // dropped in the open folder, which stays open
      clear()
      if (dragged) {
        settle(p, e.clientX - view.x, e.clientY - view.y, stands, drop)
        apps(false)
        if (!stays) focusHome()
      }
    }
    const cancel = () => {
      endBand()
      if (press?.armed) blockClick = true
      if (moving) {
        apps(false)
        used()
      }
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
        return
      }
      const p = narrow ? undefined : pick(e.target)
      if (p?.source !== 'home' || !p.thing) return
      // With Shift, Ctrl or Cmd an icon is selected or no more, not opened.
      const s = store.getState(),
        { id } = p.thing
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
        pressed = { on: e.target as Element, front: inFront() }
        s.select(s.selected.includes(id) ? s.selected.filter((i) => i !== id) : [...s.selected, id])
      } else s.select([])
    }
    // After a drag Home was last used on the page shown, whatever window that has in front.
    const used = () => {
      pressed = { on: document.body, front: inFront() }
    }
    // Tab or an arrow that moves the focus to something of Home is a use of it, as a press is; one that moves nothing is not.
    const keyup = (e: KeyboardEvent) => {
      if ((e.key === 'Tab' || e.key.startsWith('Arrow')) && e.target !== keyed && e.target instanceof Element && homes(e.target))
        pressed = { on: e.target, front: inFront() }
    }
    // Home itself, where nothing is. On a phone a hold there is edit mode (row.tsx), as on iOS.
    const atSpot = (target: EventTarget | null | undefined) => {
      const s = store.getState()
      return (
        !narrow && !s.full && !s.overview && target instanceof Element &&
        !!target.closest('[data-row]') && !target.closest('[data-window],[data-card-id],button,input,a')
      )
    }
    const bare = (target: EventTarget | null) => asks && atSpot(target)
    const inFront = (s = store.getState()) => {
      const ws = s.visible.workspaces[s.shown]
      return ws && front(ws)?.id
    }
    // Whether a folder or a dialog is open over Home.
    const coveredHome = () => !!panelOf() || [...document.querySelectorAll('[role=dialog]')].some((d) => !d.closest('[data-window]') && d.getClientRects().length)
    // Whether a key pressed there is Home's: not where something is written, nor in a window, a card, a menu or a dialog.
    const atHome = (target: EventTarget | null) => {
      const s = store.getState()
      if (s.full || s.overview || !(target instanceof Element) || coveredHome()) return false
      const now = inFront()
      if (now !== undefined && now !== pressed.front) return false
      // With nothing in focus, where the last press was, unless that is gone.
      if (target === document.body) return !pressed.on?.getClientRects().length || pressed.on === document.body || homes(pressed.on)
      return homes(target)
    }
    const homes = (target: Element) => {
      return (
        !!target.closest('[data-row],[data-app-dock],[data-app-launcher]') &&
        !target.closest('[data-window],[data-card-id],[role=menu],[role=dialog],input,textarea,select,[contenteditable]')
      )
    }
    // The menu of an icon, or of all those selected where it is one of several.
    const openMenu = (p: Picked) => {
      const things = selectedThings(store.getState())
      setMenu({ ...p, box: rectOf(p.opener), ...(things.length > 1 && isSelected(p) && { several: things }) })
    }
    const ask = (x: number, y: number) => {
      const s = store.getState()
      setSpot({ x, y, key: keyAt(s, s.shown), was: document.activeElement })
    }
    const context = (e: MouseEvent) => {
      endBand() // a Mac's Ctrl and click asks for the menu
      const p = pick(e.target)
      if (!p && bare(e.target)) {
        e.preventDefault()
        if (!press) ask(e.clientX - view.x, e.clientY - view.y)
        return
      }
      if (!p || p.card) return
      e.preventDefault()
      if (press || p.source === 'menu') return // a held touch has its own release; never interrupt a drag
      openMenu(p)
    }
    const key = (e: KeyboardEvent) => {
      keyed = e.target
      if (e.key === 'Escape' && press) {
        e.preventDefault()
        e.stopImmediatePropagation()
        const p = press,
          dragged = moving
        cancel()
        if (dragged) settle(p, last.x, last.y)
        focusHome()
      } else if (e.key === 'Escape' && band?.on) {
        e.preventDefault()
        e.stopImmediatePropagation()
        store.getState().select(band.was)
        endBand()
      } else if (press || band) {
        return // the rest wait for the pointer
      } else if (e.key === 'Escape' && store.getState().selected.length && atHome(e.target)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        store.getState().select([])
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && atHome(e.target)) {
        const things = selectedThings(store.getState())
        if (!things.length) return
        e.preventDefault()
        const gone = removeAll(store, things)
        store.getState().select([])
        announce(`${gone} ${gone === 1 ? 'icon' : 'icons'} removed from Home`)
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && ['z', 'y'].includes(e.key.toLowerCase()) && atHome(e.target)) {
        const again = e.shiftKey || e.key.toLowerCase() === 'y'
        if (!(again ? store.getState().redo() : store.getState().undo())) return
        e.preventDefault()
        announce(again ? 'Done again' : 'Undone')
      } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        const p = pick(e.target)
        if (p && !p.card && p.source !== 'menu') {
          e.preventDefault()
          openMenu(p)
        } else if (!p && (e.target === document.body || bare(e.target)) && !narrow && asks) {
          // Asked by the keyboard with nothing in focus: in the middle, as there is no pointer to put it at.
          const s = store.getState()
          if (s.full || s.overview) return
          e.preventDefault()
          ask(view.w / 2, view.h / 3)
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
      keyup,
    }
    // What is opened on the page shown has the user, from wherever and also where it was in front already. An undo from Home stays Home's, as it
    // may turn to a page with a window.
    const unsubscribe = store.subscribe((s, was) => {
      if (s.last === was.last) return
      if (s.last?.did === 'opened') {
        if (s.last.workspace === keyAt(s, s.shown)) pressed = { ...pressed, front: undefined }
      } else if (pressed.front === inFront(was)) pressed = { ...pressed, front: inFront(s) }
    })
    const stop = new AbortController(),
      signal = stop.signal
    for (const [name, fn] of Object.entries(events)) document.addEventListener(name, fn as EventListener, { capture: true, signal })
    document.addEventListener('touchmove', touch, { passive: false, capture: true, signal })
    addEventListener('blur', cancel, { signal })
    return () => {
      landing?.()
      endBand()
      clear()
      unsubscribe()
      stop.abort()
    }
  }, [narrow, store, listed, shells, folders, asks])
  const dragging = !!visual && !visual.landing
  const context = useMemo(() => ({ drawer, apps, grid, dragging, openFolder, announce, addCard }), [drawer, dragging, openFolder, addCard])
  return (
    <HomeContext value={context}>
      {children}
      <p role="status" className="sr-only">
        {notice}
      </p>
      {visual &&
        createPortal(
          <div aria-hidden data-app-drag={visual.landing ? undefined : ''} className="app-drag">
            {visual.others?.map((r, i) => <div key={i} className="app-drop" style={{ left: r.x, top: r.y, width: r.width, height: r.height }} />)}
            {visual.target && (
              <div
                data-app-drop
                data-group={visual.group ? '' : undefined}
                className="app-drop"
                style={{
                  left: visual.target.x,
                  top: visual.target.y,
                  width: visual.target.width,
                  height: visual.target.height,
                }}
              />
            )}
            <div
              ref={copy}
              className={visual.tile ? 'app-drag-icon' : 'app-drag-card glass rounded-(--card-r)'}
              style={{ ...visual.size, transform: `translate(${visual.x - visual.dx}px, ${visual.y - visual.dy}px)` }}
            >
              {visual.rest?.map((q, i) => (
                <div key={i} className="absolute size-full" style={{ left: q.dx, top: q.dy }}>
                  <Tile {...q.tile} size="size-full" />
                </div>
              ))}
              {visual.tile && <Tile {...visual.tile} size="size-full" />}
            </div>
          </div>,
          view.el!,
        )}
      {banded &&
        createPortal(
          <div aria-hidden className="app-drag">
            <div data-app-band className="app-band" style={{ left: banded.x, top: banded.y, width: banded.width, height: banded.height }} />
          </div>,
          view.el!,
        )}
      {opened && <OpenFolder key={opened.id} {...opened} hidden={out} close={closeFolder} />}
      {adding && <AppPicker mode="cards" close={() => setAdding(false)} />}
      {spot && SpotItems && (
        <DropdownMenu open onOpenChange={() => setSpot(undefined)}>
          <DropdownMenuTrigger
            aria-label="Desktop options"
            style={{ position: 'fixed', left: spot.x, top: spot.y, width: 0, height: 0, opacity: 0, pointerEvents: 'none' }}
          />
          <DropdownMenuContent
            data-home-menu
            className="w-auto min-w-56 max-w-72"
            align="start"
            sideOffset={2}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              // Back to what had it, unless what was chosen took it.
              if (document.activeElement === document.body && spot.was instanceof HTMLElement) spot.was.focus({ preventScroll: true })
            }}
          >
            <SpotItems workspace={spot.key} close={() => setSpot(undefined)} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {menu && (
        <DropdownMenu
          open
          onOpenChange={() => setMenu(undefined)}
        >
          <DropdownMenuTrigger
            aria-label={menu.several ? `${menu.several.length} icons, options` : `${menu.name} options`}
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
            data-icon-menu
            className="w-auto min-w-56 max-w-72"
            align="start"
            sideOffset={6}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              // What was chosen, a host's own shortcut among it, may have taken it.
              if (document.activeElement !== document.body && !document.activeElement?.closest('[data-folder-panel]')) return
              // The folder it opened, or the one its icon was in and is gone from, has the focus; else the icon does again.
              // A folder opened to be named is so for the menu that opened it, not for its icons' own.
              if (opened && focusFolder(opened.naming && menu.source !== 'folder', menu.opener)) return
              menu.opener.focus({ preventScroll: true })
              if (document.activeElement !== menu.opener) document.querySelector<HTMLElement>('[data-app-launcher]')?.focus({ preventScroll: true })
            }}
          >
            <MenuItems of={menu.thing ?? menu.of!} several={menu.several} workspace={menu.key} close={() => setMenu(undefined)} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </HomeContext>
  )
}
