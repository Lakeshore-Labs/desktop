// Generated from document.schema.json by gen.ts. Never edited by hand: change the schema and run `pnpm gen`.

/**
 * What may stand in the dock, told apart by its kind.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "dockThing".
 */
export type DockThing = Icon | Folder
/**
 * What may stand on Home, told apart by its kind.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "homeThing".
 */
export type HomeThing = Icon | Card | Folder
/**
 * The screen sizes a place is kept for.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "bp".
 */
export type Bp = 'desktop' | 'phone'

/**
 * The desktop's document: the skin, the dock's icons and a row of workspaces. A field it does not name is kept, so a document another version wrote loads whole.
 */
export interface Document {
  skin: Skin
  /**
   * The dock's icons and folders, first to last: one dock for the whole desktop, as macOS, Windows and GNOME have one across their desktops.
   */
  dock?: DockThing[]
  /**
   * The row, first to last; ten at most.
   *
   * @minItems 1
   * @maxItems 10
   */
  workspaces: Workspace[]
  /**
   * What is the user's of each sidebar, by its side: `left` and `right`. A sidebar keeps its width from the workspaces, so no window is under it.
   */
  sidebars?: {
    [k: string]: Sidebar
  }
  /**
   * Shells of the user's own, beside the host's. Each is checked against the shell's schema where it is drawn, and one that breaks it is not offered.
   */
  shells?: {}[]
}
/**
 * The user's look: `shell` (the shell the whole desktop is drawn with, by name, as one menu bar and dock serve every Space; the first given where it names none), `mode` (light, dark, or the host page's), `wallpaper` (a listed wallpaper's name; the first listed where it names none), `theme`, `sidebar`, and the custom properties set on the desktop's element.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "skin".
 */
export interface Skin {
  [k: string]: string
}
/**
 * An icon on Home or in the dock. With an entry alone it is that app itself, opened at the entry's address as the host gives it now; with an item it is a file or a link, of the entry that owns its address where one does; with an entry and a shortcut it is that shortcut of the app, whose name, picture and doing are the host's.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "icon".
 */
export interface Icon {
  kind: 'icon'
  /**
   * Its own, unique in the document: what every action on it names.
   */
  id: string
  /**
   * The id of the host's entry it is of.
   */
  entry?: string
  item?: Item
  /**
   * The id of one of the entry's shortcuts.
   */
  shortcut?: string
  cells?: Cells
}
/**
 * What a window, a card or an icon opens: an address, and a name and an icon of its own where no listed entry describes it, as a bookmark keeps them. How it is drawn is not kept: the address's scheme chooses the renderer when it is opened.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "item".
 */
export interface Item {
  address: string
  name?: string
  /**
   * The address of an image.
   */
  icon?: string
}
/**
 * A place per screen size.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "cells".
 */
export interface Cells {
  desktop?: Size
  phone?: Size
}
/**
 * A place on the grid, or a size waiting for one when it has no x and y.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "size".
 */
export interface Size {
  x?: number
  y?: number
  w: number
  h: number
}
/**
 * Icons kept together under a name, on Home or in the dock. It holds at least two: one left with fewer, those not shown counted, is that icon again, in its place.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "folder".
 */
export interface Folder {
  kind: 'folder'
  /**
   * Its own, unique in the document.
   */
  id: string
  name: string
  /**
   * Its icons, first to last. None is a folder.
   */
  icons: Icon[]
  cells?: Cells
}
/**
 * One workspace: its name, its windows in depth order, the last in front, and what stands on its Home.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "workspace".
 */
export interface Workspace {
  /**
   * The workspace's own, unique in the document: what an action that comes late names it by.
   */
  id: string
  name?: string
  windows: Open[]
  /**
   * Previous open windows kept for app launch recovery.
   */
  previous?: Open[]
  /**
   * Recently closed windows, oldest first.
   *
   * @maxItems 20
   */
  closed?: Open[]
  /**
   * What stands on the workspace's grid: icons, folders and cards.
   */
  home: HomeThing[]
  /**
   * The tiling order: the ids of the workspace's windows, first to last, as the automatic arrangement places them. Separate from `windows`, which is the stacking order.
   */
  order?: string[]
  /**
   * The chosen window arrangement, shared by every shell: columns of places, each with an id of its own. A place with no window is empty.
   *
   * @minItems 1
   */
  arrangement?: WindowColumn[]
}
/**
 * A window of a workspace: an item open in it, placed in pixels. In a workspace whose shell arranges its windows, a window floats at its own box above the arranged ones, or takes the arrangement's place for its position in the workspace's tiling order, as big as its weight.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "open".
 */
export interface Open {
  id: string
  item: Item
  /**
   * The id of the host's entry that opened it, kept wherever its address goes: the windows of one entry go together.
   */
  entry?: string
  minimised: boolean
  /**
   * The id of the place a closed window held in the arrangement, taken again when it comes back if that place is still there and empty.
   */
  place?: string
  /**
   * Content title reported by the renderer.
   */
  title?: string
  /**
   * Short content summary, such as a tab count.
   */
  detail?: string
  /**
   * Serializable state owned and validated by the renderer.
   */
  state?: {
    [k: string]: unknown
  }
  box?: Box
  zoomed?: boolean
  /**
   * Picture-in-picture: small in the area's bottom right corner, its box kept to go back to, as zoomed keeps it.
   */
  pip?: boolean
  floating?: boolean
  weight?: Weight
}
/**
 * A place and size in px.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "box".
 */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}
/**
 * A window's weight in the room side by side: its column's width with w, its height in the column with h; 1 when left out.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "weight".
 */
export interface Weight {
  w?: number
  h?: number
}
/**
 * An item drawn in place on a workspace's grid, with what its renderer keeps.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "card".
 */
export interface Card {
  kind: 'card'
  /**
   * Its own, unique in the document.
   */
  id: string
  /**
   * The id of the host's entry that opened it, kept wherever its address goes.
   */
  entry?: string
  item: Item
  /**
   * Content title reported by the renderer.
   */
  title?: string
  /**
   * Short content summary, such as a tab count.
   */
  detail?: string
  /**
   * Serializable state owned and validated by the renderer.
   */
  state?: {
    [k: string]: unknown
  }
  cells?: Cells
}
/**
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "windowColumn".
 */
export interface WindowColumn {
  w?: number
  /**
   * @minItems 1
   */
  rows: Place[]
}
/**
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "place".
 */
export interface Place {
  /**
   * The place's own id, unique in the document: what a command and a closed window name it by.
   */
  id: string
  /**
   * The id of the window in it; none, empty.
   */
  window?: string
  h?: number
}
/**
 * What of a sidebar is the user's: its width in px, whether it is closed for now, and each app's saved state and title, as a window keeps them. Which app is in it is the host's (<Desktop sidebars>), not saved.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "sidebar".
 */
export interface Sidebar {
  width?: number
  closed?: boolean
  /**
   * Each app's saved state and title, keyed by the app, as a browser partitions storage by origin: `entry:` and the id of the host's entry, or `address:` and its address for an app of no entry. Another app in the side has a key of its own.
   */
  apps?: {
    [k: string]: {
      title?: string
      state?: {
        [k: string]: unknown
      }
    }
  }
}
/**
 * A place on the grid, in its cells.
 *
 * This interface was referenced by `Document`'s JSON-Schema
 * via the `definition` "cell".
 */
export interface Cell {
  x: number
  y: number
  w: number
  h: number
}
