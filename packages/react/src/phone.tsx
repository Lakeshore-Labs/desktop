// Phone workspaces stay behind full-screen apps. Closing a view keeps its DOM until the phone
// unmounts, so reopening an app resumes its page and unfinished input.
import { rectOf, view as desktopView } from './view.ts'
import { Minimize2 } from 'lucide-react'
import { Activity, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { Button } from './ui/button.tsx'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog.tsx'
import type { Action, Of, Open } from './core/index.ts'
import { Tile } from './tile.tsx'
import { entryOf, iconOpen, nameOf, ofIcon, iconTile, pageAddress } from './listed.ts'
import { reduced } from './animate.ts'
import { keyAt, useDesktop, windowAt, WorkspaceContext, pageOf } from './store.ts'
import { HomeContext } from './home.tsx'
import { drawnThings, FolderFace, useOpenIcon } from './folder.tsx'
import { Content } from './content.tsx'
import { WindowMenu } from './windows.tsx'
import { PageButtons, usePage } from './window.tsx'
import type { Rect } from './desktop.tsx'
import { Badged, says, useBadge } from './badge.tsx'
import { AppPicker, EditBar, Workspaces } from './arrange.tsx'

// A full-screen view kept mounted: of a window, by its workspace and id.
type View = { key: string; windowId: string; workspace: string }

/** The phone's home; status is the host's slot, an account's avatar and its menu say, beside the pages' controls. */
export function Phone({ status }: { status?: ReactNode }) {
  const { store, shown, editing, listed, folder: folders } = useDesktop()
  // One dock for every workspace, as iOS's.
  const dock = useStore(store, (s) => s.visible.dock) ?? []
  const full = useStore(store, (s) => s.full),
    setFull = store.getState().setFull
  const { drawer, apps: setDrawer, openFolder } = useContext(HomeContext)!
  const [workspaces, setWorkspaces] = useState(false),
    [views, setViews] = useState<View[]>([])
  const allApps = useRef<HTMLButtonElement>(null),
    launcher = useRef<HTMLElement | null>(null),
    controls = useRef<HTMLDivElement>(null)
  const doc = useStore(store, (s) => s.visible)
  // A window as it is shown: one whose entry is hidden is none.
  const shownAs = (v: { workspace: string; windowId: string }) => windowAt({ doc }, v.workspace, v.windowId)
  // A view's key, its workspace and window together, as one string no two pairs share; none once that window is gone.
  const active = full && shownAs(full) && JSON.stringify([full.workspace, full.windowId])
  const removedActive = !!full && !active
  // A view is there while its window is shown.
  const kept = views.filter(shownAs)
  if (active && !kept.some((v) => v.key === active)) setViews([...kept, { key: active, ...full! }])
  else if (kept.length !== views.length) setViews(kept)

  useLayoutEffect(() => {
    if (removedActive) {
      setFull()
      queueMicrotask(() => allApps.current?.focus())
    }
  }, [removedActive, setFull])
  useLayoutEffect(() => {
    const el = controls.current!,
      desktop = el.closest<HTMLElement>('[data-desktop]')!
    const measure = () => desktop.style.setProperty('--home-bottom', `${rectOf(el).height}px`)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(el)
    return () => {
      observer.disconnect()
      desktop.style.removeProperty('--home-bottom')
    }
  }, [])
  useEffect(() => () => setFull(), [setFull])
  useEffect(() => {
    const remember = (e: MouseEvent) => {
      if (store.getState().full) return
      const button = (e.target as Element).closest<HTMLElement>('button')
      if (button && !button.closest('dialog, [role=dialog], [data-full]')) launcher.current = button
    }
    document.addEventListener('click', remember, true)
    return () => document.removeEventListener('click', remember, true)
  }, [store])
  const openIcon = useOpenIcon(),
    badge = useBadge()
  // An app or a file tapped is shown full screen, as iOS shows one: its last window brought forward, else one opened.
  const openFull = (of: Of) => {
    // A page of its own is gone to, as from an icon (folder.tsx).
    const page = pageAddress(listed, of)
    if (page) return location.assign(page)
    const s = store.getState(),
      windows = s.visible.workspaces[s.shown]?.windows ?? [],
      done = s.dispatch(keyAt(s, s.shown), iconOpen(listed, windows, of, { w: desktopView.w, h: desktopView.h }))
    const o = done?.id ? windowAt(store.getState(), done.workspace, done.id) : undefined
    if (o) setFull({ workspace: done!.workspace, windowId: o.id })
  }
  const home = () => {
    setFull()
    launcher.current?.focus({ preventScroll: true })
    if (document.activeElement !== launcher.current) allApps.current?.focus({ preventScroll: true })
  }

  return (
    <>
      {editing && <EditBar />}
      <div ref={controls} className="phone-controls">
        <div className="phone-pages">
          <div role="tablist" aria-label="Pages" className="flex items-center">
            {doc.workspaces.map((w, i) => (
              <button
                key={w.id}
                type="button"
                role="tab"
                aria-selected={i === shown}
                aria-label={`Page ${i + 1}`}
                onClick={() => store.getState().show(i)}
                className="flex size-11 shrink-0 items-center justify-center"
              >
                <span
                  className={`h-[6px] rounded-full bg-white transition-all ${i === shown ? 'w-4 opacity-95' : 'w-[6px] opacity-40'}`}
                />
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Workspaces"
            className="desktop-tool desktop-round text-white/80"
            onClick={() => setWorkspaces(true)}
          >
            <svg aria-hidden viewBox="0 0 24 24" className="size-5 fill-none stroke-current stroke-[1.6]">
              <rect x="3" y="6" width="14" height="12" rx="3" />
              <path d="M8 3h10a3 3 0 0 1 3 3v8" />
            </svg>
          </button>
          {status && <div className="phone-status">{status}</div>}
        </div>
        <nav aria-label="Dock" className="phone-dock">
          <div data-app-dock="horizontal" className="glass phone-dock-surface">
            {dock.length > 0 && (
              <div className="phone-pins">
                {drawnThings(dock, folders !== null).map((icon) => {
                  if (icon.kind === 'folder')
                    return (
                      <button
                        key={icon.id}
                        type="button"
                        data-folder
                        data-icon-id={icon.id}
                        data-app-source="dock"
                        aria-haspopup="dialog"
                        aria-label={`${icon.name}, folder${says(badge(icon))}`}
                        onClick={() => openFolder(icon.id)}
                        className="desktop-app shrink-0"
                      >
                        <FolderFace folder={icon} size="size-[52px]" badge={badge(icon)} />
                      </button>
                    )
                  const of = ofIcon(listed, icon)
                  if (!of) return null
                  const entry = entryOf(listed, of),
                    name = nameOf(listed, of)
                  return (
                    <button
                      key={icon.id}
                      type="button"
                      data-app-icon={entry?.id ?? ''}
                      data-icon-id={icon.id}
                      data-app-source="dock"
                      aria-label={name + says(badge(icon))}
                      onClick={() => openIcon(icon)}
                      className="desktop-app shrink-0"
                    >
                      <Badged badge={badge(icon)} size="size-[52px]">
                        <Tile {...iconTile(listed, icon, of)} size="size-full" />
                      </Badged>
                    </button>
                  )
                })}
              </div>
            )}
            <button
              ref={allApps}
              data-app-launcher
              type="button"
              aria-label="All apps"
              aria-haspopup="dialog"
              onClick={() => {
                launcher.current = allApps.current
                setDrawer(true)
              }}
              className="phone-apps-button"
            >
              <span aria-hidden className="grid grid-cols-3 gap-1">
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i} className="size-1.5 rounded-sm bg-current" />
                ))}
              </span>
            </button>
          </div>
        </nav>
      </div>
      <AppPicker
        visible={drawer}
        close={() => setDrawer(false)}
        open={(item, entry) => {
          setDrawer(false)
          openFull({ item, entry })
        }}
      />
      {workspaces && <Workspaces close={() => setWorkspaces(false)} />}
      {kept.map((view) => (
        <Full
          key={view.key}
          view={view}
          open={shownAs(view)!}
          active={active === view.key}
          launcher={launcher.current ?? allApps.current}
          home={home}
        />
      ))}
    </>
  )
}

