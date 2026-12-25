// How a drag feels, with its motion on: what is taken up stays under the pointer where it was taken, and what is let go
// settles from there into its place. The other specs run under reduced motion, where none of this shows.
import { expect, test, type Page } from '@playwright/test'

const names = ['Notes', 'Chat', 'Books', 'Goals']
const listed = names.map((name) => ({ id: name.toLowerCase(), name, address: `desktop:${name.toLowerCase()}` }))
const cell = (x: number, y: number, w = 1, h = 1) => ({ desktop: { x, y, w, h }, phone: { x, y, w, h } })
const icon = (entry: string, x: number, y = 1) => ({ kind: 'icon', id: entry, entry, cells: cell(x, y) })

async function desktop(page: Page, home: object[], dock: object[] = []) {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const doc = { skin: {}, dock, workspaces: [{ id: '1', windows: [], home }, { id: '2', windows: [], home: [] }] }
  await page.addInitScript((given) => Object.assign(window, { __desktop: given }), { listed, doc })
  await page.goto('/')
  await page.locator('[data-desktop]').waitFor()
}
type Box = { x: number; y: number; width: number; height: number }
const tileOf = async (page: Page, id: string, source = 'home') =>
  (await page.locator(`[data-icon-id="${id}"][data-app-source=${source}]`).locator('[data-tile], .app-tile').first().boundingBox())!
const held = async (page: Page) => (await page.locator('.app-drag-icon').boundingBox())!
const near = (a: Box, b: Box, by = 2) => {
  expect(Math.abs(a.x - b.x), 'across').toBeLessThanOrEqual(by)
  expect(Math.abs(a.y - b.y), 'down').toBeLessThanOrEqual(by)
}
// Every frame from the release on: where the picture under the pointer is, and where the icon's own tile shows.
const watch = (page: Page, id: string) =>
  page.evaluate((id) => {
    const seen: { copy?: [number, number]; own?: [number, number] }[] = []
    Object.assign(window, { seen })
    const at = (e: Element | null | undefined): [number, number] | undefined => {
      if (!e || getComputedStyle(e).visibility === 'hidden') return
      const r = e.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    }
    const frame = () => {
      seen.push({ copy: at(document.querySelector('.app-drag-icon')), own: at(document.querySelector(`[data-icon-id="${id}"][data-app-source=home] .app-tile`)) })
      requestAnimationFrame(frame)
    }
    document.addEventListener('pointerup', () => requestAnimationFrame(frame), { once: true, capture: true })
  }, id)
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: { copy?: [number, number]; own?: [number, number] }[] }).seen)

test('an icon taken by its corner stays under the pointer there, at its size', async ({ page }) => {
  await desktop(page, [icon('notes', 0)])
  const was = await tileOf(page, 'notes')
  await page.mouse.move(was.x + 6, was.y + 6)
  await page.mouse.down()
  await page.mouse.move(was.x + 36, was.y + 26, { steps: 3 })
  const now = await held(page)
  near(now, { ...was, x: was.x + 30, y: was.y + 20 })
  expect(Math.abs(now.width - was.width)).toBeLessThanOrEqual(1)
  await page.mouse.up()
})

test('an icon let go settles from there into its cell, never back from where it was', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 1)])
  const was = await tileOf(page, 'notes'),
    chat = await tileOf(page, 'chat'),
    step = chat.x - was.x
  await page.mouse.move(was.x + 28, was.y + 28)
  await page.mouse.down()
  await page.mouse.move(was.x + 28 + 4 * step + 20, was.y + 28 + 14, { steps: 8 })
  const from = await held(page)
  await watch(page, 'notes')
  await page.mouse.up()
  await expect(page.locator('.app-drag-icon')).toHaveCount(0)
  const there = await tileOf(page, 'notes')
  near(there, { ...was, x: was.x + 4 * step })
  const frames = await seen(page)
  // On each frame one tile shows, on the way from where it was let go to its cell.
  for (const f of frames) {
    const shown = f.copy ?? f.own
    expect(shown, 'one is drawn').toBeTruthy()
    expect(shown![0]).toBeGreaterThanOrEqual(there.x + there.width / 2 - 2)
    expect(shown![0]).toBeLessThanOrEqual(from.x + from.width / 2 + 2)
    // The two are both there only as the one takes over from the other, in the same place.
    if (f.copy && f.own) expect(Math.hypot(f.copy[0] - f.own[0], f.copy[1] - f.own[1]), 'never two apart').toBeLessThan(2)
  }
  expect(frames.filter((f) => f.copy).length, 'it is seen settling').toBeGreaterThan(1)
})

