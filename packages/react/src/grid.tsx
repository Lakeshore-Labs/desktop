// The workspace's grid: its cards and icons on cells per screen size (react-grid-layout), in the
// area the chrome leaves and under every window. One with no cell at this size takes the first free
// one and is saved there. A move or a size pushes the others aside and nothing moves up to close a
// gap; one that would push anything off the rows the screen holds is refused, and no card is made
// smaller to fit, as on a home screen page (iOS, Android). In edit mode cards move and size, a button
// removes a card or an icon and a card's page is inert; out of it a card's page is live and an icon
// opens its item as a window. Cards and icons are dragged by Home's one drag layer (home.tsx), which also turns the page
// at the screen's side; the grid sizes cards and says where a drop goes (`locate`).
import { rectOf, view } from './view.ts'
import { memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { Input } from './ui/input.tsx'
import { GridLayout, useContainerWidth, type Compactor, type EventCallback, type LayoutItem } from 'react-grid-layout'
import { HomeContext, type HomeGrid } from './home.tsx'
import { Tile } from './tile.tsx'
import {
  isWeb,
  CARD,
  COLS,
  GRID,
  desktopColumns,
  newId,
  firstFree,
  settle,
  fitsRows,
  hasCell,
  sameCell,
  placementChanges,
  type Action,
  type Bp,
  type Cell,
  type OldIcon as Icon,
  type Open,
  type Size,
} from './core/index.ts'
import { sameIcon } from './core/workspace.ts'
import { entryOf, iconOpen, nameOf } from './listed.ts'
import { insetsFor } from './shell.ts'
import { DesktopContext, useDesktop, windowAt, WorkspaceContext, type Done } from './store.ts'
import { Content } from './content.tsx'

const { gap: GAP, padding: PAD } = GRID
const cellOf = ({ x, y, w, h }: Cell): Cell => ({ x, y, w, h })

type GridItem = { i: string; cell?: Size; open?: Open; icon?: Icon }

// Its workspace's cards and icons by selectors, so a window's change draws no grid.
/** onOpen: the phone's; an icon opens its item there, and the grid takes its whole page.
 * covered: windows fill the area over it, so it is not drawn; its pages stay. */
export const Grid = memo(function Grid({ onOpen, covered }: { onOpen?(window: Open, workspace: string): void; covered?: boolean }) {
  const { store, shell, editing } = useDesktop(),
    home = useContext(HomeContext)!
  const { n, key } = useContext(WorkspaceContext)!
  const cards = useStore(
    store,
    useShallow((s) => s.visible.workspaces[n]?.open.filter((o) => o.mode === 'card') ?? []),
  )
  const icons = useStore(store, (s) => s.visible.workspaces[n]?.icons) ?? []
  const dispatch = (a: Action) => store.getState().dispatch(key, a)
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true })
  // Windows fill the area over it: it is not drawn, and takes no drop anywhere, its margins at the windows' side included.
  const hidden = covered && !editing
  const bp: Bp = onOpen ? 'phone' : 'desktop',
    cols = onOpen ? COLS.phone : desktopColumns(width)
  const insets = onOpen ? { top: 0, bottom: 0, left: 0 } : insetsFor(shell, true)
  const bottom = onOpen ? 'var(--home-bottom, 0px)' : insets.bottom
  const cellWidth = (width - 2 * PAD - GAP * (cols - 1)) / cols
  const rowHeight = Math.max(onOpen ? 88 : 96, cellWidth)
  // The rows the grid's own box holds above what the chrome keeps (its bottom padding: the dock's, or on the phone its Home
  // controls'), measured, so whatever moves the box (Edit Home's controls above it on a phone) is counted. A drop that
  // would push anything below them is refused, as on a full home screen page.
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const node = containerRef.current
    if (!node) return
    const measure = () => setHeight(rectOf(node).height - (parseFloat(getComputedStyle(node).paddingBottom) || 0))
    measure()
    const sized = new ResizeObserver(measure)
    sized.observe(node)
    return () => sized.disconnect()
  }, [containerRef])
  const rows = Math.max(0, Math.floor((height - 2 * PAD + GAP) / (rowHeight + GAP)))

  const entries: GridItem[] = [
    // Each by its kind and id together, so a card and an icon of one id are two.
    // A card of no saved size has the default card's: what its first place is saved at, whatever narrower fit is drawn.
    ...cards.map((o) => ({ i: JSON.stringify(['card', o.id]), cell: o.cells?.[bp] ?? { w: CARD.w, h: CARD.h }, open: o })),
    ...icons.map((icon) => {
      const c = icon.cells?.[bp]
      return { i: JSON.stringify(['icon', icon.id]), cell: c && { ...c, w: 1, h: 1 }, icon }
    }),
  ]
  // Fit saved cells to the grid, then put unplaced entries in its first free cells.
  const saved: LayoutItem[] = []
  const byDesktop = (e: GridItem) => {
    const c = (e.open ?? e.icon)?.cells?.desktop
    return c?.y !== undefined ? c.y * 1000 + (c.x ?? 0) : Infinity
  }
  for (const e of entries) if (hasCell(e.cell)) saved.push({ i: e.i, ...cellOf(e.cell), w: Math.min(cols, e.cell.w) })
  const canonical: LayoutItem[] = settle(saved, undefined, cols)
  for (const e of [...entries].sort((a, b) => byDesktop(a) - byDesktop(b)))
    if (!hasCell(e.cell)) canonical.push({ i: e.i, ...firstFree(canonical, e.cell ?? { w: 1, h: 1 }, cols) })
  const layout: LayoutItem[] = settle(canonical, undefined, cols, rows)
  const shown = layout.map((l) =>
    entries.find((e) => e.i === l.i)!.icon
      ? { ...l, isResizable: false }
      : { ...l, minW: CARD.min, minH: CARD.min, maxH: Math.max(CARD.min, rows) },
  )

  const place = (l: LayoutItem) => {
    const e = entries.find((e) => e.i === l.i)
    if (e?.open) return dispatch({ type: 'placeCard', id: e.open.id, bp, cell: cellOf(l) })
    if (e?.icon) return dispatch({ type: 'placeIcon', id: e.icon.id, bp, cell: cellOf(l) })
  }

  const save = (next: readonly LayoutItem[], before: readonly LayoutItem[], moved?: string) => {
    for (const l of placementChanges(entries, next, before, moved)) place(l)
  }

  // Only the drawn cells change on resize; a resize saves what it sized, in the user's size. While a card is sized, a size
  // that would push anything off the screen's rows is not taken: the others stay as the resize found them.
  const moving = useRef<string>(undefined),
    start = useRef<LayoutItem[]>([])
  const compactor = useMemo<Compactor>(
    () => ({
      type: null,
      allowOverlap: false,
      preventCollision: false,
      compact: (l, cols) => {
        const next = settle([...l], moving.current, cols, rows)
        return moving.current === undefined || fitsRows(next, start.current, rows) ? next : start.current
      },
    }),
    [rows],
  )
  const begin: EventCallback = (now, __, item) => {
    start.current = now.map((l) => ({ ...l }))
    moving.current = item?.i
  }
  const end: EventCallback = (next) => {
    const moved = moving.current
    moving.current = undefined
    save(next, start.current, moved)
  }
  // Save the places of those with none, at their own size, never a fit of saved ones to a narrower screen.
  useEffect(() => {
    if (!mounted || bp !== 'desktop') return
    const unplaced = canonical.filter((l) => !hasCell(entries.find((e) => e.i === l.i)?.cell))
    for (const l of placementChanges(entries, unplaced, [])) place(l)
  })

  useLayoutEffect(() => {
    if (n !== store.getState().shown || !mounted || hidden) return
    const locate: HomeGrid = (x, y, of) => {
      const node = containerRef.current!,
        r = rectOf(node)
      if (x < r.left || x > r.right || y < r.top || y > r.bottom - parseFloat(getComputedStyle(node).paddingBottom))
        return
      // The cell under the pointer; for a card, the one nearest its corner, where its outline is drawn under the pointer.
      const [cx, cy, near] = 'card' in of ? [x - of.dx, y - of.dy, Math.round] : [x, y, Math.floor]
      const cell = {
        x: Math.max(0, Math.min(cols - 1, near((cx - r.left - PAD) / (cellWidth + GAP)))),
        y: Math.max(0, near((cy - r.top + node.scrollTop - PAD) / (rowHeight + GAP))),
        w: 1,
        h: 1,
      }
      // Where it lands, at its size, the others pushed aside; none where that would push anything off the screen's rows, as
      // on a full home screen page.
      const land = (id: string, w: number, h: number) => {
        const next = settle([...layout.filter((l) => l.i !== id), { i: id, ...cell, w: Math.min(cols, w), h }], id, cols, rows)
        if (!fitsRows(next, layout, rows)) return
        const target = next.find((l) => l.i === id)!
        const box = {
          x: r.left + PAD + target.x * (cellWidth + GAP),
          y: r.top + PAD + target.y * (rowHeight + GAP) - node.scrollTop,
          width: target.w * cellWidth + (target.w - 1) * GAP,
          height: target.h * rowHeight + (target.h - 1) * GAP,
        }
        return { next, target, box }
      }
      if ('card' in of) {
        // A card, by its id: here already, or moved here from another page (`at`) before it is placed.
        const card = of.card,
          id = JSON.stringify(['card', card.id]),
          { w = CARD.w, h = CARD.h } = card.cells?.[bp] ?? {},
          to = land(id, w, h)
        if (!to) return
        const { next, target, box } = to
        return {
          box,
          commit(at) {
            const there = at ?? key
            // Placed at the cell let go at, at its own size: the width a narrow page draws it at is not saved.
            const cell = { ...cellOf(target), w, h }
            if (at) store.getState().dispatch(at, { type: 'placeCard', id: card.id, bp, cell })
            save(at ? next.filter((l) => l.i !== id) : next, layout, id)
            const now = store.getState().doc.workspaces.find((w) => w.id === there)?.open.find((o) => o.id === card.id)
            // Moved where, as the store has it afterwards, it is on that page at the cell it was let go at, and that is not
            // where it was drawn.
            const landed = now?.cells?.[bp]
            return landed?.x === target.x && landed.y === target.y && (!!at || !sameCell(layout.find((l) => l.i === id), target))
          },
        }
      }
      // The icon dropped, by its own id where it has one (one moved here keeps it); else the one here of its entry and
      // address; else a new one with an id of its own.
      const existing = icons.find((i) => (of.id ? i.id === of.id : sameIcon(i, of))),
        iconId = existing?.id ?? of.id ?? newId()
      const id = JSON.stringify(['icon', iconId])
      const to = land(id, 1, 1)
      if (!to) return
      const { next, target, box } = to
      return {
        box,
        commit(at) {
          // Moved where, as the store has it afterwards, the icon is in the workspace it was let go in at the cell it was let
          // go at, and that is not where it was drawn: its first cell saved, others placed with it, a place refused or
          // changed meanwhile, are not the drop.
          const landed = (there: string, placed: string) =>
            sameCell(
              store.getState().doc.workspaces.find((w) => w.id === there)?.icons.find((i) => i.id === placed)?.cells?.[bp],
              cellOf(target),
            )
          if (existing) {
            save(next, layout, id)
            return !sameCell(layout.find((l) => l.i === id), target) && landed(key, iconId)
          }
          // Placed where it was let go, in the workspace it was moved to; one not moved is added first, and placed
          // in the workspace the add made it in (a new one on the page past the last).
          // An icon dragged (it has an id) that is not here and was not moved here has gone since: nothing comes back.
          let there = at ?? key,
            placed = iconId
          if (!at) {
            if (of.id) return false
            const added = store.getState().dispatch(there, { type: 'addIcon', item: of.item, entry: of.entry, id: iconId })
            if (!added?.id) return false
            there = added.workspace
            placed = added.id
          }
          store.getState().dispatch(there, { type: 'placeIcon', id: placed, bp, cell: cellOf(target) })
          save(next.filter((l) => l.i !== id), layout, id)
          return landed(there, placed)
        },
      }
    }
    const grid = home.grid
    grid.current = locate
    return () => {
      if (grid.current === locate) grid.current = undefined
    }
  })
  return (
    <div
      ref={containerRef}
      data-cards
      data-editing={editing ? '' : undefined}
      className="absolute right-0 overflow-y-auto"
      style={{
        top: insets.top,
        bottom: 0,
        paddingBottom: bottom,
        scrollPaddingBottom: bottom,
        left: insets.left,
        zIndex: 0,
        visibility: hidden ? 'hidden' : undefined,
      }}
    >
      {mounted && (
        <GridLayout
          style={{ minHeight: '100%' }}
          width={width}
          layout={shown}
          compactor={compactor}
          gridConfig={{ cols, rowHeight, margin: [GAP, GAP], containerPadding: [PAD, PAD] }}
          dragConfig={{ enabled: false }}
          resizeConfig={{ enabled: editing }}
          onResizeStart={begin}
          onResizeStop={end}
        >
          {/* Stable DOM order keeps focusing a card from reloading its iframe. */}
          {entries
            .toSorted((a, b) => (a.i < b.i ? -1 : 1))
            .map((e) => (
              <div key={e.i} data-card-id={e.open?.id}>
                {e.open ? <Card open={e.open} /> : <IconTile icon={e.icon!} onOpen={onOpen} dispatch={dispatch} />}
              </div>
            ))}
        </GridLayout>
      )}
    </div>
  )
})

