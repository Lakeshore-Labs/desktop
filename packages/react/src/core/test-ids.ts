// For the reducer's tests: `reduce`, with an open that names no id given the next of its kind in the workspace
// (`window:3`), as the store gives each one an id of its own.
import type { Workspace } from './document.ts'
import { reduce as reduced, type WorkspaceAction } from './workspace.ts'

export function reduce(ws: Workspace, a: WorkspaceAction): Workspace {
  if (a.type !== 'open' || a.id) return reduced(ws, a)
  const n = [...ws.open, ...(ws.closed ?? []), ...(ws.previous ?? [])].map((o) => Number(o.id.split(':')[1]) || 0)
  return reduced(ws, { ...a, id: `${a.mode}:${1 + Math.max(0, ...n)}` })
}
