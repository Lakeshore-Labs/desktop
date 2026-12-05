// The box the workspaces are drawn in, in the browser's viewport, and its element: the desktop less its sidebars. Every coordinate the desktop works
// in (a window's box, a pointer, an element's rectangle) is measured from this box's corner, and
// what it portals is put inside the element, so a desktop beside a host's own panels stays in its place.
// ponytail: one desktop a page; hold this in the store when a page needs two.
export const view = {
  el: undefined as HTMLElement | undefined,
  x: 0,
  y: 0,
  w: typeof innerWidth === 'number' ? innerWidth : 420,
  h: typeof innerHeight === 'number' ? innerHeight : 800,
  /** The whole desktop's width: the box and the sidebars beside it. A phone is told by this, not by the box. */
  outer: typeof innerWidth === 'number' ? innerWidth : 420,
}
const watchers = new Set<() => void>()
export const onView = (changed: () => void) => {
  watchers.add(changed)
  return () => void watchers.delete(changed)
}

/** Takes `el` as the desktop and keeps `view` its box until the returned function is called. */
export function watch(el: HTMLElement): () => void {
  const measure = () => {
    const r = el.getBoundingClientRect(),
      outer = (el.closest('[data-desktop]') ?? el).getBoundingClientRect().width || r.width
    // A host may reserve the foot of the workspaces for its own controls. The chrome keeps the whole box.
    const h = Math.max(0, r.height - (parseFloat(getComputedStyle(el).paddingBottom) || 0))
    if (r.x === view.x && r.y === view.y && r.width === view.w && h === view.h && outer === view.outer) return
    Object.assign(view, { x: r.x, y: r.y, w: r.width, h, outer })
    for (const changed of watchers) changed()
  }
  view.el = el
  measure()
  const sized = new ResizeObserver(measure)
  sized.observe(el)
  // The box moves without changing size when the page around it scrolls or is laid out again.
  const stop = new AbortController()
  addEventListener('resize', measure, { signal: stop.signal })
  addEventListener('scroll', measure, { signal: stop.signal, capture: true, passive: true })
  return () => {
    sized.disconnect()
    stop.abort()
    if (view.el === el) view.el = undefined
  }
}

/** An element's rectangle, from the desktop's corner. */
export function rectOf(el: Element): DOMRect
export function rectOf(el: Element | null | undefined): DOMRect | undefined
export function rectOf(el: Element | null | undefined) {
  if (!el) return
  const r = el.getBoundingClientRect()
  return new DOMRect(r.x - view.x, r.y - view.y, r.width, r.height)
}
