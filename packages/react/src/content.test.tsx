import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useEffect } from 'react'
import { Content } from './content.tsx'
import { shells } from './shell.ts'
import { createDesktopStore, DesktopContext, keyAt } from './store.ts'

test("an entry's own renderer draws its items; the scheme's draws the rest", () => {
  const store = createDesktopStore()
  const listed = [{ id: 'notes', name: 'Notes', address: 'https://host.test/notes/', renderer: () => <p>its own</p> }]
  store.getState().setListed(listed)
  const at = (address: string) => (
    <DesktopContext value={{ store, renderers: { 'https:': () => <p>by scheme</p> }, shells, wallpapers: [] }}>
      <Content open={{ id: 'window:1', item: { address }, minimised: false }} front dispatch={() => {}} />
    </DesktopContext>
  )
  const { rerender } = render(at('https://host.test/notes/1'))
  expect(screen.getByText('its own')).toBeTruthy()
  rerender(at('https://elsewhere.test/'))
  expect(screen.getByText('by scheme')).toBeTruthy()
})

test("a window opened from a window is its entry's, and so are the phone's full-screen view and the window menu", async () => {
  const { fireEvent } = await import('@testing-library/react')
  const { DropdownMenu, DropdownMenuContent } = await import('./ui/dropdown-menu.tsx')
  const { WindowCommands } = await import('./windows.tsx')
  let ask: ((item?: { address: string }) => void) | undefined
  const notes = {
    id: 'notes',
    name: 'Notes',
    address: 'desktop:notes',
    multiple: true,
    renderer: (p: { onNewWindow?(item?: { address: string }): void }) => ((ask = p.onNewWindow), (<p>notes</p>)),
  }
  const store = createDesktopStore()
  store.getState().setListed([notes])
  const dispatch = (a: Parameters<ReturnType<typeof store.getState>['dispatch']>[1]) => store.getState().dispatch(keyAt(store.getState(), 0), a)
  dispatch({ type: 'open', item: { address: notes.address }, viewport: { w: 800, h: 600 } })
  const first = store.getState().doc.workspaces[0].windows[0]
  const context = { store, renderers: {}, shells, wallpapers: [] }
  const { unmount } = render(
    <DesktopContext value={context}>
      <Content open={first} front dispatch={dispatch} />
    </DesktopContext>,
  )
  // An address no entry owns, opened from the Notes window, is a Notes window.
  ask!({ address: 'desktop:notes?doc=2' })
  expect(store.getState().doc.workspaces[0].windows.map((o) => o.entry)).toEqual(['notes', 'notes'])
  unmount()

  // The first window goes elsewhere; it is still shown full screen by its id, and its menu still closes Notes' windows.
  dispatch({ type: 'navigated', id: first.id, address: 'https://elsewhere.test/page' })
  const moved = store.getState().doc.workspaces[0].windows.find((o) => o.id === first.id)!
  store.getState().setFull({ windowId: moved.id, workspace: store.getState().doc.workspaces[0].id })
  expect(store.getState().full?.windowId).toBe(first.id)
  render(
    <DesktopContext value={context}>
      <DropdownMenu open>
        <DropdownMenuContent>
          <WindowCommands of={moved} workspace={store.getState().doc.workspaces[0].id} finish={() => {}} />
        </DropdownMenuContent>
      </DropdownMenu>
    </DesktopContext>,
  )
  fireEvent.click(screen.getByText(/Close all .* windows here/))
  expect(store.getState().doc.workspaces[0].windows).toEqual([])
})

test('an app that throws is stopped in its own place, with its name and a way to reload it; the others are drawn', async () => {
  const { fireEvent } = await import('@testing-library/react')
  const { useEffect } = await import('react')
  let fail = true
  // It throws in an effect, as a chat that claims a handler twice does.
  const Breaks = () => {
    useEffect(() => {
      if (fail) throw new Error('already registered')
    })
    return <p>chat</p>
  }
  const store = createDesktopStore()
  const listed = [
    { id: 'chat', name: 'Assistant', address: 'desktop:chat', renderer: Breaks },
    { id: 'notes', name: 'Notes', address: 'desktop:notes', renderer: () => <p>notes</p> },
  ]
  store.getState().setListed(listed)
  // Each the window of its entry, as one opened keeps it.
  const open = (address: string) => ({
    id: address,
    item: { address },
    entry: listed.find((l) => l.address === address)?.id,
    minimised: false,
  })
  const quiet = console.error
  console.error = () => {}
  const at = (first: string) => (
    <DesktopContext value={{ store, renderers: {}, shells, wallpapers: [] }}>
      <Content open={open(first)} front dispatch={() => {}} />
      <Content open={open('desktop:notes')} front dispatch={() => {}} />
    </DesktopContext>
  )
  let rerender
  try {
    ;({ rerender } = render(at('desktop:chat')))
  } finally {
    console.error = quiet
  }
  expect(screen.getByText('Assistant stopped working.')).toBeTruthy()
  expect(screen.getByText('notes')).toBeTruthy()
  // Another app in its place, as a host may give a sidebar, is drawn: the stop was the other app's.
  rerender!(at('desktop:notes'))
  expect(screen.queryByText('Assistant stopped working.')).toBeNull()
  expect(screen.queryByText(/stopped working/)).toBeNull()
  rerender!(at('desktop:chat'))
  fail = false
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
  expect(screen.getByText('chat')).toBeTruthy()
})

test('a link keeps what it draws when an entry owning its address is listed: it is not mounted again', async () => {
  const { act } = await import('@testing-library/react')
  let mounts = 0
  const Counted = () => {
    useEffect(() => void mounts++, [])
    return <p>link</p>
  }
  const store = createDesktopStore()
  render(
    <DesktopContext value={{ store, renderers: { 'https:': Counted }, shells, wallpapers: [] }}>
      <Content open={{ id: 'window:1', item: { address: 'https://link.example/a' }, minimised: false }} front dispatch={() => {}} />
    </DesktopContext>,
  )
  act(() => store.getState().setListed([{ id: 'site', name: 'Site', address: 'https://link.example/' }]))
  expect(mounts).toBe(1)
})

test("a card's renderer keeps its state and its page's address on Home, and closing it takes it off; it is not zoomed", async () => {
  const { cardDispatch } = await import('./content.tsx')
  const card = { kind: 'card' as const, id: 'c', item: { address: 'desktop:notes' } }
  const store = createDesktopStore({ fallback: { skin: {}, workspaces: [{ id: 'w', windows: [], home: [card] }] } })
  const say = (a: Parameters<typeof cardDispatch>[2]) => cardDispatch(store, 'w', a),
    home = () => store.getState().doc.workspaces[0].home
  say({ type: 'state', id: 'c', state: { n: 1 }, title: 'One' })
  expect(home()).toEqual([{ ...card, state: { n: 1 }, title: 'One' }])
  say({ type: 'navigated', id: 'c', address: 'desktop:notes?doc=2' })
  say({ type: 'zoom', id: 'c', zoomed: true })
  expect(home()).toEqual([{ ...card, item: { address: 'desktop:notes?doc=2' }, state: { n: 1 }, title: 'One' }])
  say({ type: 'close', id: 'c' })
  expect(home()).toEqual([])
})
