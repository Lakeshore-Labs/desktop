// Arrangement uses the same workspace actions on a phone and a wide desktop.
import { view } from './view.ts'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { ArrowLeft, ArrowRight, Check, ChevronLeft, Plus, Search, Trash2, X } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle, useReturnFocus } from './ui/dialog.tsx'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from './ui/alert-dialog.tsx'
import { Button } from './ui/button.tsx'
import { Input } from './ui/input.tsx'
import {
  addWorkspace,
  closeWorkspace,
  MAX_WORKSPACES,
  reorder,
  type Item,
} from './core/index.ts'
import { drawn } from './wallpaper.ts'
import { Tile } from './tile.tsx'
import { FolderFace } from './folder.tsx'
import { ofIcon, iconTile, isThing } from './listed.ts'
import { insetsFor } from './shell.ts'
import { Badged, says, useBadge } from './badge.tsx'
import { HomeContext } from './home.tsx'
import { once, useShelves } from './shelves.ts'
import { useDesktop, useNarrow, keyAt } from './store.ts'

// A finger's size, and the round ones of a dialog's corner.
const big = 'h-11 rounded-xl px-4',
  // Of the text's own colour, so it is seen on any theme's surface.
  tint = 'bg-foreground/[.07] text-foreground hover:bg-foreground/[.12]',
  round = 'size-11 rounded-full bg-foreground/[.06] hover:bg-foreground/10'
type Pick = 'open' | 'cards'
const title = (mode: Pick) => (mode === 'cards' ? 'Add a card' : 'Apps')

export function EditBar({ done = true }: { done?: boolean }) {
  const { store, shell } = useDesktop(),
    narrow = useNarrow()
  const insets = insetsFor(shell, true)
  const home = useContext(HomeContext)
  return (
    <>
      <div
        role="toolbar"
        aria-label="Edit Home"
        className="home-edit-controls"
        data-over-dock={narrow ? undefined : ''}
        style={narrow ? undefined : { bottom: insets.bottom + 12 }}
      >
        <Button variant="ghost" className={big} onClick={() => home?.addCard()}>
          <Plus aria-hidden />
          Add card
        </Button>
        {done && (
          <Button className={big} onClick={() => store.getState().setEditing(false)}>
            <Check aria-hidden />
            Done
          </Button>
        )}
      </div>
    </>
  )
}

