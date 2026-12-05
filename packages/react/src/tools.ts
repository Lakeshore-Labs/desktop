// The desktop's tools for an agent, registered through WebMCP (document.modelContext). Each does
// what the same click does and answers the desktop as the user now sees it. A refusal is thrown.
import { view } from './view.ts'
import { front, snapAction, type Action, type Open, type Workspace } from './core/index.ts'
import { listedItem, nameOf } from './listed.ts'
import { checkShell, geometryOf, shellNamed, type Shell } from './shell.ts'
import shellSchema from './shells/shell.schema.json' with { type: 'json' }
import { sidebarName, sides } from './sidebars.ts'
import { type DesktopStore, keyAt, pageOf, windowAt } from './store.ts'
import { withTheme, type Theme } from './theme.ts'
import type { Wallpaper } from './wallpaper.ts'

type Args = { id?: string; arguments?: Record<string, unknown>; theme?: string; shell?: unknown; skin?: Record<string, unknown>; app?: string; card?: boolean; side?: string; workspace?: number; wallpaper?: string }
/** A WebMCP tool, as `document.modelContext.registerTool` takes one. */
type Tool = {
  name: string
  description: string
  inputSchema: { type: 'object'; properties: object; required?: string[]; $defs?: object }
  annotations?: { readOnlyHint?: boolean }
  execute(a: Args): string | Promise<string>
}
type ModelContext = { registerTool(tool: Tool, options: { signal: AbortSignal }): unknown }
/** The host's hook to run an app's tool with arguments, by its entry's id or its tool's name, as the agent's model names
 * one: the address of the view its window shows, a name for it, and the tool's result (`fromMcpServer`'s `call`). None
 * where there is no such tool to run. */
export type CallTool = (
  app: string,
  args: Record<string, unknown>,
) => Promise<{ address: string; name: string; result: unknown }> | undefined

const which = {
  id: { type: 'string', description: 'A window or card by its id, as list_windows gives it.' },
  app: { type: 'string', description: "An app's name: its last window or card. With neither, the window in front." },
}
const workspace = { type: 'integer', minimum: 1, description: 'The workspace, counted from 1.' }
// The latest open_app request applied to each card, by its workspace and its view's address: the page's, so tools
// registered again by a <Desktop> mounted again still know it.
const cards = new Map<string, number>()
let requests = 0
const tool = (name: string, description: string, properties: object, execute: Tool['execute'], required: string[] = []): Tool => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required },
  execute,
})

