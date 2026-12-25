# desktop: design

## 1. What is built

A desktop for web apps, as a library. A React package draws it: workspaces, floating and tiled
windows, cards, icons, folders, a dock, a launcher, an overview, shells as data, and a phone layout. A Go
package is one `http.Handler` that keeps each user's session.
An example binary demonstrates both; it is not a product.

The library knows nothing of any host. The host says who the caller is, which apps to list and
where sessions are kept. A window holds an ordinary web page, an MCP Apps view, or one of the
host's React components.

## 2. The design

**The rule: the library defines no protocol between a page and its host. Its one format is the
desktop's document.**

| Concern | Standard used |
|---|---|
| What an app is | W3C Web App Manifest core members: `id`, `name`, `icons`, `start_url`, `scope`, `shortcuts`, `theme_color` |
| An MCP Apps view in a window | MCP Apps, unchanged, for the HTML of a `ui://` resource the host registers |
| A web page in a window | `<iframe>` with `sandbox` and `allow` |
| Tools an agent calls | WebMCP: `document.modelContext.registerTool` |
| Session storage | HTTP itself: one resource, read with `GET`, replaced with `PUT` and `If-Match`, revalidated with `If-None-Match` (RFC 9110 conditional requests) |

A host lists a web app from its manifest with `fromManifest`, as a browser reads one to install
it: the name, every icon (`src` resolved, `purpose` and `type` kept), `background_color` as its colour,
`start_url` and `scope`, each resolved against the manifest's own address. The host fetches the manifest.

An app's icon has two owners. The app owns its identity: its `icons` (a manifest's, with `purpose`
`any`, `maskable` or `monochrome`, and MCP's `theme`), its `icon` glyph and its `color`. The shell owns
the treatment: shape, sheen, ring and shadow (`--tile-r`, `--tile-sheen`, `--tile-ring`,
`--tile-shadow`), and with `layout.icons` whether the artwork or the glyph comes first.

### The React package

- **The document.** A desktop is one JSON document with a JSON Schema: a skin, the dock and a row of
  workspaces, each with its windows, its Home and its arrangement. The dock is one for the whole desktop (`dock`),
  as macOS, Windows and GNOME keep one dock or taskbar across Spaces and desktops. The core that changes it
  (actions through a pure reducer, layout, tiling) has no React and no DOM.
- **What the host passes:** listed entries, a renderer for each address scheme or entry, and a
  store made from a document: `createDesktopStore({ document, fallback, entries })` checks `document` against the
  schema and uses `fallback` when there is none. The store is a controlled value: the host reads each
  change with `store.subscribe` and gives a new document with `store.getState().replace(doc)`,
  which keeps the keys of equal workspaces. The store knows nothing of where the document is kept, and reads no
  screen: whether the desktop is narrow is what `<Desktop>` sets (`setNarrow`).
- **Storage is an optional module** (`/storage`). A `DocumentStorage` is `load`, `save` (settled once stored, or once a
  newer document was taken instead) and `onChange`. The storage's document is the truth, as in any web app over HTTP:
  `connect(store, storage)` saves the store's document 300 ms after its last change and when the page is hidden or left,
  one save at a time, and replaces the store's document with what `onChange` reports, a change here not yet saved giving
  way to it. When two pages change the desktop at once, the later save to reach the storage is refused and that page
  shows the other's document. Shipped storages: `localStorageStorage(key = 'desktop')` (a host that keeps a document per
  user gives each its own key), and `httpStorage(url)`, which speaks only HTTP's conditional requests to one URL
  (optimistic concurrency): requests go one at a time; a refused save (412) takes the server's document and the page is
  told it, never retried, and a save asked for before one was taken is not made. Pages in this browser are told only that a save was made (`BroadcastChannel`),
  never what, and each then reads its own server, as it does when its listener starts and when the page is shown; so a
  page never shows a document its own server did not give it, another user's on the same URL included. It reads the
  document once before it answers, so the host awaits it before drawing and the store stays synchronous. It works
  against any server that answers a PUT with a strong ETag and honours `If-Match` (RFC 9110): this library's Go handler, a
  WebDAV server, an object store.