test('let go where nothing takes it, an icon goes back to its place', async ({ page }) => {
  await desktop(page, [icon('notes', 2)])
  const was = await tileOf(page, 'notes')
  await page.mouse.move(was.x + 28, was.y + 28)
  await page.mouse.down()
  await page.mouse.move(was.x + 200, 6, { steps: 6 }) // over the bar
  await watch(page, 'notes')
  await page.mouse.up()
  await expect(page.locator('.app-drag-icon')).toHaveCount(0)
  near(await tileOf(page, 'notes'), was)
  const copies = (await seen(page)).flatMap((f) => (f.copy ? [f.copy[0]] : []))
  expect(copies.length).toBeGreaterThan(1)
  expect(copies.at(-1)!).toBeLessThan(copies[0] - 100)
})

test('an icon dropped on another goes into the folder they make', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 3)])
  const a = await tileOf(page, 'notes'),
    b = await tileOf(page, 'chat')
  await page.mouse.move(a.x + 28, a.y + 28)
  await page.mouse.down()
  await page.mouse.move(b.x + 36, b.y + 34, { steps: 8 })
  await expect(page.locator('[data-app-drop][data-group]')).toBeVisible()
  await watch(page, 'notes')
  await page.mouse.up()
  await expect(page.locator('[data-folder]')).toBeVisible()
  await expect(page.locator('.app-drag-icon')).toHaveCount(0)
  const copies = (await seen(page)).flatMap((f) => (f.copy ? [f.copy] : []))
  expect(copies.length).toBeGreaterThan(1)
  expect(Math.hypot(copies.at(-1)![0] - b.x - b.width / 2, copies.at(-1)![1] - b.y - b.height / 2)).toBeLessThan(6)
})

test('another icon can be taken up while the last one settles', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 1)])
  const a = await tileOf(page, 'notes'),
    b = await tileOf(page, 'chat'),
    step = b.x - a.x
  await page.mouse.move(a.x + 28, a.y + 28)
  await page.mouse.down()
  await page.mouse.move(a.x + 28 + 4 * step, a.y + 40, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('.app-drag-icon')).toHaveCount(1)
  // Pressed and not yet moved, the press alone ends the settling: nothing is pictured two frames on.
  await page.evaluate(() =>
    document.addEventListener('pointerdown', () => requestAnimationFrame(() => requestAnimationFrame(() => Object.assign(window, { after: document.querySelectorAll('.app-drag-icon').length }))), { once: true, capture: true }),
  )
  await page.mouse.move(b.x + 28, b.y + 28)
  await page.mouse.down()
  await expect.poll(() => page.evaluate(() => (window as unknown as { after?: number }).after)).toBe(0)
  await page.mouse.move(b.x + 28 + 5 * step, b.y + 28, { steps: 4 })
  await expect(page.locator('.app-drag-icon')).toHaveCount(1)
  await page.waitForTimeout(400) // past the first one's settling, which must not end this drag
  await expect(page.locator('.app-drag-icon')).toHaveCount(1)
  await page.mouse.up()
  await expect(page.locator('.app-drag-icon')).toHaveCount(0)
  near(await tileOf(page, 'notes'), { ...a, x: a.x + 4 * step })
  near(await tileOf(page, 'chat'), { ...b, x: b.x + 5 * step })
  await expect(page.locator('[data-landing]')).toHaveCount(0)
})

