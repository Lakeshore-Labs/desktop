// The workspace's grid: its cards and icons on cells per screen size (react-grid-layout), in the
// area the chrome leaves and under every window. One with no cell at this size takes the first free
// one and is saved there. A move or a size pushes the others aside and nothing moves up to close a
// gap; one that would push anything off the rows the screen holds is refused, and no card is made
// smaller to fit, as on a home screen page (iOS, Android). In edit mode cards move and size, a button
// removes a card or an icon, or takes a folder apart, and a card's page is inert; out of it a card's page is live and an icon
// opens its item as a window. Cards and icons are dragged by Home's one drag layer (home.tsx), which also turns the page
// at the screen's side; the grid sizes cards and says where a drop goes (`locate`).
import { rectOf } from './view.ts'
import { memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { Input } from './ui/input.tsx'
import { GridLayout, useContainerWidth, type Compactor, type EventCallback, type LayoutItem } from 'react-grid-layout'
import { HomeContext, type HomeGrid } from './home.tsx'
import { drawnThings, HomeFolder, HomeIcon, Remove } from './folder.tsx'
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
  type Card,
  type Cell,
  type Folder,
  type Icon,
  type Size,
} from './core/index.ts'
import { findThing } from './core/home.ts'
import { isThing, nameOf } from './listed.ts'
import { insetsFor } from './shell.ts'
import { DesktopContext, useDesktop, WorkspaceContext } from './store.ts'
import { cardDispatch, Content } from './content.tsx'

const { gap: GAP, padding: PAD } = GRID
const cellOf = ({ x, y, w, h }: Cell): Cell => ({ x, y, w, h })

type GridItem = { i: string; cell?: Size; card?: Card; icon?: Icon | Folder }

// Its workspace's cards and icons by selectors, so a window's change draws no grid.
/** phone: the grid takes its whole page.
 * covered: windows fill the area over it, so it is not drawn; its pages stay. */