- **A reference, an entry, a renderer.** What an icon, a card, a window and a sidebar hold is a
  reference: an address, with a name and an icon of its own where nothing else describes it, as a
  bookmark keeps them. It does not say how it is drawn. An entry is the host's: a name, an icon,
  the address it opens at and a scope; an address inside an entry's scope is that entry's, which
  gives it its name and icon (the Web App Manifest's rule). An item is one entry's only: the one at
  its address, else the one with the most specific scope. An address whose scheme has no origin
  (`ui:`, a host's own) is its entry's only at that exact address, unless the entry gives a scope. A renderer is chosen when an address
  is opened: the one its entry names, else by its scheme, as a browser chooses a protocol's
  handler: `https:` the frame, `ui:` an MCP Apps view. A host's own component is the renderer of
  its entry. A window keeps the id of the entry that opened it
  (`entry`), as an installed web app's window is that app's wherever it navigates: the windows of
  one entry go together, in the dock and in the window core alike, and what no entry opened goes
  together by origin. Scope is used once, when something is opened by its address alone, to find
  the entry that captures it. So an app, a file, a link and an MCP view are one kind of thing, a host
  changes how something is drawn without touching anyone's saved desktop, and a file is an
  address the host serves or a scheme the host handles.
- **Renderers.** `frame` is a plain sandboxed iframe: it has no bridge and the page sends its
  host nothing. `mcp(views, { sandbox })` hosts the views the host gives it, each at a `ui://` address, as the
  MCP Apps specification's reference host does: the host's sandbox proxy page in a frame on another
  origin, under the policy its server sends as an HTTP header for the view's declared domains, and
  the view inside that. So a view fetches only from what it declared. A view shares the
  proxy's origin, so it can still take the proxy's frame to another page; the desktop hears and
  posts to the proxy's origin alone, and a message from that frame at any other origin ends the
  bridge. What a view puts in the address it goes to has still left: a host that must stop that
  sends its own page a `frame-src` policy naming the origins it frames. The host serves the proxy (the ext-apps SDK's basic-host has the page and its server; the
  example binary borrows harness-ui's); without one no view is drawn. Over the SDK's `AppBridge`
  the view gets the tool's input and result and the theme, and its tool calls go to the host's
  `callTool`. A host's own component is the renderer of its entry.
- **An MCP server's views.** `fromMcpServer(client)` gives a view for every tool of a server that has a
  `ui://` resource of an MCP App's HTML (`text/html;profile=mcp-app`), with the host's own MCP client. Only a tool
  that only reads (`annotations.readOnlyHint`) and whose input schema takes no arguments at all (it accepts `{}`; a schema the validator cannot fully
  evaluate, an unresolved `$ref` or a `$dynamicRef`, counts as needing them) is listed, and only such a tool is ever called by the desktop: once, when its window first shows it, and its result,
  an error the tool answered included, is kept in the window, so a reload or a reopened window sends the view that
  result and runs nothing. Any tool the server leaves visible to the model (MCP Apps' `_meta.ui.visibility`), read-only
  or not, is run for an agent's `open_app` with its arguments and shown with them and its result, as MCP Apps' host
  shows a call the model made; a tool kept for apps alone (`visibility` without `model`) is neither listed nor run by the desktop, for the agent or on its own, and only its view calls it; a window's arguments and result are sent to its view again whenever they change. A result belongs to the arguments it was called with, as a cache keeps a response under its request: a call answered after the window has other arguments, or after its view's bridge ended, is neither kept nor sent.
  Each view's bridge is given that client, so
  the SDK forwards the view's tool calls, resources and prompts to the server. The view is told the
  desktop's theme and tokens (those the skin defines, again when the skin changes them) and its window's size (`containerDimensions`). A window is its display: inline as it stands, fullscreen zoomed,
  picture-in-picture small in the corner, a window flag (`pip`) kept in the document as `zoomed` is, its box kept to go back to. A view's downloads, links and logs are
  answered; messages, model context and sampling are callbacks the host's agent fills, offered to
  the view only when given.
- **What is shown, and what may change.** The standard store pattern:
  - **One store holds every input that decides what is shown or allowed:** the user's document (`doc`, the store's
    own copy of what it is given) and the host's entries (`listed`, given to `createDesktopStore` and then with
    `setListed`; `<Desktop>` takes none). Entries equal to those held, entry by entry, change nothing, so a host that
    makes its list anew cannot loop; a name or a picture changed keeps what is shown the same.
  - **What is shown is derived there:** `visible` is worked out from `doc` and `listed` in the same update as either
    changes (`visibleOf` in `core/document.ts`). It keeps the icons, cards, windows and closed and
    previous windows of a listed entry, and every link, which keeps no entry; a folder keeps those of its icons, and is
    shown while it has one. It is worked out once per saved
    workspace for a set of entries. Everything drawn, the agent's tools and every handler read `visible`.
  - **Every change is worked out in one place:** `evaluate` (`core/workspace.ts`) says what an action does to the saved
    workspace given what of it is shown, and `dispatch` and `preview` both ask it, so what a gesture draws while it
    lasts is what its release saves. Every write, a dispatch or a `setDocument`, is kept only where a reload gives it back
    whole (`roundTrips`: the workspace written checked against the schema, ids across the document), so nothing is saved
    that a reload would drop or mend, and nothing broken stands to make a later sound change be refused. An action, and
    a document the host gives, are copied as JSON keeps them: a caller's objects changed afterwards change nothing
    saved, and what is saved means after a reload what it meant before. An action
    naming a window, card or icon that is not shown, or opening an entry that is not listed, is not applied, however
    late it comes: a drag let go, an animation's end, a renderer's callback or a tool. Every dispatch names its
    workspace by key (`dispatch(workspace, action)`), as a Redux action carries what it acts on, so a handler that
    acts late acts on its own workspace though the workspaces moved, and on none once it is gone. Home and the dock change by
    `home(action)`, one thing at a time (below), so a hidden icon stays where it is saved. The skin and the
    sidebars (`setSidebarOpen`) have actions of their own; `setDocument` is the escape hatch, as Zustand's
    `setState` is, and is checked as every write is. `moveToWorkspace` checks that what it moves is shown.
  - **Everything has an id, unique in the document.** The store gives each new window, card and icon one; a window
    restored or moved to another workspace keeps its own. Actions name their target by id, never by address, and a repeated id is dropped
    on load. Opening a card of an entry and address already there brings that one forward instead, and adding an icon of
    one adds none; moving one never replaces another. A place in a chosen arrangement has an id too, so a command, and
    a closed window coming back, name it by id, wherever its column has moved. A workspace keeps its tiling order as
    one list of window ids, `order`, apart from `windows`, which is the stacking order, as i3 keeps them: a window opened,
    restored or moved in goes last, one closed or moved out leaves it, and `join` and `swap` reorder it.
  - **Workspaces have ids in the document.** A workspace's key is its `id`, given when it is made; a document from
    another tab brings its workspaces' ids, so nothing is matched up. A handler that can act late (a drag let go, an
    animation's end, a hold, an open menu) names its workspace and any destination by key (`dispatch`, `moveToWorkspace`,
    `edgeHold`, `WindowCommands`), so it acts where they are when it comes; the page past the last is an empty
    workspace the store keeps ready (`next`), as GNOME keeps a trailing one: an action there adds it to the document in
    the same change, by the id it was known by, and another is made ready. `keyAt` and `pageOf` turn a page into its key and back.
  - **A change says what it did.** `dispatch` and `moveToWorkspace` answer where they acted, by workspace key,
    and on what, by id (`actedOn`; no id for a sidebar shown in place of a window), or nothing where they were not applied: what opened is shown, a moved icon is
    placed, arguments are saved, by that answer, never by guessing the window in front.
  - **What a sidebar's app saves is that app's.** A side keeps each app's state and title under the app's own key, as a
    browser partitions storage by origin: `entry:` and the listed entry's id, or `address:` and the address of an app of
    no entry. Another app in the side reads its own key, so it starts without them, and is mounted afresh though the same
    renderer draws it; a late save from an app no longer there writes only its own key.
  - **One rule per question.** What an icon opens is `iconOpen`, on a desktop and a phone alike; a sidebar's window
    keeps its item's entry, as any window does; an app's menu closes when the entries change and acts on the icon it
    was opened on, by id.
  The document is never changed to hide anything, and what is hidden comes back once its entry is listed. A check
  that guards the user's data, such as whether a workspace holds anything before it is removed, asks `doc`.
  - **A layout changes by commands, worked out on the saved workspace** (`core/arrange.ts`). A command says what was
    done (`join` the automatic order before a window, `swap` two there, `place` a window in a place or beside it, begin
    a chosen arrangement at an `edge`, choose a `preset`, `release` it, `resize` the line on a window's edge by some
    pixels, or `even` it), and carries the area and gap it was done in. It is worked out on the workspace as it is when
    it is asked.
  - **A gesture draws what it would do and does it when let go.** While it lasts, a drag or a divider asks `preview`
    for the command under the pointer, only when that command changes, and publishes it as the store's transient
    `previewing` (never saved); every window of the page draws its own box from it, the one held following the pointer
    and its landing outlined. Let go, it dispatches the same command, worked out on the workspace as it is then. As on
    any desktop, the last write wins. Closing and minimising change the document at once, and the window is drawn going
    after: one gone from its page is kept drawn by motion's `AnimatePresence` until its exit ends, its page left out,
    and one opened after its page was drawn comes in. An animation settles when it completes or another cuts in, never
    on a timer.
  - **A hidden window is out of the layout, as a closed one is.** Its place is drawn empty and every command treats it
    as empty; a command that changes the layout writes it without that window. The window itself stays saved, its
    zoom and its order with it, and when its entry is listed again it is placed as an opened window is. A line moved
    weighs every column again as drawn, so the line lands where it is dragged.
  - **A new layout fills its places with the windows the automatic arrangement draws**, in its order: a floating or
    minimised window stays as it is. A preset chosen where one of its shape is keeps its places' ids, so a closed window
    still comes back to its own.
  - **A command that changes nothing drawn changes nothing.** Each shown window's box and state, and the one in
    front, are compared; a line held by the least sizes, or let go where it was pressed, makes no weight again from
    pixels. The same preset again, or a reorder that leaves the drawn order as it is, is no change, and leaves the
    saved workspace as it is.
  - **Windows are moved by the pointer and by keys as desktops do.** A dragged window over a place keeps its size and
    the place is outlined, as Windows, macOS and GNOME draw a snap; the screen's side is for tiling alone, and a window
    goes to another workspace from the overview or its menu. The front window's keys are Rectangle's and Spectacle's on
    macOS: Ctrl+Alt+Left or Right snaps it to that half, the `edge` command's halves as a drag to that side makes them
    (an arranged one goes to the place beside it, in its own row, as Windows' Win+Arrow does; a floating one where a
    layout is chosen takes the first place on that side; one in the automatic arrangement swaps with the window beside it),
    Ctrl+Alt+Up maximises it, Ctrl+Alt+Down restores it, out of its
    zoom or its half, or minimises it; the agent's `snap_window` does what Left and Right do, by the same function
    (`snapAction` in `core/arrange.ts`); Ctrl+Alt+Shift with an arrow moves an arranged window's
    line that way. A window dragged to the top edge, away from its corners, is maximised whatever lies under it. Alt+`
    brings the window at the back to the front, as GNOME's does. Alt with an arrow is the browser's. A window's menu
    moves it to another workspace (Move to …) and, for a floating one, has GNOME's Move and Resize: the arrows move or
    size it, drawn as the store previews it, as a pointer's gesture is; Enter dispatches it, Escape puts it back. They
    start from the window's own box, not the one fitted on screen. The keys keep the pointer's bounds: a move is put down inside the
    workspace, and a size stops at its edge; an edge moved outward never shrinks a window the area is too small for (on
    a host shorter than the smallest window), so its saved size is kept for when the host grows. It ends, as Escape does, when the window loses focus or its workspace stops
    being shown, so the keys are then whatever has the focus's; where the overview took the focus, the window stays in
    its overview place, not drawn back at its box over it. F3 and the swipe up are the desktop's only when they begin on it, and
    never in a field: F3 with nothing focused is the host page's, and F3 is taken from the browser's Find Next only
    when the overview turns, never on the phone. A pinch is the browser's zoom.
  - **The automatic and the chosen arrangement share the commands and the drawing, not how they are kept.** The
    automatic one is worked out each time from the windows shown, their order and weights, as it depends on the
    screen's width and the entries listed; the chosen one is saved, its places and their vacancies with it. A chosen one is
    drawn on any screen: where the screen is too small for it, each place is narrower than a window's least size, as i3
    and Windows shrink tiles, never dropped to floating windows.
  The last twenty closed windows are kept whatever their entry, so a hidden one ages out as a shown one does. A removed
  workspace's closed windows go behind those of the workspace that receives its windows, so the cap drops the removed
  one's oldest.
- **What may load, and with what sandbox,** is the host's: `frame` is a plain frame at the
  window's address, and a host with a policy passes a renderer of its own for its entries.
- **What a page at another origin gives its window:** nothing, by the same-origin policy. The
  window shows the manifest's name and reopens at the address it was opened with. Controls a
  frame swallows (Escape, back) are drawn outside it; switching workspace is CSS scroll snap.
- **The skin** is a flat map of strings in the document. A key that starts `--` is a CSS custom
  property set on the desktop's element: shadcn's tokens (`--primary`, `--radius`) or a shell's
  (`--bar-h`). A value for both modes is CSS's `light-dark()`; `mode` is light, dark or the host
  page's; `wallpaper` is a wallpaper's name; `shell` is the shell the whole desktop is drawn with, one for every
  workspace, as macOS, Windows and GNOME keep one menu bar or taskbar and one dock across Spaces and desktops (a name
  not given is drawn as the first). A theme is a named skin, and the package's `./themes`
  are forty-nine, whose source is a light and a dark Design Tokens file each (`themes/tokens/`);
  `themes.json` is generated from them. The skin is the user's layer over the host's look, which comes from
  props (the shell's tokens, the themes and wallpapers given), never from the document, as a settings editor keeps the
  user's settings over the defaults. Its look is the theme, the colours picked and every token: Restore defaults takes
  those away and keeps the mode, the wallpaper, the shell and the sidebars' form; applying a theme, in Appearance or by
  `set_theme`, replaces that look. The skin is the document's alone: what it holds is drawn. The host owns the
  store, so it seeds a first document and may rewrite one; what the user may choose is what the host lists.
- **Wallpapers, like shells and themes, are the host's list** (`<Desktop wallpapers>`; `presets` when not given): each
  a name, a title and, for one that is not the library's own, the CSS background it is drawn with. The library's own
  are one stylesheet each in `wallpapers/`, named by its file; `pnpm gen` writes `wallpapers.json` and `wallpapers.css`
  from them, aurora, the default, first. The skin keeps the name chosen, and a name not listed is drawn as the first, as a
  shell's is. The pickers and `set_wallpaper` offer exactly the list, and with one there is no picker.
- **A shell of the user's own** is kept in the document's `shells`, checked against the shell's
  schema where it is drawn, and offered beside the host's unless the host says no. A shell's
  `suggests` holds skin entries, so one JSON file is a whole look: layout, tokens, colors, wallpaper. The dock's
  magnification (`--dock-magnify`) is off by default, as macOS's Dock's is, and a shell turns it on in its style.
- **Design Tokens.** `fromDesignTokens` reads tokens files as skin entries: the W3C community
  group's format (2025.10, with its aliases and `$ref` pointers) and the earlier spelling the
  Tokens Studio plugin exports from Figma. A design system's own files, read as it publishes them,
  and one small tokens file that names the token each of the desktop's semantic tokens takes, are a theme in
  both modes. The example does this for IBM Carbon, GitLab Pajamas and Deutsche Telekom Scale
  (`?tokens`).
- **A theme made in an editor.** `fromRegistryItem` reads a shadcn registry item, the format a theme
  made in a visual editor such as tweakcn is served in, as a theme: its names are shadcn's, so
  nothing is mapped. The library has no editor of its own beyond four colors in the Appearance pane.
- **The semantic tokens.** Every custom property a theme or a host's tokens may set is listed, with its type,
  its default and what it draws, in two tokens files the package exports: `semantic.tokens.json` and
  `semantic.dark.tokens.json`. They hold shadcn/ui's color tokens, the three a theme sets beside its
  colors (`radius`, `spacing`, `font-sans`) and the shell's tokens. They are generated (`pnpm
  gen`) from the default theme, the shell's schema and `desktop.css`, where each fact is declared;
  a test fails when a `*.semantic.tokens.json` file in the example names a token the desktop does not have.
- **Home.** A workspace's cards and icons sit on a grid of cells (react-grid-layout), behaving as a home screen page
  does (iOS, Android): no card is made smaller to fit, and a move or drop that would push anything off the rows the
  grid's own measured box holds above the dock or the Home controls, edit mode's included, is refused (`fitsRows`);
  what a shorter screen cannot hold stays its size below them. A card's saved size is the user's: one of no size is
  saved at the default card's (4 by 3) where it is first placed, and a resize, the first one included, saves only the dimension it changed, never
  a narrow screen's fit of the other. Where arranged windows fill the area, Home is not drawn
  and takes no drop, the gaps beside them included. A mouse drags an
  icon without any mode; a touch long-press drag enters edit mode, and a long press alone shows the icon's menu, as on
  iOS. What is dragged stays under the pointer where it was taken, an icon placed by the middle of
  its tile, or by the pointer where nothing takes it there; let go, it settles from there into its place, or back where it was. An icon or a card held at the screen's side flips to the next page while the drag goes on, and is placed there
  on release; both are dragged by Home's one drag layer, the grid only sizing cards. An app's Home icon dropped on the
  dock is put there and stays on Home on a desktop (the macOS Dock keeps a reference); on a phone it moves into the dock
  (iOS), as a file, a link or a folder does on both.
- **Home and the dock are one model.** `workspace.home` and `dock` hold things told apart by `kind`: an icon, which is a
  listed app itself (its `entry` alone, so it follows the address the host gives) or a file or a link (an `item`); and a
  folder of icons (`icons`). A workspace's home holds its cards too, each an item drawn in its cells; its `windows` are
  windows alone. All of it
  changes by one pure reducer over the document (`reduceHome` in `core/home.ts`; the store's `home(action)`), since a move
  goes between any two containers: `add`, `move`, `group`, `ungroup`, `rename`, `remove`, `place`. A document from before
  this loads without its icons and pins, its windows and cards kept.
- **The launcher's folders.** The host's, by an entry's `folder`, and never saved: they come after the entries in none, open in
  the launcher itself, and Escape, Back or Backspace leaves one. Searching looks through every entry. A folder of one is that
  entry, and a host that draws no folders has none here.
- **Several at once**, on a desktop. A band drawn over Home with a mouse selects the icons and folders whose tile or name it
  touches; Shift, Ctrl or Cmd and a click selects one more or one fewer, and with the band adds to those selected. One of
  them dragged takes the rest along, each as far from it as it stood: on the grid, onto an icon or a folder (icons only),
  into the dock beside what is there, or to another page. The menu of one of them, and Delete, are of them all
  (`IconMenuProps.several`). Escape, or a press elsewhere, selects none. The store has the ids (`selected`), never saved.
- **Undo.** Each change to Home or the dock is a step back (`undo`, `redo`, of the store; `together` makes several actions
  one): Ctrl or Cmd+Z and Home's menu. A step holds what the containers it changed had before, so windows, the skin and what
  a card has kept since stay. The last 50 are held, in this tab and not saved; a change to Home or the dock from elsewhere
  (another tab, `setDocument`) leaves none, as a step back would undo what is not its own. A phone has no key or menu for it.
- **Folders.** The rules are a home screen's (Launcher3, reimplemented): an icon dropped near the middle of another makes
  a folder in its place, near the middle of a folder goes in it, and elsewhere in the cell takes the cell; one held 400 ms
  outside its open folder is dragged on over Home; a folder left with one icon, hidden ones counted, is that icon again.
  A folder holds no folder. It opens in place and is no window. The icon's menu groups it, takes it
  out of its folder and adds it to Home or the dock without a drag; an order inside a folder or the dock is a drag's alone. A folder
  taken apart puts its first icon in its cell and the grid finds the others the first free ones.
  What an open folder, a closed one and the menu draw is the host's to give (`folder`, `folderTile`, `iconMenu`; the
  library's `FolderPanel`, `FolderTile` and `IconMenu` when not given, and `HomeIcon` for an icon in a folder of its own);
  where it stands, its focus, how it closes and the drag are the desktop's. `folder={null}` makes none.
- **Home's menu.** A right click where nothing is, or the menu key with nothing in focus, gives Home's own: a card to add, edit
  mode, the wallpaper, a new workspace. It is the host's to give (`homeMenu`; `HomeMenu` when not given, whose `children`
  follow its items; null for none). A phone has none: a hold there is edit mode.
- **App shortcuts.** An entry may offer `shortcuts`, each an `id`, a `name`, an `icon` where it has one, and an `address`
  or a function, `run`. They come first in the menu of the app's icon. One of an address opens it as that app, by the one
  rule for an icon (`iconOpen`); one with `run` calls it and does nothing else. Dragged out of the menu, or added from it,
  one is an icon of its own, which keeps the ids of the entry and the shortcut alone: its name, its picture and what it does
  are the host's as given now, and it is hidden, and kept, while the entry does not offer it. The desktop reads no manifest
  for them. A host gives the same `run` while it is the same, as it does a `renderer`: a new one is taken as a change.
- **Badges.** What waits in an app is the host's to say, by the entry's id (`setBadge`, after the W3C Badging API: a number,
  a dot, or none). It is on the app's icon on Home, in the dock, a folder, the launcher and the phone's apps, and said after
  its name; a folder's is its apps' added, each once, and a shortcut or a file has none, being no app. It is kept apart from
  the entries, whose change closes an open menu and ends a drag, and is never saved.
- **Sidebars.** The host names an app for the left or right sidebar (`<Desktop sidebars>`): a column
  of the desktop beside the workspaces' box, shown on every workspace, which no window is ever
  under. The user may resize it, and closes and opens it with its button in the bar's status area, as
  an operating system's side panel is toggled. It is a part of the desktop, not a window of an app. The desktop
  draws only the column, its width and its edge; the app draws everything in it, any header and close button
  among it, and closes the sidebar as it closes a window. Which app it
  holds is the host's alone, held by the store as the listed entries are (`setSidebars`, which `<Desktop sidebars>`
  calls) and never saved: no menu and no tool moves an app in or out, so an agent shown in a sidebar cannot put
  something else in its place, and a document from another tab does not take one away. The document keeps only
  what is the user's of each side: the width, whether it is closed, and its app's state and title. The shell says how it is drawn (`layout.sidebar`: inset, under
  the bar, or full height), unless the user has picked another in the Control Center, kept as the skin's
  `sidebar` (`variantOf`). A phone draws none. Every coordinate the desktop works in is measured
  from the workspaces' box, so nothing in the window core knows of sidebars.
- **Two slots**: at the bar's end, for what is the host's (`status`: an account menu, say), and the Control Center
  (`controlCenter`: the library's `ControlPanel` when not given, none when null, or the host's own, which may hold
  `ControlPanel` among its parts, or give it the host's own modules as children, drawn after the library's). The library has no notion of an
  assistant: a chat is an app the host lists, like any other. `examples/chat` shows it: harness-ui's
  thread is the renderer of an entry, the host keeps that entry in the right sidebar, and the
  agent works the desktop through the tools the desktop registers with WebMCP. Neither library
  depends on the other; the example and the example binary depend on both.
- **Sizes** come from the desktop's container, never the browser's viewport. The desktop fills the
  element the host puts it in; its coordinates are measured from that element's corner, and its
  menus and dialogs are drawn inside it. One desktop a page.
- **Tools** are registered through WebMCP under the names window managers' MCP servers use
  (`list_windows`, `focus_window`, `close_window`, `move_window_to_workspace`,
  `switch_workspace`, ...), each a WebMCP tool object (`name`, `description`, `inputSchema`, `annotations`,
  `execute`). Each does what the same click does, in one store action, and names a window by the id `list_windows`
  gives (an app's entry id, or the name `list_windows` shows, still finds its last one, among the open windows before
  the listed apps). `open_app` with arguments runs the host's `call` (`<Desktop call>`;
  `fromMcpServer` gives one that calls a view's tool on its server, found by the view's address or the tool's name, so
  a tool that no entry lists is opened by its name; a tool of the exact name given runs before an app listed under that
  title, and an entry's exact id is found before another's name) and opens the view the call answered with, of the entry
  that owns its address, however the agent spelled it, with the arguments and the result as its state, in the same change, on the workspace shown when it was asked (asked on the page past the
  last, on the workspace that page becomes while the tool runs, by its id, wherever it is moved), as an MCP Apps host shows a call
  the model made. A card is one per app and workspace, so of two calls for one card the latest request wins, as in any fetch race: an
  answer that comes after a later request's is refused. The page keeps the latest request of each card, by its workspace
  and its view's address, so tools registered again keep it. `snap_window` does what Ctrl+Alt with an arrow does. On a phone, a window `open_app` opens or
  `focus_window` brings forward is shown full screen, as a tap shows it, if its workspace is still the one shown. A registration ended by
  its signal is no error; any other failure is reported. The host loads a polyfill if it wants one.
- UI primitives are shadcn's, vendored.

### The Go package

One resource per subject, for a host with nowhere else to keep it. The host resolves each request
to a subject. The library keeps no users and never reads a document.

```go
h := desktop.Handler(desktop.Options{
    Subject:  func(r *http.Request) (string, error), // the host's sign-in; an error is 401
    Store:    store,   // Get(subject) (doc []byte, rev string, err error); Put(subject, doc, ifRev) (rev string, err error)
    MaxBytes: 256 << 10,
})
```

- `GET` answers the document with its `ETag`, 304 to a matching `If-None-Match`, or 404 when
  the subject has none. `PUT` with `If-Match` replaces it; a body over `MaxBytes` or not a JSON
  object is refused. A stale write is 412: `httpStorage` loads the server's document and gives it
  to `onChange`. The local change is lost; with one user, that is rare.
- The server stores bytes. The browser checks the document against the schema on load and drops
  what is broken, so there is one checker.
- The list of apps is not the library's to serve: the host's page passes it to the component,
  from wherever the host keeps it.

## 3. Alternatives considered

- **An existing library.** None has floating and tiled windows, workspaces, a serializable
  document and a phone layout; ProzillaOS 3.0 is floating only, dockview and Lumino are docking
  layouts.
- **FDC3's desktop agent and app directory.** Finance context types; its browser agent is
  experimental. Nothing here messages another window yet.
- **`file_handlers` and `protocol_handlers`.** Browser incubations, not W3C, and nothing
  resolves an intent yet.
- **A CRDT, or JSON Merge Patch.** One user and tens of kilobytes; the client saves the whole
  document.
- **Routes of our own with an OpenAPI file and generated clients.** With the app list the host's
  and the session one resource, there is no route to describe and no type to generate.
- **A sync protocol** (remoteStorage, CouchDB replication) **or a push protocol** (Server-Sent
  Events, Mercure). One user's document needs neither: a conditional `GET` when the page is shown
  again brings another device's change.
- **The server checking the schema.** A second checker that must agree with the browser's.
- **MCP Apps' bridge for any framed page.** Its specification covers a `ui://` resource the host
  serves, not a page at its own address.
- **Messages a page sends its host** for a title, keys or gestures. A protocol of our own, and a
  page that needs it is no longer an ordinary web page.
- **Methods for a file picker, share or clipboard.** A tool call, `<input type="file">` and
  `allow` cover them.
- **A Go relay from a server-side tool to the tab.** An agent UI on the page already carries a
  frontend tool call to it.

## 4. What a host stores

Per subject, what the document holds: each window's address with its query string, and each
renderer's saved state. A host whose pages put secrets in their addresses must not list them.

## 5. Tests

- The core's tests pass with no import from outside the core.
- No file in the React package imports anything but its declared dependencies.
- An icon, in a folder too, or a window whose entry is unlisted is not shown and is still in the document.
- A window opened in a desktop narrower than the browser fits the desktop.
- A sideways swipe that starts inside a framed page moves the row (a browser check).
- Each WebMCP tool does what the same click does; the tools are gone on unmount.
- `PUT /session` with a stale `If-Match` is 412 and the stored document is unchanged; one over
  `MaxBytes` is refused.
- `httpStorage` loads, saves and revalidates against the Go handler and against a plain file
  server that honours `ETag` and `If-Match`.
- One subject never reads or writes another's session.
- A second page on the same session shows a change made in the first.

## 6. Not built

- Light mode inside a host page that is dark: the page's own `.dark` rules still reach the
  desktop's elements, so only a skin's tokens turn light.
- Choosing among renderers for one address ("open with"). A manifest's `shortcuts`.
- Notifications, Web Push, intents, messaging between windows, shared workspaces.
- An agent's tools inside a plain frame.
- A frame's `allow`: no entry sets one yet, so every frame has none.
- A change made on another device reaching a page while it stays visible; it arrives when the
  page is next shown.
- A change made while no browser is open.
