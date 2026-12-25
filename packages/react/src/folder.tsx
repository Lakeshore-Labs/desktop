// Folders on Home and in the dock: the icon that stands for one, what is drawn when it is open, and the frame that holds
// that at the icon. What is drawn closed and open is the library's or the host's own (`folderTile` and `folder` of
// `Desktop`); the frame, where it stands, how it closes, its focus and the drag, is the desktop's either way. The
// behaviour is a home screen's (Launcher3, iOS): a folder opens in place, over Home, and is no window.
import { Dialog } from 'radix-ui'
import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { newId, type Folder, type HomeThing, type Icon } from './core/index.ts'
import { Badge, Badged, says, useBadge } from './badge.tsx'
import { HomeContext } from './home.tsx'
import { entryOf, iconOpen, nameOf, ofIcon, shortcutOf, iconTile } from './listed.ts'
import { turnOverview } from './overview.tsx'
import { keyAt, useDesktop, useNarrow, windowAt } from './store.ts'
import { Tile } from './tile.tsx'
import { onView, rectOf, view } from './view.ts'

/** What an open folder is given: `icons` its icons shown; `open` opens one of them, by its id. */
export type FolderProps = { folder: Folder; icons: Icon[]; open(id: string): void; close(): void }
/** What a closed one is given: `size` the classes that size a tile there. */
export type FolderTileProps = { folder: Folder; icons: Icon[]; size: string }

/** What is drawn of a list where a host has no folders: a folder saved is its icons. */
export const drawnThings = <T extends HomeThing>(things: T[], folders: boolean): (T | Icon)[] =>
  folders ? things : things.flatMap((t): (T | Icon)[] => (t.kind === 'folder' ? t.icons : [t]))

/** Does what an icon does: a shortcut the host runs is run, and nothing else; else what it is of is opened on the workspace
 * shown, its window there brought forward, else a new one; full screen on a phone. */
export function useOpenIcon() {
  const { store, listed } = useDesktop()
  return (icon: Icon) => {
    const of = ofIcon(listed, icon),
      s = store.getState()
    if (!of) return
    const shortcut = shortcutOf(listed, icon)
    if (shortcut && 'run' in shortcut) return shortcut.run()
    // The window is the app's, at the shortcut's address: the shortcut's name and picture are not the window's.
    if (shortcut) of.item = { address: of.item.address }
    const done = s.dispatch(keyAt(s, s.shown), iconOpen(listed, s.visible.workspaces[s.shown]?.windows ?? [], of, { w: view.w, h: view.h }))
    const o = done?.id ? windowAt(store.getState(), done.workspace, done.id) : undefined
    if (!s.narrow) turnOverview(store, false)
    else if (o) s.setFull({ workspace: done!.workspace, windowId: o.id })
  }
}

// A name under a tile, on Home and in a folder.
const nameClass = (phone: boolean) =>
  `text-center font-medium ${phone ? 'w-[calc(100%+8px)] truncate text-[11px]' : 'line-clamp-2 w-full text-xs leading-[15px] break-words'}`
const tileSize = (phone: boolean) => (phone ? 'size-[60px] max-w-full' : 'w-14 max-w-full aspect-square')
const buttonClass = (phone: boolean, editing: boolean) =>
  `flex size-full flex-col items-center gap-1.5 ${phone ? 'pt-1' : ''} ${editing ? 'cursor-grab' : 'transition-transform active:scale-95'}`

export function Remove({ name, onClick }: { name: string; onClick(): void }) {
  return (
    <button
      type="button"
      data-remove
      aria-label={name}
      onClick={onClick}
      className="desktop-remove pop-in absolute -left-2 -top-2 z-[5] flex size-6 items-center justify-center rounded-full text-foreground hover:scale-110"
    >
      <svg aria-hidden viewBox="0 0 16 16" className="size-3 stroke-current stroke-[2.5]">
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </button>
  )
}

/** An icon that opens, is dragged and has a menu, wherever it is drawn: its entry's tile and its name. `in` says whether it
 * stands on Home or in a folder. A host's own folder draws its icons with it. */
