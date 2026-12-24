import { view } from './view.ts'
import { Component, useCallback, useState, type ReactNode } from 'react'
import { entryOf, nameOf } from './listed.ts'
import type { Action } from './core/index.ts'
import { useDesktop, type DesktopStore } from './store.ts'
import type { RendererProps } from './desktop.tsx'
import { Button } from './ui/button.tsx'

// What an app's renderer throws, while drawing or in an effect, stops that app alone, in its own window, card or
// sidebar: the rest of the desktop is drawn on. Reload draws the app again from the start.
class Contained extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render() {
    return this.state.failed ? (
      <div role="alert" className="flex size-full flex-col items-center justify-center gap-2 p-4 text-center text-sm">
        <p>{this.props.name} stopped working.</p>
        <Button variant="outline" size="sm" onClick={() => this.setState({ failed: false })}>
          Reload
        </Button>
      </div>
    ) : (
      this.props.children
    )
  }
}

/** What a card's renderer asks, as Home's own action: its state, its page's address and its end. What is a window's alone
 * (zoomed, minimised, in front) a card does not do; a new window of its app opens as any does. */
export function cardDispatch(store: DesktopStore, key: string, a: Action): void {
  const s = store.getState()
  if (a.type === 'state') s.home({ type: 'card', id: a.id, state: a.state, title: a.title, detail: a.detail })
  else if (a.type === 'navigated') s.home({ type: 'card', id: a.id, address: a.address })
  else if (a.type === 'close') s.home({ type: 'remove', id: a.id })
  else if (a.type === 'open') s.dispatch(key, a)
}

/** One content lifecycle for every renderer, in a desktop window or on a phone. */
export function Content({ open, dispatch: given, ...rest }: Omit<RendererProps, 'onNewWindow' | 'onCloseWindow'>) {
  const { listed, renderers } = useDesktop()
  // A renderer's dispatch returns nothing, as its type says: what the store's answers is the desktop's, and an effect
  // written `useEffect(() => dispatch(...))` would hand React that answer as its cleanup.
  const dispatch = useCallback((a: Parameters<typeof given>[0]) => void given(a), [given])
  // Loaded once it is first shown, and kept loaded while minimised, as a window's page is.
  const minimised = 'minimised' in open && open.minimised
  const [loaded, setLoaded] = useState(!minimised)
  if (!loaded && !minimised) setLoaded(true)
  const entry = entryOf(listed, open)
  // The entry's own renderer; else the address's scheme chooses one, as a browser chooses a protocol's handler.
  const scheme = URL.parse(open.item.address)?.protocol ?? ''
  const Renderer = entry?.renderer ?? renderers[scheme]
  return (
    <div className="size-full">
      {loaded &&
        (Renderer ? (
          // Keyed by the entry the window keeps, not its address, which a frame changes on every page, nor the entry its
          // address now falls in: another app in this place starts afresh, a link stays as it is.
          <Contained key={open.entry ?? scheme} name={nameOf(listed, open)}>
          <Renderer
            {...rest}
            open={open} dispatch={dispatch}
            onNewWindow={
              entry?.multiple
                ? (item) =>
                    dispatch({
                      type: 'open',
                      item: item ?? { address: entry.address },
                      // The new window is this window's entry's, whatever its address.
                      entry: entry.id,
                      newWindow: true,
                      viewport: { w: view.w, h: view.h },
                    })
                : undefined
            }
            onCloseWindow={() => dispatch({ type: 'close', id: open.id })}
          />
          </Contained>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">Nothing here draws {scheme || open.item.address}.</p>
        ))}
    </div>
  )
}
