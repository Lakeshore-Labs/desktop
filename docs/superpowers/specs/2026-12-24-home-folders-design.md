# Folders, one home model and app shortcuts

Status: the one model for icons, folders, cards and the dock is built, and folders and app shortcuts with it.

As built, some things differ: a folder's list is `icons`, not `items`, and a workspace's windows are `windows`, not `open`; an ungrouped folder's other icons take the first free cells, not the nearest, and it is not
refused on a full page; and the new icon-menu, tile and panel parts take the props `docs/design.md` and the code give.

## Goal

A user can put icons together in a named folder, on Home and in the dock, on a desktop and on a phone. To do that
once instead of three times, Home's icons, Home's cards and the dock's pins become one model. An entry can also
offer shortcuts, such as "New note", in its icon's menu.

Folder behaviour follows Launcher3, Android's home screen (Apache 2.0). Its rules are reimplemented; no code is
translated.

## The boundary with the host

- The desktop knows icons, cards, folders and the host's entries. It never reads a manifest, and nothing of a
  manifest is in the document, the schema, the store or a component.
- An entry stays a plain object the host makes. What the host makes it from is the host's affair.
- An address is an opaque string given to the renderer the host registered. It is what an icon opens.
- A function is the host's and is never saved. The document keeps ids; what an id does is looked up in the host's
  entries when it is used, as an entry's `renderer` is.
- `fromManifest` and `fromMcpServer` remain optional helpers a host may call. This work does not change them: a host
  that wants an app's shortcuts sets `shortcuts` on its entry.

## The document

```ts
Document  = { skin, dock: (Icon | Folder)[], workspaces, sidebars?, shells? }
Workspace = { id, name?, home: (Icon | Card | Folder)[], open: Open[], closed?, previous?, order?, arrangement? }

Icon   = { kind: 'icon',   id, entry?, item?, shortcut?, cells? }
Card   = { kind: 'card',   id, entry?, item, cells?, title?, detail?, state? }
Folder = { kind: 'folder', id, name, cells?, items: Icon[] }   // at least 2
```

- `workspace.home` replaces `icons` and the cards in `open`. `dock` replaces `pinned`.
- `Open` is a window only: `mode` and `cells` go.
- An icon is one of three things, and the schema allows no other mix:
  - **the app itself**: an `entry` alone. It opens at the entry's current address, as a pin does today;
  - **a file or a link**: an `item`, with the `entry` that owns its address where one does. It opens that address;
  - **an app's shortcut**: an `entry` and a `shortcut`, the shortcut's id. Its name, icon and what it does are the
    host's, read from the entry each time.
- The schema makes a card in the dock, a card in a folder and a folder in a folder impossible.
- `cells` places a thing on a workspace's grid. In the dock and in a folder, order is the list's order and `cells`
  is not kept.
- Ids stay unique across the document, those in folders and the dock included.

### Old documents

There is no conversion. On load, `icons`, `pinned` and any `open` item of `mode: 'card'` are removed, and a missing
`home` or `dock` is an empty list. Windows, workspaces, skin and sidebars are kept. **A saved desktop loses its
icons, cards and pins once.** Dropping the old cards explicitly matters: `mode` is no longer in the schema, so they
would otherwise load as windows.

## Changing it

Home actions act on the document, not on one workspace, because a move can go between any two containers.

```ts
type Container = { dock: true } | { workspace: string } | { folder: string }
type Position  = { bp: Bp; cell: Cell } | { before?: string }    // the grid; or a list, last when not given

add     { to: Container, at?: Position, thing: Icon | Card without id }
move    { id, to: Container, at?: Position }
group   { id, onto: string }         // onto an icon: a new folder; onto a folder: into it, last
ungroup { id }                       // the folder's icons take its place
rename  { id, name }
remove  { id }
place   { id, bp, cell }             // moved or sized within its own grid
card    { id, state?, title?, detail?, address? }   // what a card's renderer reports
```

