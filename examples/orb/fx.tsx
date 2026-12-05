// HALCYON's atmosphere: the environment behind the desktop (a lake under mountains at the hour's light, softly out of
// focus, with drifting bokeh), the opening, and the ornaments: small panes of glass floating at the edges, as visionOS hangs
// controls off a window. The status ornament and the activity ornament read the real thread; the others are mock.
import { useEffect, useRef, useState } from 'react'
import { animate, createTimeline, createTimer, stagger, utils } from 'animejs'
import { useAuiState } from '@assistant-ui/react'
import { useEvents } from './apps.tsx'
import type { EyeState } from './eye.tsx'
import { useReducedMotion } from './motion.tsx'

/** Text that fades and rises in, a word at a time, once shown and each time it changes. */
export function Reveal({ text, ms = 60 }: { text: string; ms?: number }) {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (reduced) return
    const words = animate(ref.current!.children, { opacity: [0, 1], y: ['0.35em', 0], filter: ['blur(6px)', 'blur(0px)'], delay: stagger(ms), duration: 700, ease: 'outQuart' })
    return () => { words.revert() }
  }, [text, ms, reduced])
  return <span ref={ref} key={text}>{text.match(/\S+\s*|\s+/g)?.map((w, i) => <span key={i} className="g-word">{w}</span>)}</span>
}

