# Writing a shell

A shell is the metaphor and the look the desktop is drawn with, one for every workspace (the skin's `shell`): a named preset of a few layout choices and the style tokens every control is drawn with. Plain data, one JSON file per shell; every control is drawn once, the same in every shell. The listed apps, the pins, the icons and the workspaces are never the shell's; the skin (mode, theme tokens, wallpaper) colours the shell's tokens.

A shell is `{ name, title, layout, style, labels?, suggests? }`, checked against [`shells/shell.schema.json`](shells/shell.schema.json), the one declaration of its shape: its TypeScript types are generated from it by `pnpm gen`, and the tests fail while they differ. Add `"$schema": "./shell.schema.json"` for an editor's help. A file with faults stops the tests and the page with each fault named, as `shell.layout.bar is "middle"; it may be top, bottom, left or island.`

`name` is one lowercase word, the file's name; `title` is what the Control Center shows.

## layout, all eight

- `bar`: `top` along the top; `bottom` along the bottom; `left` down the left, with the front app's name as a heading over the desktop; `island` no bar: an island floating at the top centre with the front app, the time, the Control Center's button and the host's status slot, growing into the launcher, the Control Center and alerts.
- `dock`: `bottom` centred along the bottom; `left` down the left; `bar` inside the bar, after the launcher's button; `edge` along the bottom, risen only while the pointer is at the bottom edge or on it, while the keyboard is in it, or while no window shows; it keeps no space from windows, only from the grid. In each, the entry under the pointer grows by `--dock-magnify` out of the side it stands on, its neighbours less, with its name beside it.
- `items`: `tiles` an app's icon on the dock's glass; `strips` a thin bar of the app's colour standing on the edge.
- `list`: `pinned` the pinned apps, then the open ones; `open` the open ones alone.
- `launcher`: `screen` over the whole screen, big icons; `panel` a list down the left; `sheet` a grid in the corner; `island` a grid grown out of the island, a `sheet` where there is no island.
- `frame`: `lights` three lights at the left, the name centred; `buttons` the name at the left, three quiet buttons at the right.
- `windows`: `theme` in the skin's mode; `paper` always light.
- `arrange`: `free` each window where it is put, a half at a side; `columns` side by side filling the area in columns, the first column holding the fewest windows, a title dragged onto another place putting the window there, the line between two dragged to divide the room, any one floating at its own place above them by its frame's button, and put back at a side or with Shift held. In both, the screen's top zooms, and where a drag will land is outlined as it goes.

Two choices a shell may leave out:

- `icons`: `artwork` (when not set) an app's icon is its artwork cut to `--tile-r`; `glyph` its glyph (its monochrome icon) on its colour, its artwork where it has none.
- `sidebar`: how an app in a sidebar is drawn beside the workspaces. `inset` (when not set) a rounded panel of the dock's glass with the wallpaper round it, under a bar that spans the screen; `under` flush to the edge, under a bar that spans the screen; `full` flush from the top of the screen to the bottom, the bar and the dock keeping to the workspaces. The user's choice in the Control Center, the skin's `sidebar`, is drawn instead.

## style

Only the tokens the shell changes; the rest keep Classic's ([`desktop.css`](desktop.css)). Sizes are whole px in a range, corners px or `%`, `--dock-magnify` a number from 1 to 2, the rest any CSS value.

- Glass: `--surface`, `--surface-blur`, `--surface-border`, `--surface-shadow` (dock, cards, menus; the blur and border on windows too).
- Menus: `--menu-bg`, `--menu-r` (menus, popovers, dialogs, the launcher's panel and sheet, the island grown).
- Bar and island: `--bar-bg`, `--bar-border`, `--bar-fill` (`1` spans its edge, `0` hugs the far end), `--bar-h`, `--bar-inset`, `--bar-r`; their buttons `--item-h`, `--item-r`.
- Dock and icons: `--tile`, `--tile-r`, `--tile-shadow` (the icon's shadow), `--tile-ring` (drawn inside its edge), `--tile-sheen` (the light over it), `--dock-r`, `--dock-pad`, `--dock-inset`, `--dock-magnify` (how big the entry under the pointer grows, `1` for none, up to `2`).
- Launcher's button: `--launcher`, `--launcher-fg`, `--launcher-r`.
- Windows and cards: `--window-bg`, `--window-r`, `--window-shadow`, `--frame-h`, `--hue-top`, `--hue-left` (the app's colour on an edge), `--card-r`; `--window-gap` between and around windows side by side.
- Heading beside a left bar: `--heading-h`, `--heading-fg`.

Each token's description and range is in the schema.

## labels, suggests

`labels.launcher` names the launcher's button (Launcher, or Apps in the bar); `labels.search` is its search field's placeholder (Search); `labels.folder` is a new folder's name (Folder).
`suggests` is skin entries offered when the shell is chosen, set only when the user asks: a `wallpaper` by name (drawn where the host lists it), a `mode`, or any custom property a skin takes (`--primary`, `--radius`, ...). With them one file is a whole look.

## A user's own

A shell in the document's `shells` is offered beside the host's, unless the host passes `ownShells={false}`. The `add_shell` tool takes one, answers each fault of one that breaks the schema, and draws the desktop with it. It cannot take a host shell's name.

## Shipping one

Put the file in [`shells/`](shells/) and add one entry to `files` in [`shell.ts`](shell.ts). [`shells/halcyon.json`](shells/halcyon.json) is one with `"icons": "glyph"`: round glass tiles of an app's glyph on its colour, made of `--tile-r`, `--tile-sheen`, `--tile-ring` and `--tile-shadow`.

- [Sounder](shells/sounder.json) draws depth contours on a teal instrument grid. The island opens into the launcher, the glyphs sit in a narrow dock, and windows open in columns.
- [Nacre](shells/nacre.json) sets warm porcelain over a wallpaper of shallow, overlapping curves. Artwork tiles sit in the frosted bottom bar and windows have softly rounded frames.
- [Cairn](shells/cairn.json) puts a copper seam through planes of smoked glass. A short bar hugs the upper corner and the apps stand as coloured strips on the left edge.

## Example: Ninety-five

[`shells/ninetyfive.json`](shells/ninetyfive.json): a bar along the bottom with the dock in it, a Start button, tiles, square corners, the buttons frame, grey and light.

```json
{
  "$schema": "./shell.schema.json",
  "name": "ninetyfive",
  "title": "Ninety-five",
  "layout": { "bar": "bottom", "dock": "bar", "items": "tiles", "list": "open", "launcher": "panel", "frame": "buttons", "windows": "theme", "arrange": "free" },
  "style": {
    "--surface": "var(--card)", "--surface-blur": "none",
    "--surface-shadow": "inset -1px -1px 0 rgb(0 0 0 / .45), inset 1px 1px 0 rgb(255 255 255 / .8)",
    "--menu-bg": "var(--popover)", "--menu-r": "0px",
    "--bar-bg": "var(--secondary)", "--bar-h": "36px", "--bar-r": "0px",
    "--item-h": "28px", "--item-r": "0px", "--tile": "24px", "--tile-r": "0px", "--dock-r": "0px",
    "--launcher": "var(--secondary)", "--launcher-fg": "var(--foreground)", "--launcher-r": "0px",
    "--window-bg": "var(--background)", "--window-r": "0px", "--card-r": "0px",
    "--window-shadow": "inset -1px -1px 0 rgb(0 0 0 / .45), inset 1px 1px 0 rgb(255 255 255 / .8), 2px 2px 0 rgb(0 0 0 / .3)",
    "--frame-h": "28px"
  },
  "labels": { "launcher": "Start" },
  "suggests": { "wallpaper": "lagoon" }
}
```
