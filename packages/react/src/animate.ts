// An element's place on screen, its x, y, width and height, and its scale and fade, written at once or animated by
// motion's animate(). The six are motion's values, bound to the element's style once and animated as values, so every
// frame is motion's own and a write at once sticks: it stops what is under way, jumps the values and writes the style in
// the same tick, so the next spring starts from where the element is, at no speed. An animation settles when it
// completes or another cuts in (motion's animationComplete and animationCancel), never on a timer. Under reduced motion
// every animation is a write at once.
import { animate, motionValue, styleEffect, type MotionValue } from 'motion'
import type { Box } from './core/index.ts'

/** A window settling into a new place. */
const SPRING = { type: 'spring', visualDuration: 0.42, bounce: 0.14 } as const
/** Something small, quick: a window coming or going, the island, the dock. */
export const QUICK = { type: 'spring', visualDuration: 0.3, bounce: 0.18 } as const

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

type Key = 'x' | 'y' | 'width' | 'height' | 'scale' | 'opacity'
type To = Partial<Record<Key, number | number[]>>
const values = new WeakMap<HTMLElement, Record<Key, MotionValue<number>>>()

const valuesOf = (el: HTMLElement, b: Box) => {
  let v = values.get(el)
  if (!v) {
    v = {
      x: motionValue(b.x),
      y: motionValue(b.y),
      width: motionValue(b.w),
      height: motionValue(b.h),
      scale: motionValue(1),
      opacity: motionValue(1),
    }
    values.set(el, v)
    styleEffect(el, v)
  }
  return v
}

// At once, this tick: each value at its target's last keyframe, which stops whatever is moving it.
const jump = (el: HTMLElement, b: Box, to: To) => {
  const v = valuesOf(el, b)
  for (const [k, t] of Object.entries(to) as [Key, number | number[]][]) v[k].jump(Array.isArray(t) ? t[t.length - 1] : t)
  styleEffect.flush(el)
}

// Each value toward its target, or at once under reduced motion. Settled once every one completes, or as soon as
// another animation, or a write at once, cuts into any of them: what is moving it now is someone else's.
const run = (el: HTMLElement, b: Box, to: To, options: object): Promise<void> => {
  if (reduced()) return Promise.resolve(jump(el, b, to))
  const v = valuesOf(el, b)
  return new Promise<void>((done) => {
    const moving = (Object.entries(to) as [Key, number | number[]][])
      .map(([k, t]) => (animate(v[k], t, options), v[k]))
      .filter((m) => m.isAnimating())
    let left = moving.length
    if (!left) return done()
    const offs = moving.flatMap((m) => [m.on('animationCancel', end), m.on('animationComplete', () => --left || end())])
    function end() {
      for (const off of offs) off()
      done()
    }
  })
}
const place = (b: Box) => ({ x: b.x, y: b.y, width: b.w, height: b.h })

/** At once, this tick; its scale and fade as they are. */
export const jumpTo = (el: HTMLElement, b: Box): void => jump(el, b, place(b))

/** On a spring from wherever the element is, its speed kept. */
export function springTo(el: HTMLElement, b: Box): void {
  void run(el, b, place(b), SPRING)
}

/** Whole at its box, at once: after an exit, once the document has hidden it. */
export function reset(el: HTMLElement, b: Box): void {
  el.style.transformOrigin = ''
  jump(el, b, { ...place(b), scale: 1, opacity: 1 })
}

/** Coming in: from a little smaller and clear. */
export function enter(el: HTMLElement, b: Box): void {
  void run(el, b, { scale: [0.94, 1], opacity: [0, 1] }, QUICK)
}

// A box shrunk into the centre of `to`, a dock's entry: where it goes and how small.
const into = (b: Box, to: DOMRect) => ({
  x: to.x + to.width / 2 - b.w / 2,
  y: to.y + to.height / 2 - b.h / 2,
  scale: Math.max(0.08, to.width / b.w),
})

/** Going: smaller and clear, toward `to` when given (a dock's entry). Settles when it is gone, or when something else
 * moves it meanwhile. */
export function exit(el: HTMLElement, b: Box, to?: DOMRect): Promise<void> {
  return to
    ? run(el, b, { ...into(b, to), opacity: 0 }, { ...QUICK, visualDuration: 0.36, bounce: 0 })
    : run(el, b, { scale: 0.96, opacity: 0 }, { duration: 0.14, ease: 'easeIn' })
}

/** Grown back out of `from` (a dock's entry) to its box. */
export function restoreFrom(el: HTMLElement, b: Box, from?: DOMRect): void {
  if (!from) return enter(el, b)
  const { x, y, scale } = into(b, from)
  void run(el, b, { x: [x, b.x], y: [y, b.y], scale: [scale, 1], opacity: [0, 1] }, SPRING)
}

// The element scaled about its top left corner so its box `b` shows as `r`, at its proportions, centred in it.
const within = (b: Box, r: { x: number; y: number; w: number; h: number }) => {
  const scale = r.w / b.w
  return { x: r.x + (r.w - b.w * scale) / 2, y: r.y + (r.h - b.h * scale) / 2, scale }
}
const rect = (r: DOMRect) => ({ x: r.x, y: r.y, w: r.width, h: r.height })

/** Into `to`, its place in the overview, on a spring, scaled about its top left corner at its own width
 * and height, so its page is not laid out again; out of `from` (a dock's entry) and faded in when given. */
export function enterOverview(el: HTMLElement, b: Box, to: Box, from?: DOMRect): void {
  el.style.transformOrigin = '0 0'
  if (from) jump(el, b, { ...within(b, rect(from)), opacity: 0 })
  void run(el, b, { ...within(b, to), width: b.w, height: b.h, opacity: 1 }, SPRING)
}

/** Out of the overview: back to its box, whole, or into `to` (a dock's entry, a workspace's picture)
 * and faded out; then its corner let go. Settles once there, or when something else moves it meanwhile. */
export function exitOverview(el: HTMLElement, b: Box, to?: DOMRect): Promise<void> {
  const there = to ? { ...within(b, rect(to)), opacity: 0 } : { x: b.x, y: b.y, scale: 1, opacity: 1 }
  return run(el, b, { ...there, width: b.w, height: b.h }, SPRING).then(() => {
    if (values.get(el)?.scale.get() === 1) el.style.transformOrigin = ''
  })
}

/** Faded away, or shown again: the desktop's windows while its grid is edited. */
export function fade(el: HTMLElement, b: Box, out: boolean): void {
  void run(el, b, { opacity: out ? 0 : 1 }, QUICK)
}
