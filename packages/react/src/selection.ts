// What is done to several icons at once, each a single step to undo.
import type { DockThing } from './core/index.ts'
import type { DesktopStore } from './store.ts'

/** Whether they can be put together: icons, with one folder among them at most, which takes the rest. */
export const groupable = (things: readonly DockThing[]) => things.length > 1 && things.filter((t) => t.kind === 'folder').length < 2

/** Puts the icons in the folder among them, or in a new one called `name`, at the first; its id. */
export function groupAll(store: DesktopStore, things: readonly DockThing[], name?: string): string | undefined {
  if (!groupable(things)) return
  const onto = things.find((t) => t.kind === 'folder') ?? things[0]
  return groupOnto(store, things.filter((t) => t !== onto).map((t) => t.id), onto.id, name)
}

/** Puts the icons of the ids in the folder of `onto`, or with the icon of it in a new one; the folder's id. */
export const groupOnto = (store: DesktopStore, icons: readonly string[], onto: string, name?: string): string | undefined =>
  store.getState().together(() => {
    let into: string | undefined
    for (const icon of icons) into = store.getState().home({ type: 'group', icon, onto: into ?? onto, name })?.id ?? into
    return into
  })

/** Takes them off Home; how many went. */
export const removeAll = (store: DesktopStore, things: readonly { id: string }[]): number =>
  store.getState().together(() => things.filter((t) => store.getState().home({ type: 'remove', id: t.id })).length)