/** Registers the tools until `signal` aborts; does nothing on a page without WebMCP. */
export function registerTools(
  store: DesktopStore,
  p: { shells: () => Shell[]; ownShells?: boolean; themes?: () => Theme[]; wallpapers: () => Wallpaper[]; call?: CallTool },
  signal: AbortSignal,
): void {
  const context = (document as { modelContext?: ModelContext }).modelContext
  if (!context) return
  const shown = () => {
    const s = store.getState()
    // What the user sees of it: an entry not listed is not the agent's to see or act on.
    return { s, n: s.shown, key: keyAt(s, s.shown), ws: s.visible.workspaces[s.shown] as Workspace | undefined }
  }
  // The desktop as the user sees it: its windows and cards, each by its id; with all, what may be opened and chosen.
  const desktop = (done: string, all = false) => {
    const { s, n, ws } = shown()
    const line = (o: Open) =>
      `- ${nameOf(s.listed, o)}, a ${o.mode} (id ${o.id})${o.minimised ? ', minimised' : ''}${o === (ws && front(ws)) ? ', in front' : ''}`
    const lines = [
      done,
      `Workspace ${n + 1} of ${s.doc.workspaces.length}; the desktop's shell ${s.doc.skin.shell ?? p.shells()[0]?.name}.`,
      ws?.open.length ? 'Open:' : 'Nothing is open.',
      ...(ws?.open.map(line) ?? []),
    ]
    for (const side of sides) {
      const entry = s.sidebars[side]
      if (entry) lines.push(`${side[0].toUpperCase()}${side.slice(1)} sidebar: ${sidebarName(s.listed, entry)}${entry.closed ? ', closed' : ''}.`)
    }
    if (all)
      lines.push(
        `Apps: ${s.listed.map((l) => l.name).join(', ')}.`,
        `Shells: ${p.shells().map((sh) => sh.name).join(', ')}.`,
        `Wallpapers: ${p.wallpapers().map((w) => w.name).join(', ')}.`,
        `Themes: ${(p.themes?.() ?? []).map((t) => t.name).join(', ') || 'none listed'}.`,
      )
    return lines.filter(Boolean).join('\n')
  }
  // An entry by its exact id, before one by its name.
  const listedAs = (name: string) => {
    const { listed } = store.getState()
    return listed.find((l) => l.id === name) ?? listed.find((l) => l.name.toLowerCase() === name.toLowerCase())
  }
  const unnamed = (name: string) => new Error(`No app is named "${name}"; list_windows shows the apps.`)
  // A window or card of an app by its name, among those open first: its entry's id, else the name list_windows shows
  // for it or its listed app's name. Else nothing of a listed app is open; else no app is of that name.
  const ofApp = (name: string, open: Open[]) => {
    const listed = store.getState().listed,
      entry = listedAs(name)
    const byId = (o: Open) => o.entry === name,
      byName = (o: Open) => nameOf(listed, o).toLowerCase() === name.toLowerCase() || (!!entry && o.entry === entry.id)
    if (open.some(byId)) return byId
    if (open.some(byName) || entry) return byName
    throw unnamed(name)
  }
  // On a phone a window is the screen: one an agent opens or brings forward is shown full screen, as a tap shows it;
  // only on the workspace shown, as the user may have turned to another while the tool ran.
  const onScreen = (done: { workspace: string; id?: string }) => {
    const s = store.getState()
    if (s.narrow && done.id && keyAt(s, s.shown) === done.workspace && windowAt(s, done.workspace, done.id)?.mode === 'window')
      s.setFull({ workspace: done.workspace, windowId: done.id })
  }
  // The window or card a tool works on: the one of the id given; else the app's last; else the front one; of `mode` alone
  // where it is given, so a tool on windows never takes a card.
  const target = (a: Args, mode?: Open['mode']) => {
    const ws = shown().ws,
      open = ws?.open ?? [],
      fits = (o: Open) => !mode || o.mode === mode
    const of = a.id === undefined && a.app !== undefined ? ofApp(a.app, open) : undefined
    const o =
      a.id !== undefined
        ? open.find((o) => o.id === a.id && fits(o))
        : of
          ? open.findLast((o) => of(o) && fits(o))
          : mode
            ? (open.findLast((o) => fits(o) && !o.minimised) ?? open.findLast(fits))
            : ws && front(ws)
    if (!o) throw new Error('Nothing of that is open.')
    return { o, name: nameOf(store.getState().listed, o) }
  }
  // A change says what it did: one the store did not make (refused, or nothing to change) is the tool's error, not a
  // success it reports.
  const dispatch = (a: Action) => {
    const done = store.getState().dispatch(shown().key, a)
    if (!done) throw new Error('That changed nothing: it is so already, or is not allowed here.')
    return done
  }
  const onWindow = (type: 'focus' | 'minimise' | 'zoom', said: string) => (a: Args) => {
    const { o, name } = target(a, 'window')
    const done = dispatch({ type, id: o.id })
    if (type === 'focus') onScreen(done)
    return desktop(`${said} ${name}.`)
  }
  // The workspace's index, where one past the last makes a new workspace only when `past` allows it.
  const index = (a: Args, past = false) => {
    const count = store.getState().doc.workspaces.length
    if (!Number.isInteger(a.workspace) || a.workspace! < 1 || a.workspace! > count + (past ? 1 : 0))
      throw new Error(`workspace is from 1 to ${count}.`)
    return a.workspace! - 1
  }

  const tools: Tool[] = [
    {
      ...tool('list_windows', 'The open windows and cards, each with its id, and the apps, shells and wallpapers to choose from.', {}, () =>
        desktop('', true),
      ),
      annotations: { readOnlyHint: true },
    },
    tool(
      'open_app',
      "Opens a listed app as a window, or as a card. With arguments, a new window of an MCP app is opened to show its tool called with them.",
      {
        app: { type: 'string', description: "The app's name." },
        card: { type: 'boolean' },
        arguments: { type: 'object', description: "An MCP app's tool arguments." },
      },
      async (a) => {
        if (!a.app) throw new Error('open_app takes app.')
        // The workspace the agent acts on, as it is now: the user may turn to another while the tool runs.
        const asked = shown()
        // The tool run first, where the host runs one for the app, a listed one or a tool of its own that no entry lists
        // (one with side effects, or one that needs arguments, which nothing but an agent's call opens); the window opens with its arguments and
        // result, as MCP Apps' host shows a call the model made, in one change. A tool of the exact name given is run
        // before an app listed under that title.
        const entry = listedAs(a.app)
        const running = a.arguments ? (p.call?.(a.app, a.arguments) ?? (entry && p.call?.(entry.id, a.arguments))) : undefined
        if (!entry && !running) throw unnamed(a.app)
        const request = ++requests
        // Only a call waits: an app opened without one opens at once, so two asked together land on one workspace.
        const ran = running ? await running : undefined
        // What a call opens is the view it answered with, however the agent spelled it: of the entry that owns its address.
        const app = ran ? listedItem(store.getState().listed, { address: ran.address }) : entry
        // A card is one per app and workspace, so two calls for one card race: the latest request wins, as in any fetch
        // race; an answer that comes after a later request's is refused.
        const card = a.card && ran && JSON.stringify([asked.key, ran.address])
        if (card && (cards.get(card) ?? 0) > request) throw new Error(`A later open_app of ${app?.name ?? ran!.name} replaced this one.`)
        if (card) cards.set(card, request)
        const address = ran?.address ?? entry!.address
        const done = store.getState().dispatch(asked.key, {
          type: 'open',
          item: { address, ...(!app && { name: ran!.name }) },
          ...(app && { entry: app.id }),
          mode: a.card ? 'card' : 'window',
          newWindow: !!a.arguments,
          activate: true,
          viewport: { w: view.w, h: view.h },
          ...(a.arguments && { state: { arguments: a.arguments, ...(ran && ran.result !== undefined && { result: ran.result }) } }),
        })
        const name = app?.name ?? ran!.name
        if (!done) throw new Error(`${name} could not be opened here.`)
        // A window opened for an entry with one instance that a sidebar shows is that sidebar, shown (store.ts).
        if (!done.id) return desktop(`Showed ${name} in its sidebar.`)
        onScreen(done)
        return desktop(`Opened ${name} as a ${a.card ? 'card' : 'window'}.`)
      },
      ['app'],
    ),
    tool('close_window', 'Closes a window or card.', which, (a) => {
      const { o, name } = target(a)
      dispatch({ type: 'close', id: o.id })
      return desktop(`Closed ${name}.`)
    }),
    tool('focus_window', 'Brings a window to the front.', which, onWindow('focus', 'Brought to the front:')),
    tool('minimize_window', 'Minimises a window.', which, onWindow('minimise', 'Minimised')),
    tool('zoom_window', 'Zooms a window to fill the desktop, or back.', which, onWindow('zoom', 'Zoomed')),
    tool(
      'snap_window',
      'Snaps a window to the left or right, as Ctrl+Alt with an arrow does: into that half; where a layout is chosen, the place beside it in its row; in the automatic arrangement, swapped with the window beside it.',
      { ...which, side: { enum: ['left', 'right'] } },
      (a) => {
        if (a.side !== 'left' && a.side !== 'right') throw new Error('side is left or right.')
        const { o, name } = target(a, 'window')
        const geometry = geometryOf(shellNamed(p.shells(), store.getState().doc.skin))
        // What the keys do, by the same function.
        const snap = snapAction(shown().ws!, o.id, a.side === 'left' ? -1 : 1, geometry)
        if (!snap) throw new Error(`${name} is at the ${a.side} already.`)
        dispatch(snap)
        return desktop(`Snapped ${name} to the ${a.side}.`)
      },
      ['side'],
    ),
    tool(
      'switch_workspace',
      'Shows another workspace.',
      { workspace },
      (a) => {
        store.getState().show(index(a))
        return desktop('')
      },
      ['workspace'],
    ),
    tool(
      'move_window_to_workspace',
      'Moves a window or card to another workspace; one past the last makes a new workspace.',
      { ...which, workspace },
      (a) => {
        const { o, name } = target(a),
          to = index(a, true),
          { n: from, key } = shown()
        if (to === from) return desktop(`${name} is in workspace ${to + 1} already.`)
        const done = store.getState().moveToWorkspace(key, keyAt(store.getState(), to), { id: o.id })
        if (!done) throw new Error(`${name} could not be moved: there is no room for another workspace.`)
        return desktop(`Moved ${name} to workspace ${pageOf(store.getState(), done.workspace) + 1}.`)
      },
      ['workspace'],
    ),
    tool('show_overview', 'Spreads out every window of the workspace.', {}, () => {
      store.getState().setOverview(true)
      if (!store.getState().overview) throw new Error('The overview is not drawn on a phone.')
      return desktop('Showing every window.')
    }),
    tool(
      'set_shell',
      'Draws the desktop with another shell, on every workspace.',
      { shell: { type: 'string', description: 'A shell list_windows shows.' } },
      (a) => {
        if (!p.shells().some((sh) => sh.name === a.shell))
          throw new Error(`shell is one of ${p.shells().map((sh) => sh.name).join(', ')}.`)
        const s = store.getState()
        s.setSkin({ ...s.doc.skin, shell: a.shell as string })
        return desktop(`The desktop is drawn with ${a.shell}.`)
      },
      ['shell'],
    ),
    tool(
      'set_wallpaper',
      'Changes the wallpaper.',
      { wallpaper: { type: 'string', description: 'A wallpaper list_windows shows.' } },
      (a) => {
        const names = p.wallpapers().map((w) => w.name)
        if (!a.wallpaper || !names.includes(a.wallpaper)) throw new Error(`wallpaper is one of ${names.join(', ')}.`)
        const s = store.getState()
        s.setSkin({ ...s.doc.skin, wallpaper: a.wallpaper as string })
        return desktop('Changed the wallpaper.')
      },
      ['wallpaper'],
    ),
    {
      ...tool(
        'add_shell',
        "Adds a shell of the user's own, or replaces their one of that name, and draws the desktop with it. A shell is a layout, the style tokens it changes, and the skin entries it suggests; what breaks its schema is refused with each fault.",
        {},
        (a) => {
          if (!p.ownShells) throw new Error("This desktop takes no shells of the user's own.")
          const faults = checkShell(a.shell)
          if (faults.length) throw new Error(`That is no shell:\n${faults.join('\n')}`)
          const shell = a.shell as Shell,
            own = store.getState().doc.shells ?? []
          if (p.shells().some((sh) => sh.name === shell.name) && !own.some((o) => (o as Shell).name === shell.name))
            throw new Error(`${shell.name} is one of the desktop's own shells; give the new one another name.`)
          // Added and drawn with in one change.
          store.getState().setDocument((d) => ({
            ...d,
            shells: [...own.filter((o) => (o as Shell).name !== shell.name), shell],
            skin: { ...d.skin, shell: shell.name },
          }))
          return desktop(`The desktop is drawn with ${shell.name}.`)
        },
      ),
      // The shell's schema names its parts by $ref, so its definitions stand at the root.
      inputSchema: {
        type: 'object',
        properties: { shell: { ...shellSchema, $schema: undefined, $id: undefined, $defs: undefined } },
        required: ['shell'],
        $defs: shellSchema.$defs,
      },
    },
    tool(
      'set_theme',
      "Applies a listed theme by name, lays entries over the user's skin, or both. A skin entry is a CSS custom property (shadcn's --primary, --background, --radius, ...; a shell's --bar-h, --window-r, ...), or `mode` (light, dark or auto). A color for both modes is light-dark(light, dark).",
      {
        theme: { type: 'string', description: 'A theme list_windows shows.' },
        skin: { type: 'object', additionalProperties: { type: 'string' } },
      },
      (a) => {
        const theme = a.theme === undefined ? undefined : p.themes?.().find((t) => t.name === a.theme)
        if (a.theme !== undefined && !theme) throw new Error(`No theme is named "${a.theme}"; list_windows shows the themes.`)
        const entries = Object.entries(a.skin ?? {})
        const refused = entries.find(([, v]) => typeof v !== 'string')
        if (refused) throw new Error(`skin.${refused[0]} is not a string.`)
        if (!theme && !entries.length) throw new Error('set_theme takes theme, skin or both.')
        const s = store.getState()
        // A theme replaces the look before it; entries are laid over what is there.
        const skin = a.skin as Record<string, string> | undefined
        s.setSkin({ ...(theme ? withTheme(s.doc.skin, theme) : s.doc.skin), ...skin })
        return desktop('Changed the theme.')
      },
    ),
  ]
  for (const t of tools)
    // Registration ends with the signal's abort on unmount, which rejects; any other failure is reported.
    void Promise.resolve(context.registerTool(t, { signal })).catch((e: unknown) => {
      if ((e as { name?: string })?.name !== 'AbortError') console.error(e)
    })
}