They are a pure reducer in a new `core/home.ts`, reached by one store method, `home(action)`, with the guarantees
`dispatch` has: an action on what is not shown is not applied, the result is kept only if it round-trips, and the
answer says what it acted on. `pin`, `unpin`, `placeIcon`, `placeCard`, `addIcon`, `removeIcon`, and
`moveToWorkspace` for icons and cards, are removed. `moveToWorkspace` stays for windows.

Rules:

- **New folder.** It takes the target icon's container, and its cells or its place in the list. Its icons are the
  target, then the one dropped. It is named "Folder" until renamed; an empty name is refused.
- **Dissolving.** A folder left with one saved icon becomes that icon, in the folder's place; left with none, it
  goes. Hidden icons count, so unlisting an entry or a shortcut never dissolves a folder.
- **Hidden icons.** An icon is shown while its entry is listed and, for a shortcut, while that entry offers a shortcut
  of its id. A folder shows its icons that are shown; with none, it is not shown. All stay saved.
- **Adding a duplicate.** Adding an icon of an entry, address and shortcut the container already has, in one of its folders
  included, adds none. A move never merges two icons.
- **Between Home and the dock.** As today: on a desktop, an app's icon dragged from Home to the dock is copied, and
  one dragged from the dock to Home is moved; on a phone both are moves. Links, files and folders are always moved.
- **Closing a workspace** moves its home things to the neighbour, folders whole.
- **Ungrouping.** The first icon takes the folder's cell and the others the nearest free ones; in the dock they
  stand where the folder stood. On a page without room it is refused, as any drop is.

## Dragging

`home.tsx` stays the one drag layer. Its drop target gains a third result beside a cell and a place in the dock:
**group onto this icon or folder**.

- An icon within the grouping radius of another icon's or a folder's centre groups; outside it, it moves as today.
  The radius is halfway between half the tile's width and the distance from the cell's centre to its nearest edge,
  half the gap included. In the dock it is a quarter of the tile, so placing between two icons stays easy.
- A target about to group shows a ring behind its tile instead of the landing outline. The status line says
  "Notes grouped with Chat" or "Notes added to Work".
- Only icons group. Cards and folders dragged over an icon move as today.
- An icon dragged from the launcher or the dock groups the same way.
- Launcher3 waits 650 ms before neighbours move aside. Here neighbours do not move until the drop, so no wait is
  needed.

## The folder

- **Tile.** The shell's tile shape holding small tiles of the first four icons shown, with its name below on Home.
  In a shell that draws strips, a neutral strip.
- **Open.** A click opens a panel at the tile, away from the dock's edge when it is there; on a phone, a centred
  sheet. It has an editable name and a grid of icons, 4 across (3 on a phone), and scrolls when long. Escape or a
  click outside closes it and focus returns to the tile. Opening an icon closes it.
- **Inside.** Icons are dragged into another order there. Held outside for 400 ms, the panel closes and the drag
  goes on over Home. The panel stays mounted, hidden, until the drag ends, because touch events go to the element
  the touch began on.
- **Edit mode.** A folder still opens, so what is in it can be rearranged; its icons open nothing until editing ends. Its
  remove button ungroups it, so no icon is lost by one tap.
- **Running.** An open app with no icon of its own in the dock is listed after the pins, even if a dock folder
  holds it, so its window can always be reached.

## Menus

Every icon has a menu, links included, which have none today. All that dragging does can be done from it:

- an icon: its entry's shortcuts, its window commands, **Group with…** (the icons and folders beside it), **Remove
  from folder**, and the Home and Dock items as today;
- a folder: **Open**, **Rename**, **Ungroup**.

## App shortcuts

```ts
Entry.shortcuts?: ({ id: string; name: string; icon?: string } & (
  | { address: string }    // opens it
  | { run(): void }        // the host does what it wants
))[]
```

- An `id` is unique within its entry and stays the same for as long as the shortcut means the same thing.
- They are listed first in the menu of any icon that is the app itself, on Home, in the dock, in a folder and in the
  launcher, in the host's order.
- One with an `address` opens it as that entry, by the one rule there is for what an icon opens (`iconOpen`): the
  app's window is reused, on the workspace shown, full screen on a phone.