export function HomeIcon({ icon, in: source = 'folder', open }: { icon: Icon; in?: 'home' | 'folder'; open?(): void }) {
  const { listed, editing, store } = useDesktop(),
    phone = useNarrow(),
    opened = useOpenIcon(),
    badge = useBadge()(icon),
    selected = useStore(store, (s) => source === 'home' && s.selected.includes(icon.id))
  const of = ofIcon(listed, icon)
  if (!of) return null
  const entry = entryOf(listed, of),
    name = nameOf(listed, of)
  return (
    <>
      <button
        type="button"
        data-home-icon
        data-app-icon={entry?.id}
        data-icon-id={icon.id}
        data-icon-address={of.item.address}
        data-app-source={source}
        data-selected={selected ? '' : undefined}
        aria-label={`${editing ? `${name} icon` : `Open ${name}${says(badge)}`}${selected ? ', selected' : ''}`}
        onClick={() => {
          if (editing) return
          if (open) open()
          else opened(icon)
        }}
        className={`${buttonClass(phone, editing)} ${source === 'home' ? 'text-white [text-shadow:0_1px_3px_rgba(0,0,0,.5)]' : ''}`}
      >
        <Badged badge={badge} size={tileSize(phone)}>
          <Tile {...iconTile(listed, icon, of)} size="size-full" />
        </Badged>
        <span title={name} className={nameClass(phone)}>
          {name}
        </span>
      </button>
      {editing && <Remove name={`Remove ${name} icon`} onClick={() => store.getState().home({ type: 'remove', id: icon.id })} />}
    </>
  )
}

/** A closed folder as the library draws it: its first four icons, small, on a tile of the shell's shape. */
export function FolderTile({ icons, size }: FolderTileProps) {
  const { listed } = useDesktop()
  return (
    <span aria-hidden className={`folder-tile ${size}`}>
      {icons.slice(0, 4).map((icon) => {
        const of = ofIcon(listed, icon)
        if (!of) return null
        return <Tile key={icon.id} {...iconTile(listed, icon, of)} size="size-full" />
      })}
    </span>
  )
}

/** A closed folder's tile, the host's or the library's, in a box of the size given: what a drop on it is measured by. */
export function FolderFace({ folder, size, badge }: { folder: Folder; size: string; badge?: number | true }) {
  const { folderTile: Drawn = FolderTile } = useDesktop()
  return (
    <span data-tile className={`${size} @container relative block shrink-0`}>
      <Drawn folder={folder} icons={folder.icons} size="size-full" />
      <Badge badge={badge} />
    </span>
  )
}

/** A folder on Home: its tile and its name; a click opens it. It opens in edit mode too, so what is in it can be moved. */
export function HomeFolder({ folder }: { folder: Folder }) {
  const { editing, store } = useDesktop(),
    phone = useNarrow(),
    { openFolder } = useContext(HomeContext)!,
    badge = useBadge()(folder),
    selected = useStore(store, (s) => s.selected.includes(folder.id))
  return (
    <>
      <button
        type="button"
        data-folder
        data-icon-id={folder.id}
        data-app-source="home"
        aria-haspopup="dialog"
        data-selected={selected ? '' : undefined}
        aria-label={`${folder.name}, folder${says(badge)}${selected ? ', selected' : ''}`}
        onClick={() => openFolder(folder.id)}
        className={`${buttonClass(phone, editing)} text-white [text-shadow:0_1px_3px_rgba(0,0,0,.5)]`}
      >
        <FolderFace folder={folder} size={tileSize(phone)} badge={badge} />
        <span title={folder.name} className={nameClass(phone)}>
          {folder.name}
        </span>
      </button>
      {/* Taken apart, not taken away: no icon is lost by one press. */}
      {editing && <Remove name={`Ungroup ${folder.name}`} onClick={() => store.getState().home({ type: 'ungroup', id: folder.id })} />}
    </>
  )
}

