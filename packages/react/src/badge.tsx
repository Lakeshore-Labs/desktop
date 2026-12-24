// What waits in an app, on its icon wherever it stands: a number, or a dot where there is no number to say. The host's to
// set as it changes (`setBadge` of the store, after the web's Badging API), never saved. A folder shows its apps' together.
import type { ReactNode } from 'react'
import { useStore } from 'zustand'
import type { Folder, Icon } from './core/index.ts'
import { isApp, type Entry } from './listed.ts'
import { useDesktop, type Badges } from './store.ts'

/** The badge of an icon, of an app by its id, or of a folder: its apps' numbers added, each app once; a dot where none has
 * a number. A shortcut or a file of an app is not the app, and has none. */
export function badgeOf(badges: Badges, listed: Entry[], of: string | Folder | Omit<Icon, 'id'>): number | true | undefined {
  if (typeof of === 'string') return badges[of]
  if (of.kind === 'icon') return of.entry !== undefined && isApp(listed, of) ? badges[of.entry] : undefined
  const apps = new Set(of.icons.filter((i) => isApp(listed, i)).map((i) => i.entry!))
  const all = [...apps].map((id) => badges[id]).filter((b) => b !== undefined)
  const sum = all.reduce<number>((n, b) => n + (b === true ? 0 : b), 0)
  return sum || (all.length ? true : undefined)
}

export function useBadge() {
  const { store, listed } = useDesktop(),
    badges = useStore(store, (s) => s.badges)
  return (of: Parameters<typeof badgeOf>[2]) => badgeOf(badges, listed, of)
}

/** After a name, for who hears it and does not see the badge. */
export const says = (badge?: number | true) =>
  badge === undefined ? '' : badge === true ? ', new notifications' : `, ${badge} notification${badge === 1 ? '' : 's'}`

export function Badge({ badge }: { badge?: number | true }) {
  if (badge === undefined) return null
  return (
    <span aria-hidden data-badge={badge} className="app-badge">
      {badge === true ? '' : badge > 99 ? '99+' : badge}
    </span>
  )
}

/** A tile in a box of its size, its badge at the corner: outside the tile, whose own corners cut what is in it. */
export const Badged = ({ badge, size, children }: { badge?: number | true; size: string; children: ReactNode }) => (
  <span className={`${size} @container relative block shrink-0`}>
    {children}
    <Badge badge={badge} />
  </span>
)
