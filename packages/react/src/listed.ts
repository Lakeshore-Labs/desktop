import type { ComponentType, ReactNode } from 'react'
import { normalize, type HomeThing, type Icon, type Item, type Open } from './core/document.ts'
import { sameThing } from './core/home.ts'
import type { Of, WorkspaceAction } from './core/workspace.ts'
import type { RendererProps } from './desktop.tsx'

/** The W3C Image Resource a Web App Manifest's `icons` holds. `theme` is MCP's, for an icon drawn in that mode alone. */
export type ImageResource = { src: string; sizes?: string; type?: string; purpose?: string; theme?: 'light' | 'dark' }

/** What an app offers beside itself, as "New note": listed first in its icon's menu, and an icon of its own where the user puts
 * one. Its id is one of its entry's and stays while it means the same: an icon keeps that alone, so a function is never
 * saved. It opens an address as that app, or does what the host's function does and nothing else. */
export type Shortcut = {
  id: string
  name: string
  /** The address of an image; or a glyph in `currentColor`, as an entry's `icon` is, drawn on its app's colour. Its app's own
   * picture when not given. */
  icon?: ReactNode
} & ({ address: string } | { run(): void })

/** An entry of the host's: what the dock and the launcher list. */
export type Entry = {
  id: string
  name: string
  /** Where it opens. */
  address: string
  /** The addresses that are this entry's, as a Web App Manifest's `scope`; by default the folder of its address. */
  scope?: string
  /** Whether it may have several windows. */
  multiple?: boolean
  /** Whether it is a page of its own on a narrow screen: tapped there, the browser goes to its address, as a link
   * does, so the address, the browser's Back and a reload are that page's. A window like any other on a wide screen.
   * An address in place of true is where that page is, where it is not at `address`: an app's own origin, say. */
  page?: boolean | string
  /** A finished picture, drawn as given: the same as one icon of purpose `any`. */
  tile?: string
  /** Its icons, as a Web App Manifest's: the app's own artwork, which the shell cuts and finishes. */
  icons?: ImageResource[]
  /** Its colour, as a manifest's `background_color`: its tile's ground and its windows' edge; from its name when not given. */
  color?: string
  /** Its glyph in `currentColor`, as an icon library's component draws one (a monochrome icon). */
  icon?: ReactNode
  /** What draws its items, where it is not the renderer of their address's scheme. It draws every window the entry
   * opened, wherever that window's address has gone since, so it does not trust the address it is given. */
  renderer?: ComponentType<RendererProps>
  /** The folder of the launcher it is in, by the folder's name: the host's to say, and not on Home or in the dock. Found
   * by its own name as any other. */
  folder?: string
  /** What it offers beside itself, in the order given. */
  shortcuts?: Shortcut[]
}

// The entry's scope: its own; else, for an address that has an origin, its folder, as a Web App Manifest's default is.
// An address with no origin (`ui:`, a host's own scheme) has no folder: its entry owns that address alone.
const scopeOf = (entry: Entry) =>
  entry.scope ?? (URL.parse(entry.address)?.origin !== 'null' && URL.canParse('.', entry.address) ? new URL('.', entry.address).href : undefined)
/** The one entry an item is of: the one at its address, else the one whose scope holds it, the most specific where
 * several do, so no item is two entries'. */
export function listedItem(listed: Entry[], item: Item): Entry | undefined {
  const exact = listed.find((l) => normalize(l.address) === normalize(item.address))
  if (exact) return exact
  let found: Entry | undefined,
    length = -1
  for (const l of listed) {
    const scope = scopeOf(l)
    if (scope !== undefined && scope.length > length && within(item.address, scope)) [found, length] = [l, scope.length]
  }
  return found
}
/** The entry of a window, a card, an icon or a sidebar's app: the one that opened it, else the one that owns its
 * address. Everything that asks which entry something is of asks here, so a window that has left its entry's scope
 * is still that entry's. */
export const entryOf = (listed: Entry[], of: Of) =>
  listed.find((l) => l.id === of.entry) ?? listedItem(listed, of.item)
/** What it is called: its item's own name, its entry's, else its address's host. */
export const nameOf = (listed: Entry[], of: Of) =>
  of.item.name ?? entryOf(listed, of)?.name ?? (URL.parse(of.item.address)?.host || of.item.address)

/** The shortcut an icon is, as its entry offers it now. */
export const shortcutOf = (listed: Entry[], i: { entry?: string; shortcut?: string }): Shortcut | undefined =>
  i.shortcut === undefined ? undefined : listed.find((l) => l.id === i.entry)?.shortcuts?.find((s) => s.id === i.shortcut)

// A shortcut's address as its app's page would link it: a relative one, as a Web App Manifest's may be, is its app's.
const shortcutAddress = (to: string, app: string) => (URL.canParse(to) ? to : (URL.parse(to, app)?.href ?? to))

/** What an icon is of, as an item and its entry: its own item; its shortcut, under its name and picture; else its entry's
 * address, as the host gives it now. None where its entry is not listed or does not offer the shortcut. */