/** An open folder as the library draws it: its name, to be written over, and its icons. */
export function FolderPanel({ folder, icons, open }: FolderProps) {
  const { store } = useDesktop(),
    phone = useNarrow()
  // What is typed is the folder's as it is typed, so a page that is closed keeps it; while the field is empty, the folder
  // has the name it had before.
  const [name, setName] = useState<string>(),
    was = useRef<string>(undefined),
    typing = useRef<string>(undefined) // one name typed is one step to undo
  return (
    <div className="folder-panel">
      <input
        aria-label="Folder name"
        className="folder-name"
        value={name ?? folder.name}
        onChange={(e) => {
          const now = e.target.value
          was.current ??= folder.name
          typing.current ??= newId()
          setName(now)
          store.getState().home({ type: 'rename', id: folder.id, name: now.trim() ? now : was.current }, { undo: typing.current })
        }}
        onBlur={() => {
          was.current = typing.current = undefined
          setName(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      <div
        className="folder-icons"
        style={{ ['--folder-fit' as string]: phone ? 3 : Math.min(4, Math.max(3, icons.length)) }}
      >
        {icons.map((icon) => (
          <div key={icon.id} className="relative">
            <HomeIcon icon={icon} open={() => open(icon.id)} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** The open folder of an id, over Home at its icon, and on a phone in the middle. Escape and a press outside close it, and
 * focus goes back to its icon. `hidden` while an icon taken out of it is dragged over Home: it stays mounted until the
 * drag ends, as a touch's events go to the element the touch began on. */
export function OpenFolder({ id, naming, hidden, close }: { id: string; naming?: boolean; hidden: boolean; close(): void }) {
  const { store, folder: Given } = useDesktop(),
    phone = useNarrow(),
    opened = useOpenIcon()
  const folder = useStore(store, (s) => {
    for (const things of [s.visible.dock ?? [], s.visible.workspaces[s.shown]?.home ?? []])
      for (const t of things) if (t.id === id && t.kind === 'folder') return t
  })
  const panel = useRef<HTMLDivElement>(null),
    leaving = useRef(false)
  const there = !!folder
  useLayoutEffect(() => {
    if (!there) return close()
    const el = panel.current!
    const place = () => {
      const w = el.offsetWidth,
        h = el.offsetHeight,
        icon = iconOf(id)
      const r = !phone && icon && rectOf(icon)
      const at = r ? beside(r, w, h, icon) : { x: (view.w - w) / 2, y: (view.h - h) / 2 }
      el.style.left = `${Math.max(12, Math.min(view.w - w - 12, at.x))}px`
      el.style.top = `${Math.max(12, Math.min(view.h - h - 12, at.y))}px`
    }
    place()
    const sized = new ResizeObserver(place)
    sized.observe(el)
    const stop = onView(place)
    return () => {
      sized.disconnect()
      stop()
    }
  }, [there, id, phone, close])
  if (!folder || Given === null) return null
  const Drawn = Given ?? FolderPanel
  return (
    <Dialog.Root open modal={false} onOpenChange={(open) => !open && close()}>
      <Dialog.Portal container={view.el}>
        {phone && <div aria-hidden className="folder-scrim" style={{ visibility: hidden ? 'hidden' : undefined }} />}
        <Dialog.Content
          ref={panel}
          data-folder-panel={id}
          aria-describedby={undefined}
          className="folder-frame"
          style={{ visibility: hidden ? 'hidden' : undefined }}
          // Focus elsewhere does not close it: only a press outside does, and Escape.
          onFocusOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            focusFolder(naming)
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            // What it opened has the focus then; else its icon does again.
            if (!leaving.current && document.activeElement === document.body) iconOf(id)?.focus({ preventScroll: true })
          }}
        >
          <Dialog.Title className="sr-only">{folder.name}</Dialog.Title>
          <Drawn
            folder={folder}
            icons={folder.icons}
            close={close}
            open={(of) => {
              const icon = folder.icons.find((i) => i.id === of)
              if (!icon) return
              leaving.current = true
              close()
              opened(icon)
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Focuses the open folder: its name where `naming`, else its first icon, or the one of its own given, while it is there.
 * False where none is open. */
export function focusFolder(naming?: boolean, icon?: HTMLElement) {
  const el = document.querySelector<HTMLElement>('[data-folder-panel]')
  if (!el) return false
  const field = naming ? el.querySelector<HTMLInputElement>('input') : null
  if (field) field.select()
  else (icon && el.contains(icon) ? icon : (el.querySelector<HTMLElement>('[data-icon-id]') ?? el)).focus({ preventScroll: true })
  return true
}

const iconOf = (id: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-folder][data-icon-id="${CSS.escape(id)}"]`)].find((e) => e.getClientRects().length)

// Where a panel of a size stands by its icon: away from the side a dock is at; on Home under the icon, or over it where
// there is no room under.
function beside(r: { x: number; y: number; width: number; height: number }, w: number, h: number, icon: HTMLElement) {
  // Clear of the dock itself, not only of its icon.
  const dock = icon.closest('[data-app-dock]'),
    gap = dock ? 24 : 12,
    middle = { x: r.x + r.width / 2 - w / 2, y: r.y + r.height / 2 - h / 2 }
  if (icon.closest('[data-app-dock=vertical]')) return { x: r.x < view.w / 2 ? r.x + r.width + gap : r.x - w - gap, y: middle.y }
  const under = r.y + r.height + gap
  return { x: middle.x, y: under + h <= view.h - gap ? under : r.y - h - gap }
}
