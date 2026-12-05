// HALCYON's orb: a sphere of glass with light moving inside it, two thin glass halos tilted round it, and a soft
// caustic on the ground beneath, in the manner of visionOS's materials. Animated with anime.js: on mount the orb
// blooms in and the halos settle; then the light inside drifts and the halos orbit, at a speed that eases with
// `state`: idle (slow, breathing), listening (the user is typing: cooler, brighter), busy (the light swirls, the halos
// spin, the orb pulses), attention (warm light: the agent waits on an answer from the user). It leans toward the pointer.
import { useEffect, useRef } from 'react'
import { animate, createAnimatable, createTimer, utils, type JSAnimation } from 'animejs'
import { useReducedMotion } from './motion.tsx'

export type EyeState = 'idle' | 'listening' | 'busy' | 'attention'

const SPEED: Record<EyeState, number> = { idle: 1, listening: 2.4, busy: 6, attention: 1.8 }

export function Eye({ state, size = 260 }: { state: EyeState; size?: number }) {
  const reduced = useReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const loops = useRef<JSAnimation[]>([])
  const speed = useRef({ v: 1 })

  useEffect(() => {
    if (reduced) return
    const el = root.current!
    const q = (s: string) => el.querySelector<HTMLElement>(s)!
    const bloom = animate(q('.g-sphere'), { scale: [0.4, 1], opacity: [0, 1], duration: 1400, ease: 'outElastic(1, .7)' })
    const halos = animate(el.querySelectorAll('.g-halo'), { opacity: [0, 1], duration: 1200, delay: 250, ease: 'outExpo' })
    loops.current = [
      animate(q('.g-light.a'), { rotate: 360, duration: 16000, loop: true, ease: 'linear' }),
      animate(q('.g-light.b'), { rotate: -360, duration: 23000, loop: true, ease: 'linear' }),
      animate(q('.g-light.c'), { rotate: 360, duration: 31000, loop: true, ease: 'linear' }),
      animate(q('.g-halo.h1 .g-spin'), { rotate: 360, duration: 26000, loop: true, ease: 'linear' }),
      animate(q('.g-halo.h2 .g-spin'), { rotate: -360, duration: 34000, loop: true, ease: 'linear' }),
    ]
    // the light inside wanders: its centre drifts to a new place now and then
    const core = createAnimatable(q('.g-core'), { x: 2600, y: 2600, ease: 'inOutSine' })
    const wander = createTimer({
      duration: 3200, loop: true,
      onLoop: () => { core.x(utils.random(-14, 14)); core.y(utils.random(-10, 10)) },
    })
    // gaze: the orb leans toward the pointer and its highlights slide the other way, as light on a curved glass would
    const lean = createAnimatable(el, { rotateX: 900, rotateY: 900, ease: 'outQuad' })
    const glint = createAnimatable(el.querySelectorAll('.g-spec'), { x: 700, y: 700, ease: 'outQuad' })
    const look = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      const dx = utils.clamp((e.clientX - (r.left + r.width / 2)) / innerWidth, -0.5, 0.5)
      const dy = utils.clamp((e.clientY - (r.top + r.height / 2)) / innerHeight, -0.5, 0.5)
      lean.rotateY(dx * 26); lean.rotateX(-dy * 22)
      glint.x(-dx * 18); glint.y(-dy * 14)
    }
    addEventListener('pointermove', look)
    return () => {
      removeEventListener('pointermove', look)
      for (const a of [bloom, halos, ...loops.current, wander, core, lean, glint]) a.revert()
    }
  }, [reduced])

  useEffect(() => {
    if (reduced) return
    const el = root.current!
    const change = animate(speed.current, { v: SPEED[state], duration: 1000, ease: 'outQuad', onUpdate: () => loops.current.forEach((a) => (a.speed = speed.current.v)) })
    const [amp, ms] = { idle: [1.015, 5200], listening: [1.035, 1500], busy: [1.045, 1100], attention: [1.03, 1700] }[state]
    const pulse = animate(el.querySelector('.g-sphere')!, { scale: [1, amp, 1], duration: ms, loop: true, ease: 'inOutSine' })
    return () => { pulse.revert(); change.cancel() }
  }, [state, reduced])

  return (
    <div ref={root} className={`eye ${state}`} style={{ width: size, height: size }} aria-hidden="true">
      <div className="g-caustic" />
      <div className="g-halo h1"><div className="g-spin" /></div>
      <div className="g-sphere">
        <div className="g-inner">
          <div className="g-light a" />
          <div className="g-light b" />
          <div className="g-light c" />
          <div className="g-core" />
        </div>
        <div className="g-fresnel" />
        <div className="g-spec" />
        <div className="g-spec small" />
      </div>
      <div className="g-halo h2"><div className="g-spin" /></div>
    </div>
  )
}
