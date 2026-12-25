// Undoing a change to Home and the dock: what the containers it changed held before. Windows, the skin and what a card's
// page keeps are not its own, so going back over it leaves them as they are now.
import { findThing } from './home.ts'
import type { Card, Document, HomeThing } from './document.ts'

/** What to put back: the dock, where it changed, and each changed workspace's Home by its id. */
export type Step = { dock?: { was: Document['dock'] }; homes: Record<string, HomeThing[]> }

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** What takes `now` back to `was`; none where Home and the dock are the same. A workspace made since had nothing. */
export function stepBack(was: Document, now: Document): Step | undefined {
  const homes: Step['homes'] = {}
  for (const w of now.workspaces) {
    const had = was.workspaces.find((x) => x.id === w.id)?.home ?? []
    if (!same(had, w.home)) homes[w.id] = had
  }
  const dock = !same(was.dock ?? [], now.dock ?? [])
  if (dock || Object.keys(homes).length) return { ...(dock && { dock: { was: was.dock } }), homes }
}

/** The document with the step taken. A card there now keeps what it shows and what its page last said, and has its place back. */
export function takeStep(d: Document, step: Step): Document {
  const back = (things: HomeThing[]) =>
    things.map((t) => {
      const now = t.kind === 'card' ? findThing(d, t.id)?.thing : undefined
      if (now?.kind !== 'card') return t
      const { cells: _, ...rest } = now
      return { ...rest, ...((t as Card).cells && { cells: (t as Card).cells }) }
    })
  const { dock, ...rest } = d
  const docked = step.dock ? step.dock.was : dock
  return { ...rest, ...(docked && { dock: docked }), workspaces: d.workspaces.map((w) => (step.homes[w.id] ? { ...w, home: back(step.homes[w.id]) } : w)) }
}
