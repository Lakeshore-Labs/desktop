// The sidebars: which app is in one is the host's to say (<Desktop sidebars>), held by the store as the listed entries are
// and never saved, so neither the user nor an agent's tool moves an app in or out, and a document from elsewhere does not
// take one away; the document keeps what is the user's of each side. sidebar.tsx draws one.
import { normalize, type Document, type Item } from './core/index.ts'
import type { Sidebar as SidebarState } from './core/document.gen.ts'
import type { Layout } from './shell.ts'
import { listedItem, nameOf, type Entry } from './listed.ts'
import { view } from './view.ts'

export type { SidebarState }
export type Side = 'left' | 'right'
export const sides: Side[] = ['left', 'right']
const WIDTH = 360,
  LEAST = 280,
  WORKSPACE_LEAST = 480

/** The widths a sidebar may take: no narrower than LEAST, and no wider than leaves the workspaces room. */
export const widthRange = () => ({ min: LEAST, max: Math.max(LEAST, view.outer - WORKSPACE_LEAST) })
/** The sidebar's width, kept within its range. */
export const widthOf = (entry: SidebarState) => {
  const { min, max } = widthRange()
  return Math.round(Math.max(min, Math.min(entry.width ?? WIDTH, max)))
}

export type SidebarVariant = NonNullable<Layout['sidebar']>
export const sidebarVariants: SidebarVariant[] = ['inset', 'under', 'full']
/** How the sidebars are drawn: the skin's `sidebar`, which the user picks in the Control Center, else the shell's own,
 * else `inset`. */
export const variantOf = (shell: { layout: Pick<Layout, 'sidebar'> }, skin: Record<string, string | undefined>): SidebarVariant =>
  sidebarVariants.find((f) => f === skin.sidebar) ?? shell.layout.sidebar ?? 'inset'

export const withSidebarState = (d: Document, side: Side, entry: SidebarState): Document => ({
  ...d,
  sidebars: { ...d.sidebars, [side]: entry },
})

/** A sidebar as it is drawn: the app the host puts in it, with what of it is the user's (the document's). */
export type Shown = SidebarState & { item: Item }
/** The sidebars drawn: a side the host puts an app in, with what the document keeps of it; none where the host puts none. */
export const sidebarsOf = (d: Document, host: Partial<Record<Side, Item>>): Partial<Record<Side, Shown>> =>
  Object.fromEntries(sides.flatMap((side) => (host[side] ? [[side, { ...d.sidebars?.[side], item: host[side] }]] : [])))

/** The key a side's saved state and title are kept under: the listed entry of the app it shows, else, for an app of no
 * listed entry, its address. Each kind has its own prefix, so no entry id can name an address's key. */
export const ownerOf = (listed: Entry[], item: Item): string => {
  const id = listedItem(listed, item)?.id
  return id !== undefined ? `entry:${id}` : `address:${normalize(item.address)}`
}

/** What a side is called: the title its app saved, else the name of the app it shows now (by its item). */
export const sidebarName = (listed: Entry[], e: Shown): string =>
  e.apps?.[ownerOf(listed, e.item)]?.title || nameOf(listed, { item: e.item, entry: listedItem(listed, e.item)?.id })