// A card: its item drawn by its renderer on glass, the page inert while editing and a
// frame's address editable then, its page loaded again at the new one. The grid draws it again whenever its item
// changes: react-grid-layout's items compare their children.
const Card = memo(function Card({ open }: { open: Open }) {
  const { store } = useContext(DesktopContext)!,
    listed = useStore(store, (s) => s.listed)
  const { key } = useContext(WorkspaceContext)!
  const editing = useStore(store, (s) => s.editing)
  const dispatch = (a: Action) => store.getState().dispatch(key, a)
  const [loads, setLoads] = useState(0) // the renderer is remounted at the typed address, each time
  return (
    <>
      <section className="glass relative flex size-full flex-col overflow-hidden rounded-(--card-r)">
        {editing && isWeb(open.item.address) && (
          <Input
            aria-label="Address"
            defaultValue={open.item.address}
            className="h-7 shrink-0 select-text rounded-none border-0 border-b text-xs"
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v !== open.item.address && /^https?:/.test(v) && URL.canParse(v)) {
                dispatch({ type: 'navigated', id: open.id, address: v })
                setLoads((l) => l + 1)
              }
            }}
          />
        )}
        <div inert={editing} className="min-h-0 flex-1 overflow-auto">
          <Content key={loads} open={open} front={false} dispatch={dispatch} />
        </div>
      </section>
      {editing && (
        <Remove name={`${nameOf(listed, open)} card`} onClick={() => dispatch({ type: 'close', id: open.id })} />
      )}
    </>
  )
})

