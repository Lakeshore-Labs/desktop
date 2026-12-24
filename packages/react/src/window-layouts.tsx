// The optional arrangement menu on a window's maximise control: a preset, the window in the place picked, outlined first
// where the store's preview of it puts the window.
import {
  cloneElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react'
import { useStore } from 'zustand'
import { Popover, PopoverAnchor, PopoverContent } from './ui/popover.tsx'
import { createPortal } from 'react-dom'
import { presets, windowBox, type Box, type Geometry, type SnapLayout } from './core/index.ts'
import { enter, jumpTo, springTo } from './animate.ts'
import { useDesktop, useWorkspace } from './store.ts'

/** Where a window will land, with its name: it comes in at its first place and springs from place to place. */
export function Outline({ box, name }: { box: Box; name: string }) {
  const el = useRef<HTMLDivElement>(null),
    shown = useRef(false)
  useLayoutEffect(() => {
    if (shown.current) springTo(el.current!, box)
    else {
      jumpTo(el.current!, box)
      enter(el.current!, box)
    }
    shown.current = true
  }, [box.x, box.y, box.w, box.h]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={el} data-outline aria-hidden>
      <span>{name}</span>
    </div>
  )
}

const layouts: [SnapLayout, string][] = [
  ['halves', 'Two columns'],
  ['thirds', 'Three columns'],
  ['main', 'One beside two'],
  ['quarters', 'Four quarters'],
]

export function WindowLayouts({ id, name, geometry, zoom }: { id: string; name: string; geometry: Geometry; zoom: ReactNode }) {
  const { store } = useDesktop(),
    { n, key, ws, dispatch } = useWorkspace()
  const { area, gap } = geometry
  const active =
    useStore(store, (s) => s.shown === n && !s.editing && !s.overview) && !ws.windows.find((o) => o.id === id)?.minimised
  const [open, setOpen] = useState(false),
    anchor = useRef<HTMLSpanElement>(null)
  const keyboard = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined),
    [mark, setMark] = useState<{ box: Box; page: HTMLElement }>()
  const stop = () => clearTimeout(timer.current)
  const hide = () => {
    outlined.current = undefined
    setMark(undefined)
  }
  useEffect(() => stop, [])
  useEffect(() => {
    if (!open) hide()
  }, [open])
  useEffect(() => {
    if (outlined.current) preview(...outlined.current)
  }, [area.left, area.top, area.width, area.height, gap, geometry.automatic]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!active) {
      keyboard.current = false
      stop()
      setOpen(false)
    }
  }, [active])
  const choose = (layout: SnapLayout, col: number, row: number) => {
    dispatch({ type: 'preset', layout, id, col, row, geometry })
    setOpen(false)
  }
  // Where the preset would put this window, as the store works it out; outlined again when the screen changes under it.
  const outlined = useRef<[SnapLayout, number, number]>(undefined)
  const preview = (layout: SnapLayout, col: number, row: number) => {
    outlined.current = [layout, col, row]
    const page = anchor.current?.closest('[data-window]')?.parentElement,
      next = store.getState().preview(key, { type: 'preset', layout, id, col, row, geometry }),
      self = next?.windows.find((o) => o.id === id)
    if (!page || !next || !self) return hide()
    setMark({ box: windowBox(next, self, area, gap, geometry.automatic), page })
  }
  return (
    <>
    {mark && createPortal(<Outline box={mark.box} name={name} />, mark.page)}
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span
          ref={anchor}
          className="inline-flex"
          onPointerEnter={(e) => {
            if (!e.buttons && e.pointerType === 'mouse')
              timer.current = setTimeout(() => {
                keyboard.current = false
                setOpen(true)
              }, 500)
          }}
          onPointerLeave={stop}
          onPointerDown={stop}
          onClick={() => setOpen(false)}
          onContextMenu={(e) => {
            e.preventDefault()
            stop()
            keyboard.current = true
            setOpen(true)
          }}
          onKeyDown={(e) => {
            if (
              (e.key === 'ArrowDown' && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) ||
              e.key === 'ContextMenu' ||
              (e.key === 'F10' && e.shiftKey)
            ) {
              e.preventDefault()
              stop()
              keyboard.current = true
              setOpen(true)
            }
          }}
        >
          {cloneElement(zoom as ReactElement<HTMLAttributes<HTMLElement>>, {
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            title: 'Maximise. Hover or press ↓ for window arrangements.',
          })}
        </span>
      </PopoverAnchor>
      <PopoverContent
        aria-label={`Arrange ${name}`}
        side="bottom"
        // Under the button, at whichever end of the title bar the shell has it.
        align="center"
        collisionPadding={8}
        className="w-72 p-3"
        onOpenAutoFocus={(e) => {
          if (!keyboard.current) e.preventDefault()
        }}
        onPointerDownOutside={() => {
          keyboard.current = false
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (keyboard.current) anchor.current?.querySelector('button')?.focus({ preventScroll: true })
        }}
      >
        <p className="mb-3 text-[13px] font-medium">Arrange windows</p>
        <div className="grid grid-cols-2 gap-3" onPointerLeave={hide}>
          {layouts.map(([layout, label]) => {
            let at = 0
            return (
              <div key={layout}>
                <div className="flex h-16 gap-1 rounded-lg bg-foreground/[.05] p-1" role="group" aria-label={label}>
                  {presets[layout].map((rows, col) => (
                    <div key={col} className="flex min-w-0 flex-1 flex-col gap-1">
                      {Array.from({ length: rows }, (_, row) => {
                        const index = at++
                        return (
                          <button
                            key={row}
                            type="button"
                            aria-label={`${label}, position ${index + 1}`}
                            className="min-h-0 flex-1 rounded-[5px] bg-foreground/15 transition-colors hover:bg-primary focus-visible:outline-2 focus-visible:outline-primary"
                            onPointerEnter={() => preview(layout, col, row)}
                            onFocus={() => preview(layout, col, row)}
                            onBlur={hide}
                            onClick={() => choose(layout, col, row)}
                          />
                        )
                      })}
                    </div>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">{label}</p>
              </div>
            )
          })}
        </div>
        {ws.arrangement && (
          <button
            type="button"
            className="mt-3 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              dispatch({ type: 'release' })
              setOpen(false)
            }}
          >
            Release arrangement
          </button>
        )}
      </PopoverContent>
    </Popover>
    </>
  )
}
