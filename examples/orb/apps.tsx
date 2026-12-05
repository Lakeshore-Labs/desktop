// HALCYON's own apps: the host's React components, each the renderer of a listed entry (the desktop draws the window,
// the component its contents). Agent Log is the real thread, read from harness-ui's runtime; the rest are mock
// instruments for the demo, animated with anime.js.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { animate, createTimer, stagger, utils } from 'animejs'
import { useAuiState } from '@assistant-ui/react'
import { acpStatus, toolFailed } from '@harness-ui/ui/lib/tool-failed'
import { useReducedMotion } from './motion.tsx'

const Panel = ({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) => (
  <section className={`hx-panel ${className}`}><h3>{title}</h3>{children}</section>
)

/* ---------- Telemetry: live charts and gauges ---------- */
const N = 40
function useSeries(base: number, spread: number, every = 500) {
  const reduced = useReducedMotion()
  const [s, setS] = useState(() => Array.from({ length: N }, () => base + utils.random(-spread, spread)))
  useEffect(() => {
    if (reduced) return
    const t = createTimer({ duration: every, loop: true, onLoop: () => setS((p) => [...p.slice(1), Math.max(0, Math.min(100, p[p.length - 1] + utils.random(-spread, spread)))]) })
    return () => { t.revert() }
  }, [spread, every, reduced])
  return s
}
function Spark({ data, color }: { data: number[]; color: string }) {
  const d = data.map((v, i) => `${i === 0 ? 'M' : 'L'} ${(i / (N - 1)) * 200} ${60 - (v / 100) * 56}`).join(' ')
  return (
    <svg viewBox="0 0 200 62" className="hx-spark" preserveAspectRatio="none">
      <path d={`${d} L 200 62 L 0 62 Z`} fill={color} opacity=".12" />
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" style={{ filter: `drop-shadow(0 0 4px ${color})` }} />
    </svg>
  )
}
function Gauge({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="hx-gauge">
      <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" pathLength={100} className="track" /><circle cx="20" cy="20" r="16" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - value} style={{ stroke: color }} /></svg>
      <b>{Math.round(value)}%</b><span>{label}</span>
    </div>
  )
}
export function Telemetry() {
  const cpu = useSeries(46, 9), net = useSeries(30, 14, 350), mem = useSeries(62, 3, 900), tok = useSeries(55, 18, 300)
  return (
    <div className="hx-app hx-telemetry">
      <div className="hx-gauges">
        <Gauge label="CORE" value={cpu[N - 1]} color="var(--g-sky)" />
        <Gauge label="MEMORY" value={mem[N - 1]} color="var(--g-violet)" />
        <Gauge label="UPLINK" value={net[N - 1]} color="var(--g-mint)" />
        <Gauge label="TOKENS" value={tok[N - 1]} color="var(--g-amber)" />
      </div>
      <div className="hx-grid2">
        <Panel title="NEURAL CORE LOAD"><Spark data={cpu} color="var(--g-sky)" /></Panel>
        <Panel title="MEMORY LATTICE"><Spark data={mem} color="var(--g-violet)" /></Panel>
        <Panel title="UPLINK // ACP"><Spark data={net} color="var(--g-mint)" /></Panel>
        <Panel title="TOKEN FLUX"><Spark data={tok} color="var(--g-amber)" /></Panel>
      </div>
    </div>
  )
}

/* ---------- Agent Log: the thread's real events ---------- */
type Ev = { id: string; kind: 'you' | 'tool' | 'agent'; text: string; status?: string }
export function useEvents(): Ev[] {
  const messages = useAuiState((s) => s.thread.messages)
  const out: Ev[] = []
  let pending: Ev[] = []
  for (const m of messages) {
    if (m.role === 'user') pending = []
    for (const [i, p] of m.content.entries()) {
      const id = `${m.id}:${i}`
      if (p.type === 'text' && p.text.trim()) out.push({ id, kind: m.role === 'user' ? 'you' : 'agent', text: p.text.trim().replace(/\s+/g, ' ') })
      else if (p.type === 'tool-call') {
        const acp = acpStatus(p)
        let status = 'running'
        if (p.result !== undefined) status = toolFailed(p) ? 'failed' : 'done'
        else if (p.isError || acp === 'failed') status = 'failed'
        else if (acp === 'completed') status = 'done'
        else if (p.approval?.approved === false) status = 'denied'
        const event: Ev = { id, kind: 'tool', text: p.toolName, status }
        out.push(event)
        if (status === 'running') pending.push(event)
      }
    }
    // A resumed turn can end in a later message than the call it interrupted.
    if (m.status?.type === 'incomplete')
      for (const event of pending) event.status = m.status.reason === 'cancelled' ? 'stopped' : 'incomplete'
  }
  return out
}
export function AgentLog() {
  const reduced = useReducedMotion()
  const events = useEvents()
  const list = useRef<HTMLOListElement>(null)
  const seen = useRef(0)
  useEffect(() => {
    const items = Array.from(list.current?.children ?? []).slice(seen.current)
    const enter = !reduced && items.length ? animate(items, { opacity: [0, 1], x: [-14, 0], delay: stagger(50), duration: 400, ease: 'outQuad' }) : undefined
    seen.current = events.length
    // only the log scrolls: scrollIntoView would scroll the page too
    const box = list.current?.parentElement
    if (box) box.scrollTop = box.scrollHeight
    return () => { enter?.revert() }
  }, [events.length, reduced])
  return (
    <div className="hx-app hx-log">
      {events.length === 0 ? <p className="hx-muted">No events yet. Ask HALCYON something.</p> : null}
      <ol ref={list}>
        {events.map((e) => (
          <li key={e.id} className={e.kind}>
            <span className="tag">{e.kind === 'you' ? 'USER' : e.kind === 'tool' ? 'TOOL' : 'HALCYON'}</span>
            <span className="txt">{e.text}</span>
            {e.status ? <span className={`st ${e.status}`}>{e.status}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

/* ---------- Notes ---------- */
const NOTES = 'halcyon.notes'
const NoteContext = createContext<{ text: string; saved: boolean; write(text: string): void } | null>(null)
const readNote = () => {
  try { return { text: localStorage.getItem(NOTES) ?? '', saved: true } }
  catch { return { text: '', saved: false } }
}
export function NotesProvider({ children }: { children: React.ReactNode }) {
  const [note, setNote] = useState(readNote)
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.storageArea !== localStorage || (e.key !== NOTES && e.key !== null)) return
      const latest = readNote()
      setNote((current) => current.saved ? latest : current)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  const write = (text: string) => {
    try { localStorage.setItem(NOTES, text); setNote({ text, saved: true }) }
    catch { setNote({ text, saved: false }) }
  }
  return <NoteContext value={{ ...note, write }}>{children}</NoteContext>
}
export function Notes() {
  const { text, saved, write } = useContext(NoteContext)!
  return (
    <div className="hx-app hx-notes">
      <textarea value={text} onChange={(e) => write(e.target.value)} placeholder="// field notes" spellCheck={false} />
      <footer>{text.length} chars · {saved ? 'saved locally' : 'not saved'}</footer>
    </div>
  )
}

/* ---------- Comms: a mock inbox ---------- */
const MAIL = [
  { from: 'ORBITAL-3', at: '04:12', subject: 'Relay window opens at 0600', body: 'Uplink relay aligned. Window opens 06:00 for 14 minutes. Queue priority transmissions before then.' },
  { from: 'Dr. Ines Varga', at: '03:51', subject: 'Lattice calibration results', body: 'Calibration came back clean across all twelve nodes. Drift is under 0.02%. I think we can move to phase two.' },
  { from: 'MAINTENANCE', at: '02:30', subject: 'Coolant loop B scheduled downtime', body: 'Loop B goes offline tomorrow 09:00–11:00 for seal replacement. Loads will migrate to loop A automatically.' },
  { from: 'K. Osei', at: 'yesterday', subject: 'Re: night shift roster', body: 'Swapped Thursday with Marcus. Updated the roster in the shared drive.' },
  { from: 'SENTINEL', at: 'yesterday', subject: 'Perimeter: no anomalies', body: 'Twenty-four hour sweep complete. No anomalies detected. Next sweep 00:00.' },
]
export function Comms() {
  const [open, setOpen] = useState(0)
  const m = MAIL[open]
  return (
    <div className="hx-app hx-comms">
      <ul>
        {MAIL.map((x, i) => (
          <li key={i}><button type="button" className={i === open ? 'on' : ''} onClick={() => setOpen(i)}><b>{x.from}</b><span>{x.at}</span><em>{x.subject}</em></button></li>
        ))}
      </ul>
      <article><h2>{m.subject}</h2><p className="hx-muted">{m.from} · {m.at}</p><p>{m.body}</p></article>
    </div>
  )
}

/* ---------- Radio: a mock player with a visualizer ---------- */
const TRACKS = ['Neon Rain — VANTA', 'Low Orbit — Kessler', 'Signal Lost — Halflife', 'Chrome Hearts — NOVA//9', 'Night City Drive — Vector']
export function Radio() {
  const reduced = useReducedMotion()
  const [track, setTrack] = useState(0)
  const [playing, setPlaying] = useState(false)
  const bars = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reduced) return
    const els = Array.from(bars.current!.children) as HTMLElement[]
    const levels = animate(els, {
      scaleY: playing ? () => utils.random(10, 100) / 100 : 0.08, duration: playing ? 140 : 500,
      ease: playing ? 'linear' : 'outQuad', loop: playing, onLoop: (a) => { a.refresh() },
    })
    return () => { levels.revert() }
  }, [playing, track, reduced])
  return (
    <div className="hx-app hx-radio">
      <div className="hx-viz" ref={bars}>{Array.from({ length: 32 }, (_, i) => <span key={i} />)}</div>
      <div className="hx-now"><span className="hx-muted">{playing ? 'NOW PLAYING' : 'PAUSED'}</span><b>{TRACKS[track]}</b></div>
      <div className="hx-controls">
        <button type="button" onClick={() => setTrack((track + TRACKS.length - 1) % TRACKS.length)}>⏮</button>
        <button type="button" className="play" onClick={() => setPlaying(!playing)}>{playing ? '❚❚' : '▶'}</button>
        <button type="button" onClick={() => setTrack((track + 1) % TRACKS.length)}>⏭</button>
      </div>
      <ol>{TRACKS.map((t, i) => <li key={t} className={i === track ? 'on' : ''} onClick={() => setTrack(i)}>{String(i + 1).padStart(2, '0')} {t}</li>)}</ol>
    </div>
  )
}