// An icon: its entry's tile and name, one cell; a click opens its item as a window (iconOpen says which).
function IconTile({ icon, onOpen, dispatch }: { icon: Icon; onOpen?(window: Open, workspace: string): void; dispatch(a: Action): Done | undefined }) {
  const { listed, editing, store } = useDesktop()
  // Its workspace's windows are read on a click, so a window's change draws no icon.
  const { n } = useContext(WorkspaceContext)!
  // Its entry, the one it keeps where it keeps one, else the one owning its address.
  const { item } = icon,
    entry = entryOf(listed, icon),
    name = nameOf(listed, icon)
  return (
    <>
      <button
        type="button"
        data-home-icon
        data-app-icon={entry?.id}
        data-icon-id={icon.id}
        data-icon-address={item.address}
        data-app-source="home"
        aria-label={editing ? `${name} icon` : `Open ${name}`}
        onClick={() => {
          if (editing) return
          // One rule for what an icon opens, on a desktop and a phone alike; the window it opened or brought forward is
          // known by its id, and a phone shows it full screen.
          const done = dispatch(iconOpen(listed, store.getState().visible.workspaces[n]?.open ?? [], icon, { w: view.w, h: view.h }))
          const o = done?.id ? windowAt(store.getState(), done.workspace, done.id) : undefined
          if (o && onOpen) onOpen(o, done!.workspace)
        }}
        className={`flex size-full flex-col items-center gap-1.5 ${onOpen ? 'pt-1' : ''} text-white ${editing ? 'cursor-grab' : 'transition-transform active:scale-95'}`}
      >
        <Tile
          {...entry}
          name={name}
          tile={item.icon ?? entry?.tile}
          size={onOpen ? 'size-[60px] max-w-full' : 'w-14 max-w-full aspect-square'}
        />
        <span
          title={name}
          className={`text-center font-medium [text-shadow:0_1px_3px_rgba(0,0,0,.5)] ${onOpen ? 'w-[calc(100%+8px)] truncate text-[11px]' : 'line-clamp-2 w-full text-xs leading-[15px] break-words'}`}
        >
          {name}
        </span>
      </button>
      {editing && (
        <Remove name={`${name} icon`} onClick={() => dispatch({ type: 'removeIcon', id: icon.id })} />
      )}
    </>
  )
}

function Remove({ name, onClick }: { name: string; onClick(): void }) {
  return (
    <button
      type="button"
      data-remove
      aria-label={`Remove ${name}`}
      onClick={onClick}
      className="desktop-remove pop-in absolute -left-2 -top-2 z-[5] flex size-6 items-center justify-center rounded-full text-foreground hover:scale-110"
    >
      <svg aria-hidden viewBox="0 0 16 16" className="size-3 stroke-current stroke-[2.5]">
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </button>
  )
}