- One with `run` calls it and does nothing else: no window opens unless the host opens one. An error it throws is
  reported, as any event handler's is, and leaves the desktop as it was.
- Dragging one out of the menu, or its **Add to Home**, makes an icon that keeps the entry's id and the shortcut's.
  A click on that icon does what the menu's item does. Renamed or changed by the host, the icon follows; no longer
  offered, it is hidden until it is offered again.
- What is shown is worked out again when the shortcuts' ids change, not only the entries'. The store's comparison of
  entries covers `shortcuts` field by field, `run` by identity, as it does `renderer`: a host gives the same function
  while it is the same.

## What the host may change

As `controlCenter` works today: the library's part is the default, the host may give its own in its place, and its own
may hold the library's among its parts. Every part gets its data as props and changes things only through the store.

```tsx
<Desktop
  folder={MyFolder}       // what an open folder draws; `FolderPanel` when not given; null, no folder can be made
  folderTile={MyTile}     // what a closed one draws; `FolderTile` when not given
  iconMenu={MyMenu}       // the menu of an icon or a folder; `IconMenu` when not given
/>

type FolderProps     = { folder: Folder; items: Icon[]; open(id: string): void; close(): void }
type FolderTileProps = { folder: Folder; items: Icon[]; size: string }
type IconMenuProps   = { of: Icon | Folder; container: Container; close(): void; children?: ReactNode }
```

- `items` are the icons shown. `IconMenu` draws its `children` after its own items, so a host adds an item without
  writing the menu again. `FolderPanel`, `FolderTile`, `IconMenu` and `HomeIcon` (an icon that can be opened, dragged
  and given a menu) are exported, so a host's own folder is dragged in and out of as the library's is.
- The desktop keeps the frame around the host's folder: where it is placed, Escape, a click outside, focus and the
  drag. A host's component draws only what is inside it.
- With `folder={null}` grouping by drag, menu and tool is off, and a folder already saved is drawn as its icons.
- A shell sets a folder's look with tokens (`--folder-bg`, `--folder-r`, `--folder-cols`) and its default name with
  `labels.folder`, as it does the launcher's.
- The actions are `store.getState().home(action)`, the same for a host's button, a gesture and an agent. The reducer
  is exported from `/core`, with no React. A host's starting document may hold folders already.

## Agent tools

Each does what the same gesture does: `list_home` (read only), `group_icons`, `ungroup_folder`, `rename_folder`,
`move_icon`, `remove_icon`. `list_windows`, `open_app` with `card` and `close_window` go on covering cards.

## Not in this work

(Undo and multi-select have been built since: see Home in `docs/design.md`.)

Undo, multi-select, badges, search beyond apps, card stacks, icons that run a tool, notifications and sharing. The
model leaves room for each; none is started.

## Order of work

1. **The model.** Schema, reducer, store, grid, dock, phone, workspace pictures, tools, examples and tests on `home`
   and `dock`. Nothing the user sees changes, apart from links and files being allowed in the dock.
2. **Folders.** The actions, the drag target, the tile and panel, the menus, the tools and the host's parts.
3. **Shortcuts.** The entry's field and the menu.

Each is a pull request that stands alone. `docs/design.md` and the README are updated with each.

## Tests

- Core: each action in each container; dissolving with and without hidden icons; duplicate ids in a folder; every
  result round-trips; an action naming something hidden is not applied; an old document loads with its windows and
  without its icons, cards and pins.
- Components: the folder's keyboard use, focus return and rename; the menus; the tools.
- Host: a folder, a tile and a menu of the host's own are drawn in place of the library's; `folder={null}` makes none.
- Browser: group by drag on Home, in the dock and by touch; a drop just outside the radius moves; drag out of a
  folder and onto another page; a folder moved to another workspace; a shortcut dragged to Home.
- Shortcuts: an `address` one opens as the app's icon would; a `run` one is called once and changes no document; one no
  longer offered hides its icon, and shows it when offered again.
- The existing drag, grid and dock tests pass in step 1 with only their documents rewritten.
