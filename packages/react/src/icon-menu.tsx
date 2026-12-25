// The menu of an icon or a folder, on Home, in the dock, in a folder and in the launcher: everything a drag does can be
// done from it. A host may give its own in its place (`iconMenu` of `Desktop`), and its own may hold this one.
import { useContext, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useStore } from 'zustand'
import { ArrowUpRight, CircleMinus, FolderOpen, FolderOutput, FolderPlus, House, Pencil, Pin, PinOff, SquareArrowOutUpRight, SquarePlus, Ungroup, Zap } from 'lucide-react'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from './ui/dropdown-menu.tsx'
import type { DockThing, Folder, Icon } from './core/index.ts'
import { findThing, flat, standsIn, thingsIn } from './core/home.ts'
import { FolderFace, useOpenIcon } from './folder.tsx'
import { HomeContext } from './home.tsx'
import { entryOf, iconTile, isApp, isThing, nameOf, ofIcon, type Shortcut } from './listed.ts'
import { useDesktop, useNarrow } from './store.ts'
import { groupable, groupAll, removeAll } from './selection.ts'
import { Tile } from './tile.tsx'
import { WindowCommands } from './windows.tsx'

/** `of`: the folder or the icon it is of; an app in the launcher is an icon of no id. `workspace`: the key of the one shown. */
export type IconMenuProps = {
  of: Folder | (Omit<Icon, 'id'> & { id?: string })
  workspace: string
  /** All those selected, where it is one of several: the menu is of them all. */
  several?: DockThing[]
  close(): void
  /** Drawn after its own items. */
  children?: ReactNode
}

export function IconMenu(props: IconMenuProps) {
  return props.several ? <SelectedMenu several={props.several}>{props.children}</SelectedMenu> : <OneMenu {...props} />
}