function Full({
  view,
  open,
  active,
  launcher,
  home,
}: {
  view: View
  open: Open
  active: boolean
  launcher: HTMLElement | null
  home(): void
}) {
  const { listed, store } = useDesktop()
  const n = useStore(store, (s) => pageOf(s, view.workspace))
  // An action from the view's window, while it is shown. A window it opens is known by its id, so the one shown full
  // screen after is the one it opened or brought back, and none where the action was not applied.
  const dispatch = (given: Action) => {
    const s = store.getState()
    if (!windowAt({ doc: s.visible }, view.workspace, view.windowId)) return
    const done = s.dispatch(view.workspace, given)
    if (!done?.id || !(given.type === 'open' || given.type === 'resume' || given.type === 'restore')) return
    const o = windowAt(store.getState(), done.workspace, done.id)
    if (o) store.getState().setFull({ workspace: done.workspace, windowId: o.id })
  }
  const name = open.title || nameOf(listed, open)
  const { page, loads } = usePage(open.item)
  const el = useRef<HTMLDivElement>(null),
    animation = useRef<Animation | undefined>(undefined)
  const [controls, setControls] = useState({ returned: false, menu: false })
  const [menu, setMenu] = useState<{ box: Rect; focus(): void }>()
  const closing = useRef(false)
  // Transforms leave the app's layout and iframe width unchanged throughout the transition.
  const small = () => {
    const target = launcher?.isConnected ? rectOf(launcher) : undefined
    return target?.width
      ? `translate(${target.x + target.width / 2 - desktopView.w / 2}px, ${target.y + target.height / 2 - desktopView.h / 2}px) scale(${Math.max(0.08, target.width / desktopView.w)})`
      : 'scale(.94)'
  }
  useLayoutEffect(() => () => animation.current?.cancel(), [active])
  useLayoutEffect(() => {
    if (!active) setMenu(undefined)
  }, [active])
  const enter = () => {
    closing.current = false
    const d = el.current!
    d.focus()
    if (!reduced())
      animation.current = d.animate(
        [
          { transform: small(), opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
      )
  }
  const back = () => {
    if (!active || closing.current) return
    closing.current = true
    animation.current?.cancel()
    const d = el.current!
    if (reduced()) return home()
    const a = d.animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: small(), opacity: 0 },
      ],
      { duration: 230, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' },
    )
    animation.current = a
    a.finished.then(home, () => {}) // changing apps or leaving phone mode cancels the return
  }
  return (
    <Dialog
      open={active}
      onOpenChange={(open) => {
        if (!open) back()
      }}
    >
      <Activity mode={active ? 'visible' : 'hidden'}>
        <DialogContent
          ref={el}
          forceMount
          showCloseButton={false}
          data-full
          data-active={active ? '' : undefined}
          aria-label={name}
          aria-describedby={undefined}
          className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-background p-0 text-foreground outline-none top-0 left-0 translate-x-0 translate-y-0 rounded-none ring-0 sm:max-w-none animate-none! block"
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            enter()
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            launcher?.focus({ preventScroll: true })
          }}
        >
          <DialogTitle className="sr-only">{name}</DialogTitle>
          <div className="flex h-full flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            {!controls.menu && (
              <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-card pl-4 pr-2">
                <span className="truncate text-sm font-semibold">{name}</span>
                <div className="flex items-center gap-1">
                  {page && <PageButtons name={name} page={page} />}
                  <WindowMenu of={open} workspace={view.workspace} />
                  {!controls.returned && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-11 min-h-11 min-w-11 shrink-0 rounded-full"
                      aria-label="Return to workspace"
                      title="Return to workspace"
                      onClick={back}
                    >
                      <Minimize2 aria-hidden size={20} />
                    </Button>
                  )}
                </div>
              </header>
            )}
            <div className="min-h-0 flex-1 overflow-auto">
              <WorkspaceContext value={{ n, key: view.workspace }}>
                <Content
                  key={loads}
                  open={open}
                  front={active}
                  onReturn={back}
                  onReturnControl={(shown, windowMenu) => {
                    setControls({ returned: shown, menu: shown && !!windowMenu })
                    if (!shown) setMenu(undefined)
                  }}
                  onWindowMenu={(box, focus) => setMenu({ box, focus })}
                  dispatch={dispatch}
                />
              </WorkspaceContext>
            </div>
            {menu && <WindowMenu of={open} workspace={view.workspace} anchor={{ ...menu, close: () => setMenu(undefined) }} />}
          </div>
        </DialogContent>
      </Activity>
    </Dialog>
  )
}