export function AppPicker({
  close,
  open,
  mode = 'open',
  visible = true,
}: {
  close(): void
  /** Opens the app picked, as that app: two apps at one address are two apps. */
  open?(item: Item, entry: string): void
  mode?: Pick
  visible?: boolean
}) {
  const { listed, store, shown } = useDesktop(),
    home = useContext(HomeContext),
    narrow = useNarrow(),
    badge = useBadge()
  const ws = useStore(store, (s) => s.visible.workspaces[s.shown] ?? s.next)
  const [query, setQuery] = useState(''),
    [offset, setOffset] = useState(0),
    [lifted, setLifted] = useState(false)
  const { entries, folders, inside, enter } = useShelves(query)
  const el = useRef<HTMLDivElement>(null),
    list = useRef<HTMLDivElement>(null),
    opener = useRef<HTMLElement | null>(null),
    launching = useRef(false)
  const swipe = useRef<{ id: number; y: number; distance: number }>(undefined),
    dragged = useRef(false)
  useEffect(() => {
    if (visible) {
      setQuery('')
      setOffset(0)
      enter(undefined)
    }
  }, [visible, enter])
  // A folder from its top, and the apps again as it is left.
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [inside])
  useEffect(() => {
    if (visible) setLifted(!!home?.dragging)
  }, [visible, home?.dragging])
  // A card is added from the whole list, in no folders.
  const apps = (mode === 'cards' ? listed : entries).filter((l) => l.name.toLowerCase().includes(query.trim().toLowerCase()))
  // A card of the app picked, as that app's.
  const card = (item: Item, entry: string) => {
    store.getState().home({ type: 'add', to: { workspace: keyAt(store.getState(), shown) }, thing: { kind: 'card', item, entry } })
    close()
  }
  const search = (
    <div className="relative mx-5 mb-5 shrink-0">
      <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        aria-label="Find apps"
        placeholder="Search apps"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Backspace' && !query) enter(undefined)
        }}
        className="desktop-search"
      />
    </div>
  )
  return (
    <Dialog
      open={visible}
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent
        ref={el}
        data-app-picker
        data-dragging={lifted || home?.dragging ? '' : undefined}
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          opener.current = document.activeElement as HTMLElement
          launching.current = false
          el.current?.focus()
        }}
        className="desktop-app-picker top-auto left-3 translate-x-0 translate-y-0"
        tabIndex={-1}
        onEscapeKeyDown={(e) => {
          if (mode === 'cards' || inside === undefined) return
          e.preventDefault()
          enter(undefined)
        }}
        style={offset ? { transform: `translateY(${offset}px)`, transition: 'none' } : undefined}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (launching.current || home?.dragging) return
          // Back to the opener; where it can take the focus no longer (gone, hidden or inert), the launcher's button.
          opener.current?.focus({ preventScroll: true })
          if (document.activeElement !== opener.current) document.querySelector<HTMLElement>('[data-app-launcher]')?.focus({ preventScroll: true })
        }}
      >
        {narrow && (
          <button
            type="button"
            aria-label="Dismiss apps"
            className="phone-sheet-handle"
            onClick={(e) => {
              if (!dragged.current || e.detail === 0) close()
              dragged.current = false
            }}
            onPointerDown={(e) => {
              if (!e.isPrimary) return
              dragged.current = false
              swipe.current = { id: e.pointerId, y: (e.clientY - view.y), distance: 0 }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              const s = swipe.current
              if (s?.id !== e.pointerId) return
              s.distance = Math.max(0, (e.clientY - view.y) - s.y)
              setOffset(s.distance)
              if (s.distance > 5) dragged.current = true
            }}
            onPointerUp={(e) => {
              if (swipe.current?.id !== e.pointerId) return
              if (swipe.current.distance > 64) close()
              swipe.current = undefined
              setOffset(0)
            }}
            onPointerCancel={() => {
              swipe.current = undefined
              setOffset(0)
              dragged.current = true
            }}
          >
            <span />
          </button>
        )}
        {narrow && mode !== 'cards' ? (
          <DialogTitle className="sr-only">{title(mode)}</DialogTitle>
        ) : (
          <header className="flex shrink-0 items-center gap-2 px-5 pb-3 pt-4">
            <DialogTitle className="flex-1 text-xl font-semibold">{title(mode)}</DialogTitle>
            {!narrow && (
              <Button variant="ghost" aria-label="Close apps" className={round} onClick={close}>
                <X aria-hidden />
              </Button>
            )}
          </header>
        )}
        {!narrow && search}
        <div
          ref={list}
          onClickCapture={mode === 'cards' ? undefined : once}
          className={`desktop-picker-scroll min-h-0 overflow-y-auto overscroll-contain px-5 -mt-2 pt-2 ${narrow ? 'pb-4' : 'pb-6'}`}
        >
          {mode !== 'cards' && inside !== undefined && (
            <Button variant="ghost" aria-label={`Back from ${inside}`} data-launcher-back className="-ml-2 mb-3 h-11 rounded-xl pl-2 pr-4 text-base font-semibold" onClick={() => enter(undefined)}>
              <ChevronLeft aria-hidden />
              {inside}
            </Button>
          )}
          {mode !== 'cards' ? (
            <div className="grid grid-cols-4 content-start gap-x-3 gap-y-6 sm:grid-cols-6">
              {apps.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  data-app-icon={l.id}
                  data-app-source="drawer"
                  aria-label={l.name + says(badge(l.id))}
                  className="desktop-app"
                  onClick={() => {
                    launching.current = true
                    open?.({ address: l.address }, l.id)
                  }}
                >
                  <Badged badge={badge(l.id)} size="size-[60px]">
                    <Tile {...l} size="size-full" />
                  </Badged>
                  <span className="desktop-app-name">{l.name}</span>
                </button>
              ))}
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-launcher-folder={f.name}
                  aria-label={`${f.name}, folder${says(badge(f))}`}
                  className="desktop-app"
                  onClick={() => enter(f.name)}
                >
                  <FolderFace folder={f} size="size-[60px]" badge={badge(f)} />
                  <span className="desktop-app-name">{f.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="-mx-2 flex flex-col gap-1">
              {apps.map((l) => {
                const item = { address: l.address },
                  added = ws.home.some((t) => isThing(listed, t, { kind: 'card', item, entry: l.id }))
                return (
                  <section key={l.id} className="desktop-app-row">
                    <Tile {...l} size="size-11" />
                    <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
                    <Button
                      variant="ghost"
                      disabled={added}
                      aria-label={`Add ${l.name} card`}
                      className={added ? big : `${big} ${tint}`}
                      onClick={() => card(item, l.id)}
                    >
                      {added ? <Check aria-hidden /> : <Plus aria-hidden />}
                      {added ? 'Added' : 'Add'}
                    </Button>
                  </section>
                )
              })}
            </div>
          )}
          {!apps.length && (mode === 'cards' || !folders.length) && <p className="py-8 text-center text-sm text-muted-foreground">No apps found.</p>}
        </div>
        {narrow && search}
      </DialogContent>
    </Dialog>
  )
}