function SelectedMenu({ several, children }: { several: DockThing[]; children?: ReactNode }) {
  const { store, shell, folder: folders } = useDesktop(),
    { announce } = useContext(HomeContext)!
  const n = several.length
  return (
    <>
      {folders !== null && groupable(several) && (
        <DropdownMenuItem
          onSelect={() => {
            if (!groupAll(store, several, shell.labels?.folder)) return
            store.getState().select([])
            announce(`${n} icons grouped`)
          }}
        >
          <FolderPlus />
          Group {n} icons
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        onSelect={() => {
          announce(`${removeAll(store, several)} icons removed from Home`)
          store.getState().select([])
        }}
      >
        <CircleMinus />
        Remove {n} icons from Home
      </DropdownMenuItem>
      {children}
    </>
  )
}

function OneMenu({ of, workspace, close, children }: IconMenuProps) {
  const { store, listed, shell, folder: folders } = useDesktop(),
    narrow = useNarrow(),
    { openFolder, announce } = useContext(HomeContext)!,
    open = useOpenIcon()
  const doc = useStore(store, (s) => s.visible)
  const home = store.getState().home
  if (of.kind === 'folder')
    return (
      <>
        <DropdownMenuItem onSelect={() => openFolder(of.id)}>
          <FolderOpen />
          Open
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openFolder(of.id, true)}>
          <Pencil />
          Rename
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => home({ type: 'ungroup', id: of.id }) && announce(`${of.name} ungrouped`)}>
          <Ungroup />
          Ungroup
        </DropdownMenuItem>
        {children}
      </>
    )
  const what = ofIcon(listed, of)
  if (!what) return null
  const name = nameOf(listed, what),
    entry = entryOf(listed, what)
  // Where it stands, and its folder; and the icon there is of it on Home and in the dock, the one the menu is of where it
  // stands there itself.
  const own = of.id === undefined ? undefined : findThing(doc, of.id),
    place = own && standsIn(doc, own.thing.id),
    within = own && 'folder' in own.in ? own.in.folder : undefined
  const docked = !!place && 'dock' in place
  const there = flat(doc.workspaces.find((w) => w.id === (place && 'workspace' in place ? place.workspace : workspace))?.home ?? [])
  const placed = own && !docked ? own.thing : there.find((t) => isThing(listed, t, of)),
    pinned = own && docked ? own.thing : flat(doc.dock ?? []).find((t) => isThing(listed, t, of))
  const beside = own && place ? (thingsIn(doc, place) ?? []).filter((t): t is DockThing => t.kind !== 'card' && t.id !== of.id && t.id !== within) : []
  const nameIn = (t: DockThing) => {
    if (t.kind === 'folder') return t.name
    const its = ofIcon(listed, t)
    return its ? nameOf(listed, its) : ''
  }
  // The app itself is kept by its entry alone.
  const { id: _, cells: __, ...thing } = of
  const kept: Omit<Icon, 'id'> = isApp(listed, of) ? { kind: 'icon', entry: of.entry } : thing
  // The app's own icon offers its shortcuts, first; a shortcut's icon does what it does, and is no window's.
  const shortcuts = isApp(listed, of) ? (entry?.shortcuts ?? []) : []
  const iconOfShortcut = (shortcut: string) => ({ kind: 'icon' as const, entry: of.entry, shortcut })
  const onHome = (shortcut: string) => there.some((t) => isThing(listed, t, iconOfShortcut(shortcut)))
  const addable = shortcuts.filter((s) => !onHome(s.id))
  // The menu is gone before it is done, and the folder it is in, as for a click there: an open one takes the focus back
  // from what a host's shortcut gives it to.
  const away = (icon: Icon) => {
    flushSync(() => {
      close()
      openFolder()
    })
    open(icon)
  }
  return (
    <>
      {shortcuts.map((s) => (
        <DropdownMenuItem key={s.id} data-shortcut={s.id} data-shortcut-of={entry!.id} onSelect={() => away({ ...iconOfShortcut(s.id), id: '' })}>
          <ShortcutIcon of={s} />
          {s.name}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      {entry && of.shortcut === undefined ? (
        <WindowCommands of={what} workspace={workspace} finish={close} />
      ) : (
        <DropdownMenuItem onSelect={() => away({ ...of, id: of.id ?? '' })}>
          <SquareArrowOutUpRight />
          Open
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      {folders !== null && beside.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <FolderPlus />
            Group with
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 max-w-[min(16rem,var(--radix-dropdown-menu-content-available-width))] overflow-y-auto">
            {beside.map((t) => {
              const its = t.kind === 'icon' ? ofIcon(listed, t) : undefined
              return (
                <DropdownMenuItem
                  key={t.id}
                  onSelect={() => {
                    if (home({ type: 'group', icon: of.id!, onto: t.id, name: shell.labels?.folder }))
                      announce(t.kind === 'folder' ? `${name} added to ${t.name}` : `${name} grouped with ${nameIn(t)}`)
                  }}
                >
                  {t.kind === 'folder' ? <FolderFace folder={t} size="size-6 [--tile-r:7px]" /> : its && <Tile {...iconTile(listed, t, its)} size="size-6 [--tile-r:7px]" />}
                  <span className="truncate">{nameIn(t)}</span>
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {addable.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <SquarePlus />
            Add shortcut to Home
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 max-w-[min(16rem,var(--radix-dropdown-menu-content-available-width))] overflow-y-auto">
            {addable.map((s) => (
              <DropdownMenuItem
                key={s.id}
                onSelect={() => home({ type: 'add', to: { workspace }, thing: iconOfShortcut(s.id) }) && announce(`${s.name} added to Home`)}
              >
                <ShortcutIcon of={s} />
                {s.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {within && (
        <DropdownMenuItem onSelect={() => home({ type: 'move', id: of.id!, to: place! }) && announce(`${name} taken out of its folder`)}>
          <FolderOutput />
          Remove from folder
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        onSelect={() => {
          // Said only where the document changed: an add that found one there already adds nothing.
          const was = store.getState().doc
          if (placed) home({ type: 'remove', id: placed.id })
          else home({ type: 'add', to: { workspace }, thing: kept })
          if (store.getState().doc !== was) announce(`${name} ${placed ? 'removed from' : 'added to'} Home`)
        }}
      >
        {placed ? <CircleMinus /> : <House />}
        {placed ? 'Remove from Home' : 'Add to Home'}
      </DropdownMenuItem>
      {(narrow || shell.layout.list === 'pinned') && (
        <DropdownMenuItem
          onSelect={() => {
            if (home(pinned ? { type: 'remove', id: pinned.id } : { type: 'add', to: { dock: true }, thing: kept }))
              announce(`${name} ${pinned ? 'removed from' : 'added to'} Dock`)
          }}
        >
          {pinned ? <PinOff /> : <Pin />}
          {pinned ? 'Remove from Dock' : 'Add to Dock'}
        </DropdownMenuItem>
      )}
      {children}
    </>
  )
}

// A shortcut's own picture or glyph beside its name; else a sign of what it does: opens something, or does it at once.
const ShortcutIcon = ({ of }: { of: Shortcut }) =>
  typeof of.icon === 'string' ? <Tile name={of.name} tile={of.icon} size="size-4 [--tile-r:4px]" /> : of.icon ? <>{of.icon}</> : 'run' in of ? <Zap /> : <ArrowUpRight />