/* ---------- the environment ---------- */
// The room follows the clock: day, dusk or night (?time= picks one). Each is a sky, a sun or moon, three ridges and a lake.
type Palette = { sky: string[]; glow: string; glowAt: number; ridges: string[]; lake: string[]; ripple: string; stars: number; moon: boolean; bokeh: number[] }
const PALETTES: Record<'day' | 'dusk' | 'night', Palette> = {
  day: { sky: ['#5f9ee8', '#8fbff0', '#c9e2f6', '#eef3f2'], glow: '255,250,235', glowAt: 0.18, ridges: ['rgba(120,150,190,.8)', 'rgba(80,110,150,.9)', '#3c5a7a'], lake: ['#d9e8f0', '#8fb3cf', '#4d7598', '#26425e'], ripple: '255,255,255', stars: 0, moon: false, bokeh: [200, 190, 45, 160] },
  dusk: { sky: ['#1d2a52', '#5b5a8f', '#c48a9a', '#f2b58c'], glow: '255,210,170', glowAt: 0.62, ridges: ['rgba(110,100,150,.85)', 'rgba(72,64,110,.95)', '#2c2848'], lake: ['#d79a8c', '#6c5f8c', '#28284a', '#121628'], ripple: '255,215,180', stars: 0.15, moon: false, bokeh: [32, 280, 200, 340] },
  night: { sky: ['#03050f', '#0b1230', '#1b2350', '#2c3466'], glow: '200,215,255', glowAt: 0.3, ridges: ['rgba(40,48,90,.9)', 'rgba(24,30,64,.95)', '#0e1230'], lake: ['#3a4580', '#1c2350', '#0c1030', '#05070f'], ripple: '210,225,255', stars: 1, moon: true, bokeh: [220, 250, 200, 280] },
}
const timeOfDay = (): keyof typeof PALETTES => {
  const asked = new URLSearchParams(location.search).get('time')
  if (asked === 'day' || asked === 'dusk' || asked === 'night') return asked
  const h = new Date().getHours()
  return h >= 7 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night'
}
export const palette = timeOfDay()
export function Backdrop() {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current!, ctx = cv.getContext('2d')!
    let w = 0, h = 0
    const P = PALETTES[palette]
    const bokeh = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random() * 0.9, r: utils.random(20, 90), a: Math.random() * 0.16 + 0.04, vx: (Math.random() - 0.5) * 0.00006, hue: P.bokeh[utils.random(0, 3)] }))
    const stars = Array.from({ length: 220 }, () => ({ x: Math.random(), y: Math.random() * 0.55, r: Math.random() * 1.2 + 0.3, t: Math.random() * 6 }))
    const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 }
    const move = (e: PointerEvent) => { pointer.tx = e.clientX / w; pointer.ty = e.clientY / h }
    if (!reduced) addEventListener('pointermove', move)
    const ridge = (base: number, amp: number, seed: number, t: number) => (x: number) =>
      base + Math.sin(x * 0.004 + seed) * amp + Math.sin(x * 0.011 + seed * 2.3) * amp * 0.45 + Math.sin(x * 0.027 + seed * 5.1 + t * 0.02) * amp * 0.12
    const draw = (t: number) => {
      pointer.x += (pointer.tx - pointer.x) * 0.03; pointer.y += (pointer.ty - pointer.y) * 0.03
      const px = (pointer.x - 0.5) * 24, py = (pointer.y - 0.5) * 12
      const hz = h * 0.6
      // dusk sky: deep blue above, lavender, then peach at the horizon
      const sky = ctx.createLinearGradient(0, 0, 0, hz)
      P.sky.forEach((c, i) => sky.addColorStop([0, 0.45, 0.78, 1][i], c))
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, hz + 2)
      if (P.stars) for (const st of stars) { ctx.globalAlpha = P.stars * (0.4 + 0.4 * Math.sin(t * 1.1 + st.t)); ctx.fillStyle = '#e8eeff'; ctx.beginPath(); ctx.arc(st.x * w + px * 0.3, st.y * h + py * 0.3, st.r, 0, 7); ctx.fill() }
      ctx.globalAlpha = 1
      // the sun or the moon, and its glow
      const sx = w * P.glowAt + px, sy = P.moon ? h * 0.18 : P.glowAt < 0.5 ? h * 0.12 : hz - 10
      const sun = ctx.createRadialGradient(sx, sy, 0, sx, sy, w * 0.45)
      sun.addColorStop(0, `rgba(${P.glow},.85)`); sun.addColorStop(0.12, `rgba(${P.glow},.4)`); sun.addColorStop(1, `rgba(${P.glow},0)`)
      ctx.fillStyle = sun; ctx.fillRect(0, 0, w, hz)
      if (P.moon) { const m = ctx.createRadialGradient(sx - 8, sy - 8, 4, sx, sy, 30); m.addColorStop(0, '#fffdf4'); m.addColorStop(1, '#cfd3e6'); ctx.fillStyle = m; ctx.beginPath(); ctx.arc(sx, sy, 28, 0, 7); ctx.fill() }
      // mountains, far to near, each with more parallax
      const layers: [number, number, number, string, number][] = [[hz - 120, 50, 1.3, P.ridges[0], 0.3], [hz - 70, 60, 4.1, P.ridges[1], 0.6], [hz - 20, 44, 7.7, P.ridges[2], 1]]
      for (const [base, amp, seed, color, k] of layers) {
        const f = ridge(base + py * k, amp, seed, t)
        ctx.beginPath(); ctx.moveTo(0, hz + 2)
        for (let x = 0; x <= w; x += 8) ctx.lineTo(x, f(x - px * k * 2))
        ctx.lineTo(w, hz + 2); ctx.closePath(); ctx.fillStyle = color; ctx.fill()
      }
      // the lake: the sky mirrored, darker, with slow ripples of light
      const lake = ctx.createLinearGradient(0, hz, 0, h)
      P.lake.forEach((c, i) => lake.addColorStop([0, 0.08, 0.5, 1][i], c))
      ctx.fillStyle = lake; ctx.fillRect(0, hz, w, h - hz)
      ctx.fillStyle = `rgba(${P.ripple},.16)`
      for (let i = 0; i < 26; i++) {
        const y = hz + 6 + i * i * 0.9, len = 40 + (26 - i) * 9
        const x = sx + Math.sin(t * 0.8 + i * 1.7) * (10 + i * 2) - len / 2
        ctx.globalAlpha = 0.9 - i / 30; ctx.fillRect(x, y, len, 1.4 + i * 0.08)
      }
      ctx.globalAlpha = 1
      // bokeh: soft discs of light drifting in front, out of focus
      for (const b of bokeh) {
        b.x += b.vx * 16; if (b.x < -0.1) b.x = 1.1; if (b.x > 1.1) b.x = -0.1
        const x = b.x * w + px * 1.6, y = b.y * h + py * 1.6 + Math.sin(t * 0.3 + b.r) * 6
        const g = ctx.createRadialGradient(x, y, 0, x, y, b.r)
        g.addColorStop(0, `hsla(${b.hue},80%,85%,${b.a})`); g.addColorStop(0.7, `hsla(${b.hue},80%,80%,${b.a * 0.6})`); g.addColorStop(1, `hsla(${b.hue},80%,80%,0)`)
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, b.r, 0, 7); ctx.fill()
      }
    }
    const size = () => { w = cv.clientWidth; h = cv.clientHeight; cv.width = w; cv.height = h; draw(0) }
    size(); addEventListener('resize', size)
    const timer = reduced ? undefined : createTimer({ loop: true, duration: 1e9, onUpdate: (tm) => draw(tm.currentTime / 1000) })
    return () => { timer?.revert(); removeEventListener('resize', size); removeEventListener('pointermove', move) }
  }, [reduced])
  return <canvas ref={ref} className="hx-backdrop" data-time={palette} aria-hidden="true" />
}

