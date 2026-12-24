import { view } from './view.ts'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from 'zustand'
import { AppWindow, ArrowRightToLine, History, LayoutGrid, Move, Plus, RotateCcw, Scaling, SquarePlus, X } from 'lucide-react'
import { Button } from './ui/button.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from './ui/dropdown-menu.tsx'
import { entryKey, MAX_WORKSPACES, previousWindows, type Of } from './core/index.ts'
import { entryOf, nameOf } from './listed.ts'
import { useDesktop, useNarrow, pageOf } from './store.ts'
import type { Rect } from './desktop.tsx'

/** The commands on an app's windows. `of` is a window, or an item with the entry it is opened as: the entry is never
 * worked out from the address here, which a window may have left. */
export function WindowCommands({
  of,
  workspace,
  finish,
  keyboard,
}: {
  of: Of
  workspace: string
  finish(): void
  /** A floating window's Move and Resize by the keyboard, as GNOME's window menu has them. */
  keyboard?: { move(): void; resize(): void }
}) {
  const { store, listed } = useDesktop(),
    narrow = useNarrow()
  // The workspace by its key: a command chosen later acts on it wherever it is by then.
  const doc = useStore(store, (s) => s.visible),
    ws = doc.workspaces.find((w) => w.id === workspace)
  if (!ws) return null
  const { item } = of,
    entry = entryOf(listed, of),
    name = nameOf(listed, of)
  const windows = doc.workspaces.flatMap((w, at) =>
    w.windows.filter((o) => entryKey(o) === entryKey(of)).map((o) => ({ o, at, key: w.id })),
  )
  const recent = (ws.closed ?? []).filter((o) => entryKey(o) === entryKey(of)).toReversed()
  const previous = previousWindows(ws, of)
  const focus = (key: string, id: string) => {
    const s = store.getState(),
      done = s.dispatch(key, { type: 'focus', id })
    if (done) {
      s.show(pageOf(store.getState(), done.workspace))
      s.setOverview(false)
      if (narrow) s.setFull({ workspace: done.workspace, windowId: id })
    }
    finish()
  }
  // The window it opened or brought back is the one it says, shown; none where it was not applied.
  const action = (kind: 'open' | 'restore' | 'resume', id?: string) => {
    const s = store.getState()
    const done =
      kind === 'open'
        ? s.dispatch(workspace, {
            type: 'open',
            item: entry ? { address: entry.address } : item,
            entry: of.entry,
            newWindow: true,
            viewport: { w: view.w, h: view.h },
          })
        : kind === 'restore'
          ? s.dispatch(workspace, { type: 'restore', item, entry: of.entry, id })
          : s.dispatch(workspace, { type: 'resume', item, entry: of.entry })
    if (done?.id) focus(done.workspace, done.id)
    else finish()
  }
  // The window itself where `of` is one open here: its own commands, to move it to another workspace, as a window menu's
  // Move to Workspace does (GNOME, Windows), and its keyboard Move and Resize.
  const self = 'id' in of && typeof of.id === 'string' ? ws.windows.find((o) => o.id === of.id) : undefined
  const moveTo = (key: string) => {
    if (self) store.getState().moveToWorkspace(workspace, key, { id: self.id })
    finish()
  }
  return (
    <>
      {self && keyboard && (
        <>
          <DropdownMenuItem onSelect={keyboard.move}><Move />Move</DropdownMenuItem>
          <DropdownMenuItem onSelect={keyboard.resize}><Scaling />Resize</DropdownMenuItem>
        </>
      )}
      {self &&
        doc.workspaces.map(
          (w, at) =>
            w.id !== workspace && (
              <DropdownMenuItem key={`to:${w.id}`} onSelect={() => moveTo(w.id)}>
                <ArrowRightToLine />
                Move to {w.name || `Workspace ${at + 1}`}
              </DropdownMenuItem>
            ),
        )}
      {self && doc.workspaces.length < MAX_WORKSPACES && (
        <DropdownMenuItem onSelect={() => moveTo(store.getState().next.id)}><SquarePlus />Move to a new workspace</DropdownMenuItem>
      )}
      {self && <DropdownMenuSeparator />}
      {entry?.multiple && <DropdownMenuItem onSelect={() => action('open')}><Plus />New window</DropdownMenuItem>}
      {windows.map(({ o, at, key }) => {
        const subtitle = [o.detail, key !== workspace && `Workspace ${at + 1}`, o.minimised && 'Minimised'].filter(Boolean)
        return (
          <DropdownMenuItem key={o.id} onSelect={() => focus(key, o.id)}>
            <AppWindow />
            <span className="min-w-0">
              <span className="block truncate">{o.title || nameOf(listed, o)}</span>
              {subtitle.length > 0 && <small className="block truncate font-normal text-muted-foreground">{subtitle.join(' · ')}</small>}
            </span>
          </DropdownMenuItem>
        )
      })}
      {!narrow && windows.length > 0 && (
        <DropdownMenuItem
          onSelect={() => {
            store.getState().show(pageOf(store.getState(), workspace))
            store.getState().setOverview(true)
            finish()
          }}
        >
          <LayoutGrid />
          Show all windows
        </DropdownMenuItem>
      )}
      {previous.length > 0 && (
        <DropdownMenuItem onSelect={() => action('resume')}><RotateCcw />Restore previous windows</DropdownMenuItem>
      )}
      {recent.length > 0 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Recently closed</DropdownMenuLabel>
          <div className="max-h-40 overflow-auto">
            {recent.map((o) => (
              <DropdownMenuItem key={o.id} onSelect={() => action('restore', o.id)}>
                <History />
                <span className="min-w-0">
                  <span className="block truncate">{o.title || nameOf(listed, o)}</span>
                  {o.detail && <small className="block truncate font-normal text-muted-foreground">{o.detail}</small>}
                </span>
              </DropdownMenuItem>
            ))}
          </div>
        </>
      )}
      {windows.some((w) => w.key === workspace) && (
        <DropdownMenuItem
          onSelect={() => {
            store.getState().dispatch(workspace, { type: 'quit', item, entry: of.entry })
            if (narrow) store.getState().setFull()
            finish()
          }}
        >
          <X />
          <span className="truncate">Close all {name} windows here</span>
        </DropdownMenuItem>
      )}
    </>
  )
}