test('a card let go settles where it lands, and an icon dragged to the dock stands in it', async ({ page }) => {
  const card = { kind: 'card', id: 'c', entry: 'books', item: { address: 'desktop:books' }, cells: cell(0, 0, 3, 2) }
  await desktop(page, [card, icon('notes', 6)], [{ kind: 'icon', id: 'd-chat', entry: 'chat' }])
  const n = await tileOf(page, 'notes'),
    d = await tileOf(page, 'd-chat', 'dock')
  await page.mouse.move(n.x + 28, n.y + 28)
  await page.mouse.down()
  await page.mouse.move(d.x + d.width + 6, d.y + d.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('.app-drag-icon')).toHaveCount(0)
  await expect(page.locator('[data-app-source=dock][data-app-icon=notes]')).toBeVisible()
  await expect(page.locator('[data-landing]')).toHaveCount(0)
  near(await tileOf(page, 'notes'), n) // the dock keeps one of its own
  await page.evaluate(() => (window as unknown as { store: { getState(): { setEditing(v: boolean): void } } }).store.getState().setEditing(true))
  const at = page.locator('[data-card-id=c]')
  const b = (await at.boundingBox())!
  await page.mouse.move(b.x + 40, b.y + 60)
  await page.mouse.down()
  await page.mouse.move(b.x + 40 + b.width + 30, b.y + 90, { steps: 8 })
  const outline = (await page.locator('[data-app-drop]').boundingBox())!
  await page.mouse.up()
  await expect(page.locator('.app-drag-card')).toHaveCount(0)
  near((await at.boundingBox())!, outline)
  await expect(page.locator('[data-landing]')).toHaveCount(0)
})

test('an icon goes in the dock where the pointer is on it, though its middle is past the edge', async ({ page }) => {
  await desktop(page, [icon('notes', 3)], [{ kind: 'icon', id: 'd-chat', entry: 'chat' }])
  const n = await tileOf(page, 'notes'),
    dock = (await page.locator('[data-app-dock]').boundingBox())!
  await page.mouse.move(n.x + 28, n.y + 4)
  await page.mouse.down()
  await page.mouse.move(dock.x + dock.width - 8, dock.y + dock.height - 4, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('[data-app-source=dock][data-app-icon=notes]')).toBeVisible()
})

test('at a window’s edge where it would go never jumps back', async ({ page }) => {
  await desktop(page, [icon('notes', 0)])
  await page.evaluate(`window.store.getState().dispatch('1', { type: 'open', item: { address: 'desktop:chat' }, viewport: { w: 1400, h: 860 } })`)
  const win = (await page.locator('[data-window]').boundingBox())!,
    n = await tileOf(page, 'notes')
  await page.mouse.move(n.x + 4, n.y + 20)
  await page.mouse.down()
  let last = 0
  for (let x = win.x - 120; x < win.x + 10; x += 2) {
    await page.mouse.move(x, win.y + 60)
    const drop = page.locator('[data-app-drop]')
    if (!(await drop.count())) continue
    const at = (await drop.boundingBox())!.x
    expect(at).toBeGreaterThanOrEqual(last - 1)
    last = at
  }
  expect(last).toBeGreaterThan(0)
  await page.mouse.up()
})

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  for (const [side, grip] of [['right', 6], ['left', 54]] as const)
    test(`an icon held by its ${side === 'right' ? 'left' : 'right'} edge goes to the page on the ${side}, let go at the screen's side`, async ({ page }) => {
      await desktop(page, [icon('notes', 1)])
      const store = (f: string) => page.evaluate(f)
      if (side === 'left')
        await store(`(() => { const s = window.store.getState(); s.home({ type: 'move', id: 'notes', to: { workspace: '2' } }); s.show(1) })()`)
      await expect.poll(async () => (await tileOf(page, 'notes')).x).toBeGreaterThan(0)
      await expect.poll(async () => (await tileOf(page, 'notes')).x).toBeLessThan(390)
      await page.waitForTimeout(300) // the page is still
      const was = await tileOf(page, 'notes'),
        cdp = await page.context().newCDPSession(page)
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] })
      const x = side === 'right' ? 384 : 6
      await send('touchStart', { x: was.x + grip, y: was.y + 30 })
      await page.waitForTimeout(500)
      await send('touchMove', { x: was.x + grip + 12, y: was.y + 60 })
      await send('touchMove', { x, y: 400 })
      await expect.poll(() => store('window.store.getState().shown')).toBe(side === 'right' ? 1 : 0)
      await send('touchEnd')
      const to = side === 'right' ? '2' : '1'
      await expect.poll(() => store(`window.store.getState().doc.workspaces.find((w) => w.id === '${to}').home.length`)).toBe(1)
    })
})
