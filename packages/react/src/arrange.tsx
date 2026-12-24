// Arrangement uses the same workspace actions on a phone and a wide desktop.
import { view } from './view.ts'
import { useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { Plus, X } from 'lucide-react'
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
import { sameGroup } from './core/workspace.ts'
import { Tile } from './tile.tsx'
import { FolderFace } from './folder.tsx'
import { entryOf, nameOf, ofIcon } from './listed.ts'
import { insetsFor } from './shell.ts'
import { HomeContext } from './home.tsx'
import { useDesktop, useNarrow, keyAt } from './store.ts'

const button = 'desktop-tool'
type Pick = 'open' | 'cards'
const title = (mode: Pick) => (mode === 'cards' ? 'Add a card' : 'Apps')

export function EditBar({ done = true }: { done?: boolean }) {
  const { store, shell } = useDesktop(),
    narrow = useNarrow()
  const insets = insetsFor(shell, true)
  const [cards, setCards] = useState(false)
  return (
    <>
      <div
        role="toolbar"
        aria-label="Edit Home"
        className="home-edit-controls"
        style={narrow ? undefined : { top: insets.top + 8, left: insets.left + 16 }}
      >
        <button
          type="button"
          aria-label="Add card"
          className={`${button} desktop-round glass`}
          onClick={() => setCards(true)}
        >
          <Plus aria-hidden className="size-5" />
        </button>
        {done && (
          <button type="button" className={`${button} glass`} onClick={() => store.getState().setEditing(false)}>
            Done
          </button>
        )}
      </div>
      {cards && <AppPicker mode="cards" close={() => setCards(false)} />}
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
    narrow = useNarrow()
  const ws = useStore(store, (s) => s.visible.workspaces[s.shown] ?? s.next)
  const [query, setQuery] = useState(''),
    [offset, setOffset] = useState(0),
    [lifted, setLifted] = useState(false)
  const el = useRef<HTMLDivElement>(null),
    opener = useRef<HTMLElement | null>(null),
    launching = useRef(false)
  const swipe = useRef<{ id: number; y: number; distance: number }>(undefined),
    dragged = useRef(false)
  useEffect(() => {
    if (visible) {
      setQuery('')
      setOffset(0)
    }
  }, [visible])
  useEffect(() => {
    if (visible) setLifted(!!home?.dragging)
  }, [visible, home?.dragging])
  const apps = listed.filter((l) => l.name.toLowerCase().includes(query.trim().toLowerCase()))
  const dispatch = store.getState().dispatch
  // A card of the app picked, as that app's.
  const card = (item: Item, entry: string) => {
    dispatch(keyAt(store.getState(), shown), { type: 'open', item, entry, mode: 'card', viewport: { w: view.w, h: view.h } })
    close()
  }
  const search = (
    <div className="shrink-0 px-5 pb-5">
      <Input
        aria-label="Find apps"
        placeholder="Search apps"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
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
              <button
                type="button"
                aria-label="Close apps"
                className={`${button} desktop-round shrink-0`}
                onClick={close}
              >
                <X aria-hidden className="size-5" />
              </button>
            )}
          </header>
        )}
        {!narrow && search}
        <div
          className={`desktop-picker-scroll min-h-0 overflow-y-auto overscroll-contain px-5 ${narrow ? 'pb-4' : 'pb-6'}`}
        >
          {mode !== 'cards' ? (
            <div className="grid grid-cols-4 content-start gap-x-3 gap-y-6 sm:grid-cols-6">
              {apps.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  data-app-icon={l.id}
                  data-app-source="drawer"
                  aria-label={l.name}
                  className="desktop-app"
                  onClick={() => {
                    launching.current = true
                    open?.({ address: l.address }, l.id)
                  }}
                >
                  <Tile {...l} size="size-[60px]" />
                  <span className="desktop-app-name">{l.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {apps.map((l) => {
                const item = { address: l.address },
                  added = ws.open.some((o) => sameGroup(o, { item, entry: l.id }, 'card'))
                return (
                  <section key={l.id} className="desktop-app-row">
                    <div className="flex items-center gap-3">
                      <Tile {...l} size="size-12" />
                      <span className="min-w-0 flex-1 font-semibold">{l.name}</span>
                    </div>
                    <div className="mt-2 flex flex-col gap-1">
                      <button
                        type="button"
                        disabled={added}
                        aria-label={`Add ${l.name} card`}
                        className={`${button} justify-between text-left`}
                        onClick={() => card(item, l.id)}
                      >
                        <span>{l.name}</span>
                        <span>{added ? 'Added' : <Plus aria-hidden className="size-4" />}</span>
                      </button>
                    </div>
                  </section>
                )
              })}
            </div>
          )}
          {!apps.length && <p className="py-8 text-center text-sm text-white/70">No apps found.</p>}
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
          <button type="button" aria-label="Close workspaces" className={`${button} desktop-round`} onClick={close}>
            <X aria-hidden className="size-5" />
          </button>
        </header>
        <div className="flex gap-3 overflow-x-auto py-2">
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
                    const l = entryOf(listed, of)
                    return (
                      <Tile
                        key={i.id}
                        {...l}
                        name={nameOf(listed, of)}
                        tile={of.item.icon ?? l?.tile}
                        size="size-6"
                      />
                    )
                  })}
                  {w.open
                    .filter((o) => o.mode === 'card')
                    .slice(0, 2)
                    .map((o) => (
                      <span key={o.id} className="col-span-3 h-9 rounded-md bg-white/25" />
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
              className="desktop-workspace"
              onClick={() => {
                const n = doc.workspaces.length
                setDocument((d) => addWorkspace(d, store.getState().next.id))
                show(n)
                setRemoving(undefined)
              }}
            >
              <span className="desktop-workspace-picture grid place-items-center border border-dashed border-white/30 text-3xl">
                <Plus aria-hidden className="size-8" />
              </span>
              <span className="block pt-2 text-xs">New workspace</span>
            </button>
          )}
        </div>
        {ws && (
          <>
            <label className="flex flex-col gap-2 text-xs text-white/70">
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
            <div className="flex gap-2">
              <button
                type="button"
                disabled={shown === 0}
                className={`${button} flex-1`}
                onClick={() => move(shown - 1)}
              >
                Move left
              </button>
              <button
                type="button"
                disabled={shown === doc.workspaces.length - 1}
                className={`${button} flex-1`}
                onClick={() => move(shown + 1)}
              >
                Move right
              </button>
            </div>
            {/* Asked in an alert dialog, which keeps the keyboard until it is answered; Escape or Cancel keeps the workspace. */}
            <AlertDialog open={!!askedName} onOpenChange={(v) => !v && setRemoving(undefined)}>
              <AlertDialogContent>
                <AlertDialogTitle>Remove {askedName}?</AlertDialogTitle>
                <AlertDialogDescription>Its windows, cards and icons move to the workspace beside it.</AlertDialogDescription>
                <div className="flex justify-end gap-2">
                  <AlertDialogCancel asChild>
                    <Button variant="ghost">Cancel</Button>
                  </AlertDialogCancel>
                  <AlertDialogAction asChild>
                    <Button variant="destructive" onClick={() => removing && remove(removing)}>
                      Remove workspace
                    </Button>
                  </AlertDialogAction>
                </div>
              </AlertDialogContent>
            </AlertDialog>
            <button
                type="button"
                // The only workspace is not removed: there is nowhere for what it holds to go.
                disabled={doc.workspaces.length < 2}
                className={`${button} text-white/65`}
                onClick={() => {
                  // Asked of the saved workspace: what a hidden entry left in it moves with the rest.
                  const saved = store.getState().doc.workspaces[shown]
                  if (saved.home.length || saved.open.length || saved.closed?.length || saved.previous?.length) setRemoving(saved.id)
                  else remove(saved.id)
                }}
              >
                Remove workspace
              </button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