export function WindowMenu({
  of,
  workspace,
  anchor,
  keyboard,
}: {
  keyboard?: { move(): void; resize(): void }
  of: Of
  /** The key of the workspace whose windows it commands. */
  workspace: string
  anchor?: { box: Rect; close(): void; focus(): void }
}) {
  const { listed } = useDesktop(),
    [show, setShow] = useState(false),
    name = nameOf(listed, of)
  const close = () => {
    setShow(false)
    anchor?.close()
  }
  const trigger = (
    <DropdownMenuTrigger asChild>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Windows for ${name}`}
        title={`Windows for ${name}`}
        aria-hidden={anchor ? true : undefined}
        tabIndex={anchor ? -1 : undefined}
        style={
          anchor
            ? {
                position: 'fixed',
                left: anchor.box.x,
                top: anchor.box.y,
                width: anchor.box.width,
                height: anchor.box.height,
                opacity: 0,
                pointerEvents: 'none',
              }
            : undefined
        }
      >
        ⋯
      </Button>
    </DropdownMenuTrigger>
  )
  return (
    <DropdownMenu
      open={!!anchor || show}
      onOpenChange={(open) => {
        setShow(open)
        if (!open) anchor?.close()
      }}
    >
      {anchor ? createPortal(trigger, view.el!) : trigger}
      <DropdownMenuContent
        className="w-72"
        align="end"
        onCloseAutoFocus={
          anchor
            ? (e) => {
                e.preventDefault()
                anchor.focus()
              }
            : undefined
        }
      >
        <DropdownMenuLabel>{name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <WindowCommands of={of} workspace={workspace} finish={close} keyboard={keyboard} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