/* ---------- the opening: a bloom of light, the name, then the room ---------- */
export function Boot({ onDone }: { onDone: () => void }) {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reduced) { onDone(); return }
    const el = ref.current!
    const tl = createTimeline({ onComplete: onDone })
    tl.add(el.querySelector('.b-bloom')!, { scale: [0.2, 1], opacity: [0, 1], duration: 900, ease: 'outQuart' })
      .add(el.querySelectorAll('.b-name span'), { opacity: [0, 1], y: [12, 0], filter: ['blur(8px)', 'blur(0px)'], delay: stagger(55), duration: 600, ease: 'outQuart' }, '-=500')
      .add(el, { opacity: [1, 0], duration: 700, ease: 'inOutQuad' }, '+=350')
    const skip = () => tl.seek(tl.duration)
    addEventListener('keydown', skip); el.addEventListener('pointerdown', skip)
    return () => { removeEventListener('keydown', skip); el.removeEventListener('pointerdown', skip); tl.revert() }
  }, [onDone, reduced])
  return (
    <div ref={ref} className="hx-boot" aria-hidden="true">
      <div className="b-bloom" />
      <div className="b-name">{'HALCYON'.split('').map((c, i) => <span key={i}>{c}</span>)}</div>
    </div>
  )
}

/* ---------- the ornaments ---------- */
const WEATHER = { day: 'Sunny · H 21° L 12°', dusk: 'Clear at dusk · H 21° L 12°', night: 'Clear night · H 21° L 12°' }
function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = createTimer({ duration: 1000, loop: true, onLoop: () => setNow(new Date()) }); return () => { t.revert() } }, [])
  return now
}
export function Hud({ state }: { state: EyeState }) {
  const reduced = useReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const events = useEvents()
  const tools = events.filter((e) => e.kind === 'tool').length
  const messages = useAuiState((s) => s.thread.messages.length)
  const now = useClock()
  useEffect(() => {
    if (reduced) return
    const enter = animate(root.current!.querySelectorAll('.orn'), { opacity: [0, 1], y: [16, 0], scale: [0.96, 1], delay: stagger(110), duration: 900, ease: 'outQuart' })
    return () => { enter.revert() }
  }, [reduced])
  const label = state === 'busy' ? 'Working' : state === 'attention' ? 'Needs you' : state === 'listening' ? 'Listening' : 'Ready'
  return (
    <div ref={root} className={`hx-hud ${state}`} data-harness-ui-private aria-hidden="true">
      <div className="orn orn-status">
        <span className={`dot ${state}`} />
        <b>{label}</b>
        <span className="sep" />
        <span>{messages} messages · {tools} tools</span>
      </div>
      <div className="orn-almanac">
        <div className="orn orn-weather">
          <div className="big">{palette === 'day' ? '21°' : palette === 'dusk' ? '18°' : '12°'}</div>
          <div><b>Lake Halcyon</b><span>{WEATHER[palette]}</span></div>
        </div>
        <div className="orn orn-time">
          <div className="big">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
          <span>{now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</span>
        </div>
      </div>
      <div className="orn orn-activity">
        <h4>Activity</h4>
        <ol>
          {events.slice(-4).map((e) => (
            <li key={e.id} className={e.kind}><i /><span>{e.kind === 'tool' ? `${e.text} · ${e.status}` : e.text}</span></li>
          ))}
          {events.length === 0 ? <li className="idle"><i /><span>Nothing yet. Ask HALCYON anything.</span></li> : null}
        </ol>
      </div>
    </div>
  )
}