export function ofIcon(listed: Entry[], i: { entry?: string; item?: Item; shortcut?: string }): Of | undefined {
  const address = listed.find((l) => l.id === i.entry)?.address
  if (i.shortcut !== undefined) {
    const s = shortcutOf(listed, i)
    return s && { entry: i.entry, item: { address: 'address' in s ? shortcutAddress(s.address, address!) : address!, name: s.name, ...(typeof s.icon === 'string' && { icon: s.icon }) } }
  }
  const item = i.item ?? (address === undefined ? undefined : { address })
  return item && { ...(i.entry !== undefined && { entry: i.entry }), item }
}
/** What an icon's tile is drawn from: its own picture, under its own name; else its entry's. A shortcut with no picture is
 * drawn as its app is, whose name gives a tile of no artwork its letter and its colour. */
export function iconTile(listed: Entry[], i: { entry?: string; shortcut?: string }, of: Of) {
  const entry = entryOf(listed, of),
    glyph = shortcutOf(listed, i)?.icon
  if (entry && glyph && typeof glyph !== 'string') return { ...entry, tile: undefined, icons: undefined, icon: glyph }
  return { ...entry, name: i.shortcut !== undefined && !of.item.icon && entry ? entry.name : nameOf(listed, of), tile: of.item.icon ?? entry?.tile }
}
/** Whether an icon is a listed app itself, not one of its files or shortcuts or a link: of its entry, at its entry's own address. */
export const isApp = (listed: Entry[], i: { entry?: string; item?: Item; shortcut?: string }) => {
  const entry = listed.find((l) => l.id === i.entry)
  return !!entry && i.shortcut === undefined && (!i.item || normalize(i.item.address) === normalize(entry.address))
}

const owned = <T extends HomeThing | Omit<Icon, 'id'>>(listed: Entry[], t: T): T =>
  t.kind === 'icon' && t.item && t.entry === undefined ? { ...t, entry: listedItem(listed, t.item)?.id } : t

/** Whether what stands there is the icon given: the same thing, or both the same app itself, whether written with its
 * entry's own address or by its entry alone. A file or a link saved with no entry is that of the entry that owns it. */
export const isIcon = (listed: Entry[], there: HomeThing, icon: Omit<Icon, 'id'>) => {
  const a = owned(listed, there),
    b = owned(listed, icon)
  return sameThing(a, b) || (a.kind === 'icon' && a.entry === b.entry && isApp(listed, a) && isApp(listed, b))
}

/** Whether an address is within a scope, as the Web App Manifest defines it: the same origin, and a path that starts with the scope's. */
export function within(address: string, scope: string): boolean {
  const target = URL.parse(address),
    s = URL.parse(scope)
  if (!target || !s) return false
  // A scheme with no origin (`ui:`, a host's own) compares as written, against a scope its entry gave.
  if (target.origin === 'null' || s.origin === 'null') return address.startsWith(scope)
  return target.origin === s.origin && target.pathname.startsWith(s.pathname)
}

/** The members of a Web App Manifest that an entry is made from. */
export type Manifest = {
  id?: string
  name?: string
  short_name?: string
  start_url?: string
  scope?: string
  icons?: { src: string; sizes?: string; type?: string; purpose?: string }[]
  background_color?: string
}

/** The listed entry for a web app, from its manifest and the manifest's own address, as a browser reads one to install it. */
export function fromManifest(manifest: Manifest, manifestUrl: string): Entry {
  const start = new URL(manifest.start_url ?? '.', manifestUrl).href
  return {
    id: new URL(manifest.id ?? start, start).href,
    name: manifest.short_name ?? manifest.name ?? new URL(start).host,
    icons: manifest.icons?.flatMap((i) => {
      const src = URL.parse(i.src, manifestUrl)
      return src ? [{ ...i, src: src.href }] : []
    }),
    color: manifest.background_color,
    address: start,
    scope: new URL(manifest.scope ?? '.', manifest.scope ? manifestUrl : start).href,
  }
}

/** What a click on an icon does. The app's own address is the app: its window comes forward, or opens. One of its items
 *  is that item: a window already showing it comes forward; else, for an app with several windows, a window of its
 *  own opens, and for an app with one window, that window goes to it (unless a sidebar shows the app: the sidebar is
 *  shown as it is, store.ts). An item of no app opens as it always has. */
export function iconOpen(listed: Entry[], windows: Open[], of: Of, viewport: { w: number; h: number }): WorkspaceAction {
  const { item } = of,
    entry = entryOf(listed, of)
  const open = { type: 'open', item, viewport } as const
  if (!entry) return { ...open, activate: true }
  if (normalize(item.address) === normalize(entry.address)) return { ...open, entry: entry.id, activate: true }
  const showing = windows.findLast(
    (o) => o.entry === entry.id && normalize(o.item.address) === normalize(item.address),
  )
  if (showing) return { type: 'focus', id: showing.id }
  return entry.multiple ? { ...open, entry: entry.id, newWindow: true } : { ...open, entry: entry.id }
}

/** Where a narrow screen goes for an item of a `page` entry, as a link would; undefined for any other, which is
 * drawn. An item below the entry's address is as far below its page's. */
export function pageAddress(listed: Entry[], of: Of): string | undefined {
  const entry = entryOf(listed, of)
  if (!entry?.page) return
  if (entry.page === true) return of.item.address
  return of.item.address.startsWith(entry.address) ? entry.page + of.item.address.slice(entry.address.length) : entry.page
}