export const Grid = memo(function Grid({ phone, covered }: { phone?: boolean; covered?: boolean }) {
  const { store, shell, editing, folder: folders } = useDesktop(),
    home = useContext(HomeContext)!
  const { n, key } = useContext(WorkspaceContext)!
  const things = useStore(store, (s) => s.visible.workspaces[n]?.home) ?? []
  const cards = things.filter((t) => t.kind === 'card')
  // Its icons and folders.
  const icons = drawnThings(things, folders !== null).filter((t) => t.kind !== 'card')
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true })
  // Windows fill the area over it: it is not drawn, and takes no drop anywhere, its margins at the windows' side included.
  const hidden = covered && !editing
  const bp: Bp = phone ? 'phone' : 'desktop',
    cols = phone ? COLS.phone : desktopColumns(width)
  const insets = phone ? { top: 0, bottom: 0, left: 0 } : insetsFor(shell, true)
  const bottom = phone ? 'var(--home-bottom, 0px)' : insets.bottom
  const cellWidth = (width - 2 * PAD - GAP * (cols - 1)) / cols
  const rowHeight = Math.max(phone ? 88 : 96, cellWidth)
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
    ...cards.map((o) => ({ i: JSON.stringify(['card', o.id]), cell: o.cells?.[bp] ?? { w: CARD.w, h: CARD.h }, card: o })),
    ...icons.map((icon) => {
      const c = icon.cells?.[bp]
      return { i: JSON.stringify(['icon', icon.id]), cell: c && { ...c, w: 1, h: 1 }, icon }
    }),
  ]
  // Fit saved cells to the grid, then put unplaced entries in its first free cells.
  const saved: LayoutItem[] = []
  const byDesktop = (e: GridItem) => {
    const c = (e.card ?? e.icon)?.cells?.desktop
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

  // `out`: the icon dropped, which is not the one left of the folder it was taken out of.
  const place = (l: LayoutItem, out?: string, options?: { undo: boolean }) => {
    const e = entries.find((e) => e.i === l.i)
    if (e?.card) return store.getState().home({ type: 'place', id: e.card.id, bp, cell: cellOf(l) }, options)
    // A folder an icon was just taken out of may be the one icon left, in its place.
    const { icon } = e ?? {}
    if (!icon) return
    const { doc, home } = store.getState()
    const left = icon.kind === 'folder' && !findThing(doc, icon.id) ? icon.icons.find((i) => i.id !== out && 'workspace' in (findThing(doc, i.id)?.in ?? {})) : undefined
    return home({ type: 'place', id: (left ?? icon).id, bp, cell: cellOf(l) }, options)
  }

  const save = (next: readonly LayoutItem[], before: readonly LayoutItem[], moved?: string, out?: string) => {
    store.getState().together(() => {
      for (const l of placementChanges(entries, next, before, moved)) place(l, out)
    })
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
    for (const l of placementChanges(entries, unplaced, [])) place(l, undefined, { undo: false })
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
      // Those held with it, each as many cells from it as they stood; all of them kept on the grid together.
      const held = 'card' in of ? [] : (of.rest ?? []).map((o) => ({ ...o, x: Math.round(o.dx / (cellWidth + GAP)), y: Math.round(o.dy / (rowHeight + GAP)) }))
      const kept = (at: number, by: number[], size: number) => Math.max(-Math.min(0, ...by), Math.min(size - 1 - Math.max(0, ...by), at))
      if (held.length) {
        cell.x = kept(cell.x, held.map((o) => o.x), cols)
        cell.y = kept(cell.y, held.map((o) => o.y), cell.y < rows ? rows : Infinity) // below the screen's rows, refused as one alone is
      }
      const iconKey = (id: string) => JSON.stringify(['icon', id])
      // Where it lands, at its size, the others pushed aside; none where that would push anything off the screen's rows, as
      // on a full home screen page.
      const land = (id: string, w: number, h: number) => {
        const moved = [{ i: id, ...cell, w: Math.min(cols, w), h }, ...held.map((o) => ({ i: iconKey(o.id), x: cell.x + o.x, y: cell.y + o.y, w: 1, h: 1 }))],
          ids = moved.map((l) => l.i)
        const next = settle([...layout.filter((l) => !ids.includes(l.i)), ...moved], ids, cols, rows)
        if (!fitsRows(next, layout, rows)) return
        const boxOf = (target: LayoutItem) => ({
          x: r.left + PAD + target.x * (cellWidth + GAP),
          y: r.top + PAD + target.y * (rowHeight + GAP) - node.scrollTop,
          width: target.w * cellWidth + (target.w - 1) * GAP,
          height: target.h * rowHeight + (target.h - 1) * GAP,
        })
        const target = next.find((l) => l.i === id)!
        return { next, target, box: boxOf(target), rest: held.map((o) => boxOf(next.find((l) => l.i === iconKey(o.id))!)) }
      }
      if ('card' in of) {
        // A card, by its id: here already, or moved here from another page.
        const card = of.card,
          id = JSON.stringify(['card', card.id]),
          { w = CARD.w, h = CARD.h } = card.cells?.[bp] ?? {},
          to = land(id, w, h)
        if (!to) return
        const { next, target, box } = to
        return {
          box,
          commit() {
            if (cards.some((c) => c.id === card.id)) save(next, layout, id)
            else {
              // From another page, with its place, in one change, at its own size: the width a narrow page draws it at is
              // not saved.
              const cell = { ...cellOf(target), w, h }
              if (!store.getState().home({ type: 'move', id: card.id, to: { workspace: key }, at: { bp, cell } })?.workspace) return
              save(next.filter((l) => l.i !== id), layout, id)
            }
            // Where it was let go, as the store has it afterwards, and that is not where it was drawn.
            const landed = store.getState().doc.workspaces.find((w) => w.id === key)?.home.find((t) => t.id === card.id)?.cells?.[bp]
            return landed?.x === target.x && landed.y === target.y && !sameCell(layout.find((l) => l.i === id), target) ? [card.id] : undefined
          },
        }
      }
      // The icon dropped, by its own id where it has one (one from the dock or another page keeps it); else
      // the one here that it is; else a new one with an id of its own.
      const existing = icons.find((i) => (of.id ? i.id === of.id : isThing(store.getState().listed, i, { kind: 'icon', entry: of.entry, item: of.item, shortcut: of.shortcut }))),
        iconId = existing?.id ?? of.id ?? newId()
      const id = JSON.stringify(['icon', iconId])
      const to = land(id, 1, 1)
      if (!to) return
      const { next, target, box, rest } = to
      const all = [iconId, ...held.map((o) => o.id)],
        ours = new Set(all.map(iconKey))
      return {
        box,
        rest,
        commit() {
          // The one held gone since, nothing moves.
          if (of.id && !findThing(store.getState().doc, of.id)) return
          // Those held with it that stand on another page come to this one, each with its place, before the rest is saved.
          for (const o of held) {
            const at = findThing(store.getState().doc, o.id)?.in
            if (at && !('workspace' in at && at.workspace === key))
              store.getState().home({ type: 'move', id: o.id, to: { workspace: key }, at: { bp, cell: cellOf(next.find((l) => l.i === iconKey(o.id))!) } })
          }
          // Moved where, as the store has it afterwards, the icon is in the workspace it was let go in at the cell it was let
          // go at, and that is not where it was drawn: its first cell saved, others placed with it, a place refused or
          // changed meanwhile, are not the drop.
          const landed = (there: string, placed: string) =>
            sameCell(
              store.getState().doc.workspaces.find((w) => w.id === there)?.home.find((t) => t.id === placed)?.cells?.[bp],
              cellOf(target),
            )
          // One of a saved folder, where the host draws none, is taken out of it.
          const stands = existing && findThing(store.getState().doc, existing.id)?.in
          if (existing && stands && 'workspace' in stands) {
            save(next, layout, id)
            return !sameCell(layout.find((l) => l.i === id), target) && landed(key, iconId) ? all : undefined
          }
          // Moved here from the dock or another page, or added from the launcher, with its place, in one change. One dragged
          // that has gone since is not moved, and nothing comes back.
          const to = { workspace: key },
            place = { bp, cell: cellOf(target) }
          const thing = { kind: 'icon' as const, id: iconId, ...(of.entry !== undefined && { entry: of.entry }), ...(of.item && { item: of.item }), ...(of.shortcut !== undefined && { shortcut: of.shortcut }) }
          const from = existing?.id ?? of.id
          const done = store.getState().home(from ? { type: 'move', id: from, to, at: place } : { type: 'add', to, at: place, thing })
          if (!done?.workspace) return
          save(next.filter((l) => !ours.has(l.i)), layout, id, from)
          return landed(done.workspace, done.id) ? [done.id, ...all.slice(1)] : undefined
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
              <div key={e.i} data-card-id={e.card?.id}>
                {e.card ? <HomeCard card={e.card} /> : e.icon!.kind === 'folder' ? <HomeFolder folder={e.icon!} /> : <HomeIcon icon={e.icon!} in="home" />}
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
const HomeCard = memo(function HomeCard({ card: open }: { card: Card }) {
  const { store } = useContext(DesktopContext)!,
    listed = useStore(store, (s) => s.listed)
  const { key } = useContext(WorkspaceContext)!
  const editing = useStore(store, (s) => s.editing)
  const dispatch = (a: Action) => cardDispatch(store, key, a)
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
        <Remove name={`Remove ${nameOf(listed, open)} card`} onClick={() => dispatch({ type: 'close', id: open.id })} />
      )}
    </>
  )
})
