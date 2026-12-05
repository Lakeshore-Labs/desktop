// HALCYON's motion between the orb and the desktop: a window the agent (or anyone) opens flies out of the orb, and the
// desktop floats a little against the room as the pointer moves (parallax: the lake behind moves the other way), as
// a window in a room does when you move your head. Decoration only: the desktop's own windows are never moved; a glass
// ghost does the flying, and the float is a 2D shift of the desktop's element (a 3D tilt breaks the glass's backdrop
// blur) that eases back to rest whenever a pointer is down, so dragging and clicking stay exact.
import { useEffect, useSyncExternalStore } from 'react'
import { animate, createAnimatable, createScope, utils, type Scope } from 'animejs'
import type { DesktopStore } from '@lakeshore-labs/desktop-react'

const preference = matchMedia('(prefers-reduced-motion: reduce)')
const onPreference = (changed: () => void) => {
  preference.addEventListener('change', changed)
  return () => preference.removeEventListener('change', changed)
}
export const useReducedMotion = () => useSyncExternalStore(onPreference, () => preference.matches)

/** A window that appears flies out of the orb: a pane of glass from the orb's centre to the window's place. */
export function FlyOut({ store }: { store: DesktopStore }) {
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced) return
    let active = true
    const flights = new Set<Scope>()
    const stop = store.subscribe((s, was) => {
      const workspace = s.doc.workspaces[s.shown], key = workspace?.id
      const before = was.doc.workspaces.find((w) => w.id === key)
      if (!workspace || workspace === before) return
      for (const { id, mode } of workspace.open) {
        if (mode !== 'window' || before?.open.some((o) => o.id === id && o.mode === 'window')) continue
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const current = store.getState()
          if (!active || current.doc.workspaces[current.shown]?.id !== key) return
          const win = document.querySelector<HTMLElement>(`[data-shown][data-key="${CSS.escape(key)}"] [data-window-id="${CSS.escape(id)}"]`)
          const eye = document.querySelector<HTMLElement>('.eye')
          if (!win || !eye?.getClientRects().length) return
          const to = win.getBoundingClientRect(), from = eye.getBoundingClientRect()
          const ghost = document.createElement('div')
          ghost.className = 'fly-ghost'
          Object.assign(ghost.style, { left: `${from.left + from.width / 2 - 30}px`, top: `${from.top + from.height / 2 - 30}px`, width: '60px', height: '60px' })
          document.body.append(ghost)
          const flight = createScope()
          flights.add(flight)
          flight.add(() => {
            animate(ghost, {
              left: to.left, top: to.top, width: to.width, height: to.height, borderRadius: ['50%', '32px'],
              opacity: [{ to: 1, duration: 120 }, { to: 0, duration: 260, delay: 380 }],
              duration: 640, ease: 'outExpo', onComplete: () => ghost.remove(),
            })
            animate(win, { opacity: [0, 1], duration: 420, delay: 260, ease: 'outQuad', onComplete: () => flights.delete(flight) })
            return () => ghost.remove()
          })
        }))
      }
    })
    return () => { active = false; stop(); flights.forEach((flight) => flight.revert()) }
  }, [store, reduced])
  return null
}

/** The desktop floats a few pixels with the pointer, against the room behind it; at rest while a pointer is down. */
export function Tilt() {
  const reduced = useReducedMotion()
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('[data-desktop]')
    if (!el || reduced) return
    const float = createAnimatable(el, { x: 1200, y: 1200, ease: 'outQuad' })
    let down = false
    const move = (e: PointerEvent) => {
      if (down) return
      float.x(utils.clamp((e.clientX / innerWidth - 0.5) * 14, -7, 7))
      float.y(utils.clamp((e.clientY / innerHeight - 0.5) * 10, -5, 5))
    }
    const press = () => { down = true; float.x(0); float.y(0) }
    const release = () => { down = false }
    addEventListener('pointermove', move); addEventListener('pointerdown', press, true); addEventListener('pointerup', release, true)
    return () => { removeEventListener('pointermove', move); removeEventListener('pointerdown', press, true); removeEventListener('pointerup', release, true); float.revert() }
  }, [reduced])
  return null
}
