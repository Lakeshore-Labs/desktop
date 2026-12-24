// Generated from shell.schema.json by gen.ts. Never edited by hand: change the schema and run `pnpm gen`.

/**
 * Any CSS value.
 *
 * This interface was referenced by `Shell`'s JSON-Schema
 * via the `definition` "css".
 */
export type Css = string
/**
 * Whole px, in the range the token's `x-range` gives.
 *
 * This interface was referenced by `Shell`'s JSON-Schema
 * via the `definition` "size".
 */
export type Size = string
/**
 * px or percent.
 *
 * This interface was referenced by `Shell`'s JSON-Schema
 * via the `definition` "corner".
 */
export type Corner = string
/**
 * A number from 1 to 2.
 *
 * This interface was referenced by `Shell`'s JSON-Schema
 * via the `definition` "scale".
 */
export type Scale = string

/**
 * The metaphor and the look a workspace is drawn with: layout choices and style tokens. SHELLS.md says how to write one.
 */
export interface Shell {
  $schema?: string
  /**
   * One lowercase word, the file's name; a workspace names its shell by it.
   */
  name: string
  /**
   * What the Control Center shows.
   */
  title: string
  layout: Layout
  style: Style
  labels?: {
    /**
     * The launcher's button's name; Launcher in the dock, Apps in the bar when left out.
     */
    launcher?: string
    /**
     * The launcher's search field's placeholder; Search when left out.
     */
    search?: string
    /**
     * A new folder's name; Folder when left out.
     */
    folder?: string
  }
  /**
   * Skin entries offered when this shell is chosen, applied only on request: a `wallpaper` by name, a `mode`, or any custom property a skin takes. With them a shell is a whole look in one file.
   */
  suggests?: {
    mode?: 'light' | 'dark' | 'auto'
    wallpaper?: string
    [k: string]: string | 'light' | 'dark' | 'auto' | undefined
  }
}
export interface Layout {
  /**
   * The edge the bar runs along, or an island floating at the top that grows into the launcher, the Control Center and alerts.
   */
  bar: 'top' | 'bottom' | 'left' | 'island'
  /**
   * The dock along the bottom, down the left, inside the bar, or along the bottom risen only while the pointer is at the bottom edge or on it, the keyboard is in it, or no window is shown.
   */
  dock: 'bottom' | 'left' | 'bar' | 'edge'
  /**
   * An app in the dock as a tile, or as a thin strip standing on the edge.
   */
  items: 'tiles' | 'strips'
  /**
   * The dock lists the pinned apps then the open ones, or the open ones alone.
   */
  list: 'pinned' | 'open'
  /**
   * The launcher over the whole screen, as a panel down the left, as a sheet in the corner, or grown out of the island.
   */
  launcher: 'screen' | 'panel' | 'sheet' | 'island'
  /**
   * A window's title row: three lights at the left and the name centred, or the name at the left and three quiet buttons at the right.
   */
  frame: 'lights' | 'buttons'
  /**
   * Windows in the skin's mode, or always light.
   */
  windows: 'theme' | 'paper'
  /**
   * Windows where they are put, or side by side in columns filling the area, any one floating at its own place above them.
   */
  arrange: 'free' | 'columns'
  /**
   * An app's icon as its artwork cut to --tile-r, or as its glyph (its monochrome icon) on its colour, its artwork where it has none. `artwork` when not set.
   */
  icons?: 'artwork' | 'glyph'
  /**
   * How a sidebar is drawn beside the workspaces: `inset` a rounded panel of the dock's glass with the wallpaper round it, under a bar that spans the screen; `under` flush to the edge, under a bar that spans the screen; `full` flush from the top of the screen to the bottom, the bar and the dock keeping to the workspaces. `inset` when not set.
   */
  sidebar?: 'inset' | 'under' | 'full'
}
/**
 * The tokens this shell changes from Classic's, as CSS values. Any token left out keeps Classic's (desktop.css).
 */
export interface Style {
  /**
   * The glass of the dock, the cards and the launcher's field.
   */
  '--surface'?: string
  /**
   * Every translucent surface's backdrop-filter (bar, dock, cards, windows, menus), or none.
   */
  '--surface-blur'?: string
  /**
   * The border of the dock, the cards, the windows, the menus and the launcher's panel and sheet.
   */
  '--surface-border'?: string
  /**
   * The shadow of the dock, the cards, the menus and the dialogs.
   */
  '--surface-shadow'?: string
  /**
   * Menus, popovers, dialogs, the launcher's panel and sheet.
   */
  '--menu-bg'?: string
  /**
   * Menus' and popovers' corners; a dialog's are 1.6 times it.
   */
  '--menu-r'?: string
  /**
   * The bar's fill.
   */
  '--bar-bg'?: string
  /**
   * The bar's border.
   */
  '--bar-border'?: string
  /**
   * 1 the bar spans its edge, 0 it hugs the far end.
   */
  '--bar-fill'?: '0' | '1'
  /**
   * The bar's thickness.
   */
  '--bar-h'?: string
  /**
   * The bar's gap from the screen's edges.
   */
  '--bar-inset'?: string
  /**
   * The bar's corners.
   */
  '--bar-r'?: string
  /**
   * A button in the bar.
   */
  '--item-h'?: string
  /**
   * A bar button's corners, and a launcher entry's.
   */
  '--item-r'?: string
  /**
   * An app's icon in the dock, and a strip's length.
   */
  '--tile'?: string
  /**
   * An app's icon's corners, in the dock, the launcher and the grid.
   */
  '--tile-r'?: string
  /**
   * An app's icon's shadow.
   */
  '--tile-shadow'?: string
  /**
   * The ring drawn inside an app's icon's edge, an inset box-shadow.
   */
  '--tile-ring'?: string
  /**
   * The light over an app's icon, a background image, or none.
   */
  '--tile-sheen'?: string
  /**
   * The dock's corners.
   */
  '--dock-r'?: string
  /**
   * Inside the dock's surface.
   */
  '--dock-pad'?: string
  /**
   * The dock's gap from the screen's edge.
   */
  '--dock-inset'?: string
  /**
   * How big the dock's entry under the pointer grows: 1 not at all, up to 2.
   */
  '--dock-magnify'?: string
  /**
   * The launcher's button's background, a color or gradients.
   */
  '--launcher'?: string
  /**
   * The launcher's button's dots and label; transparent hides them.
   */
  '--launcher-fg'?: string
  /**
   * The launcher's button's corners.
   */
  '--launcher-r'?: string
  /**
   * A window's fill.
   */
  '--window-bg'?: string
  /**
   * A window's corners.
   */
  '--window-r'?: string
  /**
   * A window's shadow.
   */
  '--window-shadow'?: string
  /**
   * A window's title row.
   */
  '--frame-h'?: string
  /**
   * The app's color along a window's top edge.
   */
  '--hue-top'?: string
  /**
   * The app's color down a window's left edge.
   */
  '--hue-left'?: string
  /**
   * A card's corners.
   */
  '--card-r'?: string
  /**
   * The gap between windows arranged side by side, and around them.
   */
  '--window-gap'?: string
  /**
   * The front app's heading beside a bar down the left.
   */
  '--heading-h'?: string
  /**
   * That heading's color.
   */
  '--heading-fg'?: string
}