export function Workspaces({ close }: { close(): void }) {
  const returnFocus = useReturnFocus()
  const { store, wallpaper, listed } = useDesktop()
  const picture = drawn(wallpaper)
  const doc = useStore(store, (s) => s.visible),
    shown = useStore(store, (s) => s.shown)
  // The workspace asked to be removed, by its id: the confirmation removes that one, wherever it is by then.
  const [removing, setRemoving] = useState<string>()
  const { setDocument, show } = store.getState()
  const ws = doc.workspaces[shown],
    name = ws?.name || `Workspace ${shown + 1}`
  // The store keeps showing the workspace by its id, wherever it moves.
  const move = (to: number) => setDocument((d) => reorder(d, shown, to))
  const remove = (id: string) => {
    setDocument((d) => closeWorkspace(d, d.workspaces.findIndex((w) => w.id === id)))
    setRemoving(undefined)
  }
  const asked = removing === undefined ? undefined : doc.workspaces.findIndex((w) => w.id === removing),
    askedName = asked === undefined || asked < 0 ? undefined : doc.workspaces[asked].name || `Workspace ${asked + 1}`
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent
        data-workspaces
        onCloseAutoFocus={returnFocus}
        showCloseButton={false}
        aria-describedby={undefined}
        className="desktop-workspaces"
      >
        <header className="flex items-center gap-2">
          <DialogTitle className="flex-1 text-xl font-semibold">Workspaces</DialogTitle>
          <Button variant="ghost" aria-label="Close workspaces" className={round} onClick={close}>
            <X aria-hidden />
          </Button>
        </header>
        {/* Room at the edges for the ring of the one shown. */}
        <div className="-mx-2 flex gap-4 overflow-x-auto px-2 py-2">
          {doc.workspaces.map((w, n) => (
            <button
              key={w.id}
              type="button"
              aria-label={`Show ${w.name || `Workspace ${n + 1}`}`}
              aria-current={shown === n || undefined}
              className="desktop-workspace"
              onClick={() => {
                show(n)
                setRemoving(undefined)
              }}
            >
              <span aria-hidden className={`desktop-workspace-picture ${picture.className}`} style={picture.style}>
                <span className="grid grid-cols-3 content-start gap-2 p-3">
                  {w.home.filter((t) => t.kind !== 'card').slice(0, 6).map((i) => {
                    if (i.kind === 'folder') return <FolderFace key={i.id} folder={i} size="size-6" />
                    const of = ofIcon(listed, i)
                    if (!of) return null
                    return (
                      <Tile
                        key={i.id}
                        {...iconTile(listed, i, of)}
                        size="size-6"
                      />
                    )
                  })}
                  {w.home
                    .filter((t) => t.kind === 'card')
                    .slice(0, 2)
                    .map((o) => (
                      <span key={o.id} className="col-span-3 h-9 rounded-md bg-white/30" />
                    ))}
                </span>
              </span>
              <span className="block truncate pt-2 text-xs font-medium">{w.name || `Workspace ${n + 1}`}</span>
            </button>
          ))}
          {doc.workspaces.length < MAX_WORKSPACES && (
            <button
              type="button"
              aria-label="Add workspace"
              data-add
              className="desktop-workspace"
              onClick={() => {
                const n = doc.workspaces.length
                setDocument((d) => addWorkspace(d, store.getState().next.id))
                show(n)
                setRemoving(undefined)
              }}
            >
              <span data-new className="desktop-workspace-picture">
                <Plus aria-hidden className="size-6" />
              </span>
              <span className="block pt-2 text-xs font-medium text-muted-foreground">New workspace</span>
            </button>
          )}
        </div>
        {ws && (
          <>
            <label className="flex flex-col gap-2 text-xs font-medium text-muted-foreground">
              Workspace name
              <Input
                aria-label="Workspace name"
                value={ws.name ?? ''}
                placeholder={name}
                className="desktop-search"
                onChange={(e) =>
                  setDocument((d) => ({
                    ...d,
                    workspaces: d.workspaces.map((w, n) => (n === shown ? { ...w, name: e.target.value } : w)),
                  }))
                }
              />
            </label>
            {/* The only workspace is neither moved nor removed: there is nowhere for it, or for what it holds, to go. */}
            {doc.workspaces.length > 1 && (
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" disabled={shown === 0} className={`${big} ${tint}`} onClick={() => move(shown - 1)}>
                  <ArrowLeft aria-hidden />
                  Move left
                </Button>
                <Button variant="ghost" disabled={shown === doc.workspaces.length - 1} className={`${big} ${tint}`} onClick={() => move(shown + 1)}>
                  Move right
                  <ArrowRight aria-hidden />
                </Button>
                <Button
                  variant="destructive"
                  className={`${big} ml-auto max-sm:w-full`}
                  onClick={() => {
                    // Asked of the saved workspace: what a hidden entry left in it moves with the rest.
                    const saved = store.getState().doc.workspaces[shown]
                    if (saved.home.length || saved.windows.length || saved.closed?.length || saved.previous?.length) setRemoving(saved.id)
                    else remove(saved.id)
                  }}
                >
                  <Trash2 aria-hidden />
                  Remove workspace
                </Button>
              </div>
            )}
            {/* Asked in an alert dialog, which keeps the keyboard until it is answered; Escape or Cancel keeps the workspace. */}
            <AlertDialog open={!!askedName} onOpenChange={(v) => !v && setRemoving(undefined)}>
              <AlertDialogContent>
                <AlertDialogTitle>Remove {askedName}?</AlertDialogTitle>
                <AlertDialogDescription>Its windows, cards and icons move to the workspace beside it.</AlertDialogDescription>
                <div className="mt-4 flex justify-end gap-2">
                  <AlertDialogCancel asChild>
                    <Button variant="ghost" className={big}>Cancel</Button>
                  </AlertDialogCancel>
                  <AlertDialogAction asChild>
                    <Button variant="destructive" className={big} onClick={() => removing && remove(removing)}>
                      Remove workspace
                    </Button>
                  </AlertDialogAction>
                </div>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
