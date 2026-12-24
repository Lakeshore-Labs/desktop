// The menu of an icon or a folder, on Home, in the dock, in a folder and in the launcher: everything a drag does can be
// done from it. A host may give its own in its place (`iconMenu` of `Desktop`), and its own may hold this one.
import { useContext, type ReactNode } from 'react'
import { useStore } from 'zustand'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from './ui/dropdown-menu.tsx'
import type { DockThing, Folder, Icon } from './core/index.ts'
import { findThing, flat, standsIn, thingsIn } from './core/home.ts'
import { useOpenIcon } from './folder.tsx'
import { HomeContext } from './home.tsx'
import { entryOf, isApp, isIcon, nameOf, ofIcon } from './listed.ts'
import { useDesktop, useNarrow } from './store.ts'
import { Tile } from './tile.tsx'
import { WindowCommands } from './windows.tsx'

/** `of`: the folder or the icon it is of; an app in the launcher is an icon of no id. `workspace`: the key of the one shown. */
export type IconMenuProps = {
  of: Folder | (Omit<Icon, 'id'> & { id?: string })
  workspace: string
  close(): void
  /** Drawn after its own items. */
  children?: ReactNode
}

export function IconMenu({ of, workspace, close, children }: IconMenuProps) {
  const { store, listed, shell, folder: folders } = useDesktop(),
    narrow = useNarrow(),
    { openFolder, announce } = useContext(HomeContext)!,
    open = useOpenIcon()
  const doc = useStore(store, (s) => s.visible)
  const home = store.getState().home
  if (of.kind === 'folder')
    return (
      <>
        <DropdownMenuLabel>{of.name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openFolder(of.id)}>Open</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openFolder(of.id, true)}>Rename</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => home({ type: 'ungroup', id: of.id }) && announce(`${of.name} ungrouped`)}>Ungroup</DropdownMenuItem>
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
  const placed = own && !docked ? own.thing : there.find((t) => isIcon(listed, t, of)),
    pinned = own && docked ? own.thing : flat(doc.dock ?? []).find((t) => isIcon(listed, t, of))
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
  const onHome = (shortcut: string) => there.some((t) => isIcon(listed, t, iconOfShortcut(shortcut)))
  return (
    <>
      <DropdownMenuLabel>{entry && isApp(listed, of) ? entry.name : name}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {shortcuts.map((s) => (
        <DropdownMenuItem key={s.id} data-shortcut={s.id} data-shortcut-of={entry!.id} onSelect={() => open({ ...iconOfShortcut(s.id), id: '' })}>
          {s.icon && <Tile name={s.name} tile={s.icon} size="size-5" />}
          {s.name}
        </DropdownMenuItem>
      ))}
      {shortcuts.some((s) => !onHome(s.id)) && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Add shortcut to Home</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
            {shortcuts
              .filter((s) => !onHome(s.id))
              .map((s) => (
                <DropdownMenuItem
                  key={s.id}
                  onSelect={() => home({ type: 'add', to: { workspace }, thing: iconOfShortcut(s.id) }) && announce(`${s.name} added to Home`)}
                >
                  {s.name}
                </DropdownMenuItem>
              ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {shortcuts.length > 0 && <DropdownMenuSeparator />}
      {entry && of.shortcut === undefined ? (
        <WindowCommands of={what} workspace={workspace} finish={close} />
      ) : (
        <DropdownMenuItem onSelect={() => open({ ...of, id: of.id ?? '' })}>Open</DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      {folders !== null && beside.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Group with</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
            {beside.map((t) => (
              <DropdownMenuItem
                key={t.id}
                onSelect={() => {
                  if (home({ type: 'group', icon: of.id!, onto: t.id, name: shell.labels?.folder }))
                    announce(t.kind === 'folder' ? `${name} added to ${t.name}` : `${name} grouped with ${nameIn(t)}`)
                }}
              >
                {nameIn(t)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {within && (
        <DropdownMenuItem onSelect={() => home({ type: 'move', id: of.id!, to: place! }) && announce(`${name} taken out of its folder`)}>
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
        {placed ? 'Remove from Home' : 'Add to Home'}
      </DropdownMenuItem>
      {(narrow || shell.layout.list === 'pinned') && (
        <DropdownMenuItem
          onSelect={() => {
            if (home(pinned ? { type: 'remove', id: pinned.id } : { type: 'add', to: { dock: true }, thing: kept }))
              announce(`${name} ${pinned ? 'removed from' : 'added to'} Dock`)
          }}
        >
          {pinned ? 'Remove from Dock' : 'Add to Dock'}
        </DropdownMenuItem>
      )}
      {children}
    </>
  )
}
