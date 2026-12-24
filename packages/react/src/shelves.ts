// What the launcher and a phone's apps list: the entries in no folder, then the folders the host puts the rest in
// (`folder` of an entry), each drawn as a folder on Home is. Searching looks through every entry, in a folder or not.
import { useState } from 'react'
import type { Folder } from './core/index.ts'
import type { Entry } from './listed.ts'
import { useDesktop } from './store.ts'

const folderOf = (name: string, entries: Entry[]): Folder => ({
  kind: 'folder',
  id: `launcher:${name}`,
  name,
  icons: entries.map((l) => ({ kind: 'icon', id: `launcher:${l.id}`, entry: l.id })),
})

/** The entries and the folders to list for what is typed; `inside` the folder open, by its name, which `enter` opens and,
 * of none, leaves. A folder of one is that entry, and a host that draws no folders (`folder` null) has none here. */
export function useShelves(query: string) {
  const { listed, folder } = useDesktop()
  const [entered, enter] = useState<string>()
  const by = new Map<string, Entry[]>()
  if (folder !== null) for (const l of listed) if (l.folder) by.set(l.folder, [...(by.get(l.folder) ?? []), l])
  for (const [name, its] of by) if (its.length < 2) by.delete(name)
  const inside = !query.trim() && entered !== undefined && by.has(entered) ? entered : undefined
  if (query.trim()) return { entries: listed, folders: [], inside, enter }
  if (inside !== undefined) return { entries: by.get(inside)!, folders: [], inside, enter }
  return {
    entries: listed.filter((l) => !l.folder || !by.has(l.folder)),
    folders: [...by].map(([name, its]) => folderOf(name, its)),
    inside,
    enter,
  }
}
