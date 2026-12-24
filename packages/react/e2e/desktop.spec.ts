// What only a browser can show: where a sidebar stands, that its edge drags, that what an app opens can be clicked,
// that two apps on one origin have a window each, and that the overview draws every window.
import { expect, test, type Page } from '@playwright/test'
import type { Document, Entry as AppEntry } from '../src/index.ts'
import { shells } from '../src/shell.ts'

type Entry = Omit<AppEntry, 'icon' | 'renderer'> & { appearance?: boolean; glyph?: boolean }
const notes: Entry = { id: 'notes', name: 'Notes', address: 'desktop:notes' }
const chat: Entry = { id: 'chat', name: 'Chat', address: 'desktop:chat' }
const books: Entry = { id: 'books', name: 'Books', address: 'https://one.test/books' }
const [classic] = shells
const goals: Entry = { id: 'goals', name: 'Goals', address: 'https://one.test/goals' }

// The dock's icons of the apps given, and the apps a saved dock holds the icons of.
type Dock = { dock?: { id: string; entry?: string; item?: { address: string } }[] }
const docked = (...ids: string[]) => ids.map((entry) => ({ kind: 'icon', id: `dock-${entry}`, entry }))
const entries = (d: unknown) => (d as Dock).dock?.map((i) => i.entry)
async function desktop(page: Page, asked: { listed: Entry[]; sidebars?: object; shell?: string; skin?: Record<string, string>; icons?: string[]; doc?: Document }) {
  const doc = asked.doc ?? { skin: { ...asked.skin, ...(asked.shell && { shell: asked.shell }) }, dock: asked.listed.map((l) => ({ kind: 'icon', id: `dock-${l.id}`, entry: l.id })), workspaces: [{ id: '1', windows: [], home: (asked.icons ?? []).map((address) => ({ kind: 'icon', id: address, item: { address } })) }] }
  // No animation: what is measured is where things end.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((given) => Object.assign(window, { __desktop: given }), { ...asked, doc })
  await page.goto('/')
  await page.locator('[data-desktop]').waitFor()
}
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!
const state = (page: Page) =>
  page.evaluate(() => (window as unknown as { store: { getState(): { doc: { skin: Record<string, string>; sidebars?: Record<string, { width?: number; closed?: boolean }>; workspaces: { windows: { entry?: string }[] }[] } } } }).store.getState().doc)

test('a sidebar on each side stands beside the workspaces, and no window is under one', async ({ page }) => {
  await desktop(page, { listed: [notes, chat, books], sidebars: { left: { address: notes.address }, right: { address: chat.address } } })
  const left = await box(page, '[data-sidebar=left]'),
    right = await box(page, '[data-sidebar=right]')
  expect(left.x).toBeLessThan(20)
  expect(right.x + right.width).toBeGreaterThan(1380)
  await expect(page.locator('[data-sidebar=left] [data-pane]')).toHaveAttribute('data-pane', notes.address)
  await expect(page.locator('[data-sidebar=right] [data-pane]')).toHaveAttribute('data-pane', chat.address)
  // A window opened and zoomed fills the room between them.
  await page.locator('[data-app-icon="books"][data-app-source="dock"]').click()
  const win = page.locator('[data-window]').first()
  const opened = (await win.boundingBox())!
  await win.locator('header').dblclick()
  await expect.poll(async () => (await win.boundingBox())!.width).toBeGreaterThan(opened.width)
  const zoomed = (await win.boundingBox())!
  // It fills the room between them, to within the gap windows keep, and goes under neither.
  expect(zoomed.x).toBeGreaterThanOrEqual(left.x + left.width)
  expect(zoomed.x - (left.x + left.width)).toBeLessThan(24)
  expect(zoomed.x + zoomed.width).toBeLessThanOrEqual(right.x)
  expect(right.x - (zoomed.x + zoomed.width)).toBeLessThan(24)
})

// Its edge stands half inside the sidebar and half outside, over the workspaces: it is dragged from either half.
for (const side of ['left', 'right'] as const)
  for (const half of ['inner', 'outer'] as const)
    test(`the ${side} sidebar's edge is dragged from its ${half} half to change its width, which the document keeps`, async ({ page }) => {
      await desktop(page, { listed: [notes], sidebars: { [side]: { address: notes.address } } })
      const aside = `[data-sidebar=${side}]`
      const before = await box(page, aside)
      const inward = side === 'left' ? 1 : -1 // toward the workspaces
      const at = (side === 'left' ? before.x + before.width : before.x) + (half === 'outer' ? 3 : -3) * inward
      await page.mouse.move(at, before.y + 200)
      await page.mouse.down()
      await page.mouse.move(at + 90 * inward, before.y + 200, { steps: 5 })
      await page.mouse.up()
      const after = await box(page, aside)
      expect(Math.round(after.width - before.width)).toBe(90)
      expect((await state(page)).sidebars![side].width).toBe(Math.round(after.width))
    })

// A bar along the top spans the desktop over the sidebar, so a sidebar being resized leaves it where it is.
test("the bar stays over the whole desktop while a sidebar's edge is dragged", async ({ page }) => {
  await desktop(page, { listed: [notes], sidebars: { right: { address: notes.address } } })
  const bar = await box(page, '[data-bar=top]'),
    aside = await box(page, '[data-sidebar=right]')
  await page.mouse.move(aside.x - 3, aside.y + 200)
  await page.mouse.down()
  await page.mouse.move(aside.x - 93, aside.y + 200, { steps: 5 })
  expect(Math.round((await box(page, '[data-sidebar=right]')).width - aside.width)).toBe(90)
  expect(await box(page, '[data-bar=top]')).toEqual(bar)
  await page.mouse.up()
  expect(await box(page, '[data-bar=top]')).toEqual(bar)
})

test('a sidebar closed while its edge is held opens again at the width the document keeps', async ({ page }) => {
  await desktop(page, { listed: [notes], sidebars: { right: { address: notes.address } } })
  const aside = await box(page, '[data-sidebar=right]')
  await page.mouse.move(aside.x - 3, aside.y + 200)
  await page.mouse.down()
  await page.mouse.move(aside.x - 93, aside.y + 200, { steps: 5 })
  // Closed by something other than the pointer, as an agent's tool or the host may.
  await page.evaluate(() => (window as unknown as { store: { getState(): { setDocument(f: (d: any) => any): void } } }).store.getState().setDocument((d) => ({ ...d, sidebars: { ...d.sidebars, right: { ...d.sidebars?.right, closed: true } } })))
  await page.mouse.up()
  await page.locator('button[aria-pressed=false]').first().click()
  expect(Math.round((await box(page, '[data-sidebar=right]')).width)).toBe(Math.round(aside.width))
})

// The bar spans the desktop over a sidebar, so what opens from it is drawn over the sidebar too.
test('the Control Center opens over a sidebar, not under it', async ({ page }) => {
  await desktop(page, { listed: [notes], sidebars: { right: { address: notes.address } } })
  // The bar drawn again before it is opened: on its first drawing the box is not yet measured, and the panel would
  // fall back to the page's body, where the sidebar cannot cover it, hiding the bug.
  await page.getByRole('button', { name: 'Notes, in the right sidebar' }).click()
  await page.getByRole('button', { name: 'Notes, in the right sidebar' }).click()
  await page.getByRole('button', { name: 'Control Center' }).click()
  const panel = await box(page, '[role=dialog]'),
    aside = await box(page, '[data-sidebar=right]')
  expect(panel.x + panel.width).toBeGreaterThan(aside.x + 20)
  const x = panel.x + panel.width - 6,
    y = panel.y + 60
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[role=dialog]'), [x, y])).toBe(true)
})

// What opens from the dock or the edit bar belongs to the workspaces, and stays in their box beside a sidebar.
test('the card picker opens over the workspaces, not over a sidebar', async ({ page }) => {
  await desktop(page, { listed: [notes, books], sidebars: { right: { address: notes.address } } })
  await page.getByRole('button', { name: 'Control Center' }).click()
  await page.getByRole('button', { name: 'Edit desktop' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Add card' }).click()
  const picker = page.getByRole('dialog')
  await expect(picker).toBeVisible()
  expect(await picker.evaluate((d) => d.closest('[data-overlay]') === null)).toBe(true)
})

for (const shell of ['classic', 'island'])
  test(`the Control Center goes as the desktop is set to be edited, and no icon is under the edit bar: ${shell}`, async ({ page }) => {
    await desktop(page, {
      listed: [notes],
      doc: { skin: { shell }, dock: [], workspaces: [{ id: '1', windows: [], home: [{ kind: 'icon', id: 'n', entry: 'notes', cells: { desktop: { x: 0, y: 0, w: 1, h: 1 } } }] }] },
    })
    await page.getByRole('button', { name: 'Control Center' }).click()
    await page.getByRole('button', { name: 'Edit desktop' }).click()
    await expect(page.getByRole('button', { name: 'Edit desktop' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Done editing' })).toHaveCount(0)
    const bar = await box(page, '.home-edit-controls'),
      icon = await box(page, '[data-icon-id=n]')
    expect(bar.y).toBeGreaterThan(icon.y + icon.height)
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(page.locator('.home-edit-controls')).toHaveCount(0)
  })

test("a running app's label in the dock is its name alone", async ({ page }) => {
  await desktop(page, {
    listed: [notes],
    doc: { skin: { shell: 'classic' }, dock: [{ kind: 'icon', id: 'd', entry: 'notes' }], workspaces: [{ id: '1', windows: [], home: [] }] },
  })
  await page.locator('[data-icon-id=d]').click()
  const running = page.getByRole('button', { name: `${notes.name}, running` })
  await running.hover()
  expect(await running.evaluate((b) => getComputedStyle(b, '::after').content)).toBe(JSON.stringify(notes.name))
})

test("a sidebar's form is chosen in the Control Center and kept", async ({ page }) => {
  await desktop(page, { listed: [notes], sidebars: { right: { address: notes.address } } })
  await page.getByRole('button', { name: 'Control Center' }).click()
  await page.getByRole('button', { name: 'Full', exact: true }).click()
  // Full: flush from the top of the screen to the bottom, the bar keeping to the workspaces.
  await expect.poll(async () => (await box(page, '[data-sidebar=right]')).y).toBe(0)
  const aside = await box(page, '[data-sidebar=right]'),
    bar = await box(page, '[data-bar=top]')
  expect(aside.x + aside.width).toBe(1400)
  expect(bar.x + bar.width).toBeLessThanOrEqual(aside.x)
  expect((await state(page)).skin).toMatchObject({ sidebar: 'full' })
  // The shell's own form chosen again is no choice of the user's: the shell's form is followed, in every shell.
  await page.getByRole('button', { name: 'Inset', exact: true }).click()
  await expect.poll(async () => (await state(page)).skin.sidebar).toBeUndefined()
})

test('a window is never under a sidebar, even when the sidebar is widened over where it stood', async ({ page }) => {
  await desktop(page, { listed: [notes, books], sidebars: { right: { address: notes.address } } })
  await page.locator('[data-app-icon="books"][data-app-source="dock"]').click()
  const win = page.locator('[data-window]').first()
  const title = (await win.locator('header').boundingBox())!,
    opened = (await win.boundingBox())!,
    aside = await box(page, '[data-sidebar=right]')
  // Dragged until its right edge stands 20px short of the sidebar, short of where it would snap.
  const by = aside.x - 20 - (opened.x + opened.width)
  await page.mouse.move(title.x + title.width / 2, title.y + title.height / 2)
  await page.mouse.down()
  await page.mouse.move(title.x + title.width / 2 + by, title.y + title.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => { const w = (await win.boundingBox())!; return Math.round(w.x + w.width) }).toBe(Math.round(aside.x - 20))
  // The sidebar widened by 200px: the window moves in with its edge.
  await page.mouse.move(aside.x - 3, aside.y + 200)
  await page.mouse.down()
  await page.mouse.move(aside.x - 203, aside.y + 200, { steps: 5 })
  await page.mouse.up()
  const wider = await box(page, '[data-sidebar=right]')
  await expect.poll(async () => { const w = (await win.boundingBox())!; return w.x + w.width }).toBeLessThanOrEqual(wider.x)
})

test("a window's edge dragged past the sidebar stops at it, and its other edge stays", async ({ page }) => {
  await desktop(page, { listed: [notes, books], sidebars: { right: { address: notes.address } } })
  await page.locator('[data-app-icon="books"][data-app-source="dock"]').click()
  const win = page.locator('[data-window]').first()
  const before = (await win.boundingBox())!,
    aside = await box(page, '[data-sidebar=right]')
  const y = before.y + before.height / 2
  await page.mouse.move(before.x + before.width - 2, y)
  await page.mouse.down()
  await page.mouse.move(aside.x + 200, y, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => Math.round((await win.boundingBox())!.x)).toBe(Math.round(before.x))
  const after = (await win.boundingBox())!
  expect(after.x + after.width).toBeLessThanOrEqual(aside.x)
})

test('a window held at the side of the screen stays in its workspace: the edge is for tiling, as on Windows and GNOME', async ({ page }) => {
  await desktop(page, { listed: [notes, books], sidebars: { right: { address: notes.address } } })
  await page.evaluate(() => (window as unknown as { store: { getState(): { setDocument(f: (d: any) => any): void } } }).store.getState().setDocument((d) => ({ ...d, workspaces: [...d.workspaces, { id: 'w1', windows: [], home: [] }] })))
  await page.locator('[data-app-icon="books"][data-app-source="dock"]').click()
  const win = page.locator('[data-window]').first()
  const title = (await win.locator('header').boundingBox())!,
    aside = await box(page, '[data-sidebar=right]')
  await page.mouse.move(title.x + 120, title.y + title.height / 2)
  await page.mouse.down()
  await page.mouse.move(aside.x - 10, title.y + title.height / 2, { steps: 10 })
  await page.waitForTimeout(2000)
  await page.mouse.up()
  const doc = await state(page)
  expect(doc.workspaces.map((w) => w.windows.length)).toEqual([1, 0])
})

// An entry with one instance (not `multiple`) that a sidebar shows is that instance: opened again, the sidebar is shown.
test('an entry a sidebar shows, opened from the dock, shows the sidebar and opens no window', async ({ page }) => {
  await desktop(page, { listed: [notes], sidebars: { right: { address: notes.address } } })
  await page.getByRole('button', { name: 'Notes, in the right sidebar' }).click()
  await page.locator('[data-app-icon="notes"][data-app-source="dock"]').click()
  await expect(page.locator('[data-sidebar=right]')).toBeVisible()
  expect((await state(page)).workspaces[0].windows).toHaveLength(0)
})

test('an entry with several windows that a sidebar shows still opens a window', async ({ page }) => {
  await desktop(page, { listed: [{ ...notes, multiple: true }], sidebars: { right: { address: notes.address } } })
  await page.locator('[data-app-icon="notes"][data-app-source="dock"]').click()
  await expect.poll(async () => (await state(page)).workspaces[0].windows.length).toBe(1)
})

test("a sidebar's button in the bar shows its app's own icon", async ({ page }) => {
  await desktop(page, { listed: [{ ...notes, glyph: true }], sidebars: { right: { address: notes.address } } })
  await expect(page.getByRole('button', { name: 'Notes, in the right sidebar' }).locator('[data-glyph=notes]')).toHaveCount(1)
})

test("a sidebar's button shows its app's image where the app has only an image, as the dock does", async ({ page }) => {
  const tile = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>')
  await desktop(page, { listed: [{ ...notes, tile }], sidebars: { right: { address: notes.address } } })
  await expect(page.getByRole('button', { name: 'Notes, in the right sidebar' }).locator('img')).toHaveAttribute('src', tile)
})

test("a sidebar's button shows the app's image before its glyph, as the dock does", async ({ page }) => {
  const tile = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>')
  await desktop(page, { listed: [{ ...notes, glyph: true, tile }], sidebars: { right: { address: notes.address } } })
  const button = page.getByRole('button', { name: 'Notes, in the right sidebar' })
  await expect(button.locator('img')).toHaveAttribute('src', tile)
  await expect(button.locator('[data-glyph=notes]')).toHaveCount(0)
})

test("a sidebar's button whose image fails to load shows the app's glyph", async ({ page }) => {
  await desktop(page, { listed: [{ ...notes, glyph: true, tile: 'https://nowhere.invalid/missing.png' }], sidebars: { right: { address: notes.address } } })
  await expect(page.getByRole('button', { name: 'Notes, in the right sidebar' }).locator('[data-glyph=notes]')).toHaveCount(1)
})

test("one shell draws every workspace's icons and the sidebar's button alike, whichever workspace is shown", async ({ page }) => {
  const glyphs = { ...classic, name: 'glyphs', layout: { ...classic.layout, icons: 'glyph' } }
  const ws = { id: 'w2', windows: [], home: [{ kind: 'icon', id: 'notes', item: { address: notes.address } }] }
  const src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')
  await desktop(page, {
    listed: [{ ...notes, glyph: true, icons: [{ src, theme: 'dark' }] }],
    sidebars: { right: { address: notes.address } },
    doc: { skin: { mode: 'dark', shell: glyphs.name }, shells: [glyphs], workspaces: [ws, { ...ws, id: 'other', home: [{ kind: 'icon', id: 'notes 2', item: { address: notes.address } }] }] },
  })
  const button = page.getByRole('button', { name: 'Notes, in the right sidebar' })
  await expect(button.locator('[data-glyph]')).toBeVisible()
  await expect(page.locator('[data-shown] [data-home-icon] [data-glyph]')).toBeVisible()
  await expect(page.locator('[data-key][inert] [data-home-icon] [data-glyph]')).toHaveCount(1)
  await page.locator('[data-row]').evaluate((row) => row.scrollTo({ left: row.clientWidth, behavior: 'instant' }))
  await expect(button.locator('[data-glyph]')).toBeVisible()
  await expect(page.locator('[data-home-icon] img')).toHaveCount(0)
})
test('the initial on a light tile is dark and the one on a dark tile is light', async ({ page }) => {
  await desktop(page, { listed: [{ ...notes, color: '#fff' }, { ...chat, color: 'navy' }] })
  await expect(page.locator('[data-app-source=dock][data-app-icon=notes] .app-tile')).toHaveCSS('color', 'rgb(0, 0, 0)')
  await expect(page.locator('[data-app-source=dock][data-app-icon=chat] .app-tile')).toHaveCSS('color', 'rgb(255, 255, 255)')
})

test("a transparent strip and its glow take the name's hue", async ({ page }) => {
  const strips = { ...classic, name: 'strips', layout: { ...classic.layout, items: 'strips' } }
  await desktop(page, {
    listed: [notes, { ...chat, name: notes.name, color: 'transparent' }],
    doc: { skin: { shell: strips.name }, shells: [strips], dock: docked(notes.id, chat.id), workspaces: [{ id: 'w3', windows: [], home: [] }] },
  })
  const byName = await page.locator('[data-app-icon=notes] > span').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(byName).not.toBe('rgba(0, 0, 0, 0)')
  const button = page.locator('[data-app-source=dock][data-app-icon=chat]')
  await button.click()
  await expect(button).toHaveAttribute('aria-current', 'true')
  const strip = button.locator('span')
  await expect(strip).toHaveCSS('background-color', byName)
  expect(await strip.evaluate((el) => getComputedStyle(el, '::before').backgroundColor)).toBe(byName)
})

// A sidebar is the host's app alone: the desktop draws no title row or close button in it. The app closes it, as it
// closes a window (its `close`); the bar's button opens and closes it too.
test('a sidebar draws its app alone, which closes it itself, and the bar opens it again', async ({ page }) => {
  await desktop(page, { listed: [notes], sidebars: { right: { address: notes.address } } })
  const aside = page.locator('[data-sidebar=right]')
  await expect(aside.locator('[data-pane]')).toBeVisible()
  await expect(aside.locator('header')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Close the sidebar' })).toHaveCount(0)
  await aside.getByRole('button', { name: 'Close this' }).click()
  await expect(aside).toHaveCount(0)
  await page.getByRole('button', { name: 'Notes, in the right sidebar' }).click()
  await expect(aside).toBeVisible()
})

test('what an app in a sidebar opens over itself can be clicked', async ({ page }) => {
  await desktop(page, { listed: [notes], sidebars: { right: { address: notes.address } } })
  await page.locator('[data-sidebar=right]').getByText('More').click()
  await page.getByRole('button', { name: 'Pick' }).click({ timeout: 3000 })
  await expect(page.getByRole('button', { name: 'picked' })).toBeVisible()
})

test('the island shell draws its island and a sidebar without one over the other', async ({ page }) => {
  await desktop(page, { listed: [notes, books], sidebars: { right: { address: notes.address } }, shell: 'island' })
  const side = await box(page, '[data-sidebar=right]')
  const island = await box(page, '[data-island]')
  expect(island.x + island.width).toBeLessThanOrEqual(side.x)
})

test('two apps on one origin have a window each, and the overview draws both', async ({ page }) => {
  await desktop(page, { listed: [books, goals] })
  await page.locator('[data-app-icon="books"][data-app-source="dock"]').click()
  await page.locator('[data-app-icon="goals"][data-app-source="dock"]').click()
  expect((await state(page)).workspaces[0].windows.map((o) => o.entry)).toEqual(['books', 'goals'])
  await expect(page.locator('[data-window]')).toHaveCount(2)
  await page.evaluate(() => (window as unknown as { store: { getState(): { setOverview(v: boolean): void } } }).store.getState().setOverview(true))
  await expect(page.locator('[data-tile]')).toHaveCount(2)
})

test("a skin does not reach the properties the dock sets on its own entries", async ({ page }) => {
  await desktop(page, { listed: [notes], skin: { '--m': '3', '--grow': '40px' } })
  const entry = await box(page, '[data-app-icon="notes"][data-app-source="dock"]')
  expect(entry.width).toBeLessThan(80)
})

test('two icons of one entry are two icons: the one dragged moves and the one removed goes, the other stays', async ({ page }) => {
  // A folder's files, or two pages of one site: icons the same entry owns.
  const files: Entry = { id: 'files', name: 'Files', address: 'files:/home', scope: 'files:/home/' }
  const a = 'files:/home/a.txt',
    b = 'files:/home/b.txt'
  await desktop(page, { listed: [files], icons: [a, b] })
  const icons = () =>
    page.evaluate(() =>
      (window as unknown as { store: { getState(): { doc: { workspaces: { home: { item: { address: string } }[] }[] } } } }).store
        .getState()
        .doc.workspaces[0].home.map((i) => JSON.stringify(i)),
    )
  const tiles = page.locator('[data-home-icon]')
  await expect(tiles).toHaveCount(2)
  const before = await icons()
  const from = (await tiles.nth(1).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 300, from.y + 250, { steps: 12 })
  await page.mouse.up()
  await expect.poll(async () => (await icons())[1]).not.toBe(before[1])
  expect((await icons())[0]).toBe(before[0])
  // The second icon's menu removes that icon alone.
  await tiles.nth(1).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove from Home' }).click()
  await expect.poll(async () => (await icons()).map((i) => JSON.parse(i).item.address)).toEqual([a])
})

test('an icon let go where it was says the move was cancelled, though the icons beside it are placed then', async ({ page }) => {
  // A phone places no icon until one is moved: the drop places the others too, which is not the drop.
  await page.setViewportSize({ width: 390, height: 800 })
  const files: Entry = { id: 'files', name: 'Files', address: 'files:/home', scope: 'files:/home/' }
  const icon = (id: string, cells?: object) => ({ kind: 'icon', id, item: { address: `files:/home/${id}.txt` }, ...(cells && { cells }) })
  await desktop(page, {
    listed: [files],
    doc: { skin: {}, workspaces: [{ id: '1', windows: [], home: [icon('a'), icon('b', { phone: { x: 1, y: 0, w: 1, h: 1 } })] }] },
  })
  const tile = page.locator('[data-home-icon]').nth(1)
  const from = (await tile.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 4, { steps: 6 })
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(page.getByRole('status').filter({ hasText: /Files|cancelled/ })).toHaveText('Move cancelled')
})

const win = (id: string, entry: Entry, more: object = {}) => ({
  id,
  entry: entry.id,
  item: { address: entry.address },
  minimised: false,
  box: { x: 400, y: 200, w: 500, h: 400 },
  ...more,
})
const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 12 })
}
const title = async (page: Page, id: string) => {
  const b = (await page.locator(`[data-window-id="${id}"] header`).boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

test('in the automatic arrangement a floating window let go at a side joins it; at a corner, it begins a chosen one, as its outline showed', async ({ page }) => {
  const doc = { skin: { shell: 'island' }, workspaces: [{ id: '1', home: [], windows: [win('a', notes), win('f', chat, { floating: true })], order: ['a', 'f'] }] }
  await desktop(page, { listed: [notes, chat], shell: 'island', doc: doc as unknown as Document })
  const view = page.viewportSize()!
  const saved = async () => (await state(page)).workspaces[0] as unknown as { windows: { id: string; floating?: boolean }[]; arrangement?: { rows: { window?: string }[] }[] }
  await drag(page, await title(page, 'f'), { x: 3, y: view.height / 2 })
  const outlined = await box(page, '[data-outline]')
  await page.mouse.up()
  await expect.poll(async () => (await saved()).windows.find((o) => o.id === 'f')!.floating).toBeUndefined()
  expect((await saved()).arrangement).toBeUndefined()
  // Where its outline showed it, it is.
  const rounded = (b: { x: number; y: number; width: number; height: number }) => [b.x, b.y, b.width, b.height].map(Math.round)
  await expect.poll(async () => rounded(await box(page, '[data-window-id="f"]'))).toEqual(rounded(outlined))
  // The others fill the rest in their order, down each column.
  await drag(page, await title(page, 'f'), { x: 3, y: 3 })
  await page.mouse.up()
  await expect.poll(async () => (await saved()).arrangement?.map((c) => c.rows.map((r) => r.window ?? null))).toEqual([
    ['f', 'a'],
    [null, null],
  ])
})

test('a window dropped into an empty place of a chosen arrangement leaves a zoomed one zoomed, while it is dragged too', async ({ page }) => {
  const doc = {
    skin: {},
    workspaces: [
      {
        id: '1',
        home: [],
        windows: [win('a', notes, { zoomed: true }), win('f', chat)],
        arrangement: [{ rows: [{ id: 'pa', window: 'a' }] }, { rows: [{ id: 'pe' }] }],
      },
    ],
  }
  await desktop(page, { listed: [notes, chat], doc: doc as unknown as Document })
  const zoomed = await box(page, '[data-window-id="a"]')
  const view = page.viewportSize()!
  // Held with Shift: a window not in the arrangement takes a place there only so, or at a side.
  await page.keyboard.down('Shift')
  await drag(page, await title(page, 'f'), { x: (view.width * 3) / 4, y: view.height / 2 })
  // The others drawn as the release will leave them: the zoomed one as big as it is.
  await expect.poll(async () => (await box(page, '[data-window-id="a"]')).width).toBe(zoomed.width)
  await page.mouse.up()
  await page.keyboard.up('Shift')
  const saved = (await state(page)).workspaces[0] as unknown as { windows: { id: string; zoomed?: boolean }[]; arrangement: { rows: { window?: string }[] }[] }
  expect(saved.arrangement.map((c) => c.rows.map((r) => r.window))).toEqual([['a'], ['f']])
  expect(saved.windows.find((o) => o.id === 'a')!.zoomed).toBe(true)
})

test("an app dragged from the dock onto its own icon on Home stays in the dock, though that icon's place is saved then", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const doc = { skin: {}, dock: docked('notes'), workspaces: [{ id: '1', windows: [], home: [{ kind: 'icon', id: 'n', entry: 'notes', item: { address: notes.address } }] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const icon = await box(page, '[data-home-icon]')
  const entry = await box(page, '[data-app-icon="notes"][data-app-source="dock"]')
  await drag(page, { x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 }, { x: icon.x + icon.width / 2, y: icon.y + icon.height / 2 })
  await page.mouse.up()
  await expect(page.getByRole('status').filter({ hasText: /Notes|cancelled/ })).toHaveText('Move cancelled')
  expect(entries(await state(page))).toEqual(['notes'])
})

const storeCall = (page: Page, f: string) =>
  page.evaluate(
    (f) => new Function('store', f)((window as unknown as { store: unknown }).store),
    f,
  )

test('a window held at the top while another tab zooms it, and let go there, stays zoomed', async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const from = await title(page, 'a')
  await drag(page, from, { x: from.x, y: 2 })
  await storeCall(page, "store.getState().dispatch(store.getState().doc.workspaces[0].id, { type: 'zoom', id: 'a', zoomed: true })")
  await page.mouse.move(from.x + 1, 2)
  await page.mouse.up()
  const saved = (await state(page)).workspaces[0] as unknown as { windows: { zoomed?: boolean }[] }
  expect(saved.windows[0].zoomed).toBe(true)
})

test('cards keep their saved cells on a narrow screen: what it draws to fit them is not saved', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 860 })
  // One past the twelfth column, as no grid draws, and one a narrow screen draws moved.
  const card = { id: 'c', item: { address: notes.address }, entry: 'notes', kind: 'card', cells: { desktop: { x: 10, y: 0, w: 4, h: 2 } } }
  const doc = { skin: {}, workspaces: [{ id: '1', home: [card], windows: [] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  await page.waitForTimeout(300)
  const saved = (await state(page)).workspaces[0] as unknown as { home: { cells: { desktop: object } }[] }
  expect(saved.home[0].cells.desktop).toEqual({ x: 10, y: 0, w: 4, h: 2 })
})

test("a mouse wheel over the wallpaper does not open the overview, and a pinch outside the desktop is the page's own zoom", async ({ page }) => {
  await desktop(page, { listed: [notes] })
  await page.mouse.move(700, 400)
  await page.mouse.wheel(0, 400)
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => (window as unknown as { store: { getState(): { overview: boolean } } }).store.getState().overview)).toBe(false)
  // A host's own header, outside the desktop: a pinch there (a wheel with Ctrl) is left to the browser.
  const prevented = await page.evaluate(() => {
    const header = document.body.appendChild(document.createElement('header'))
    const e = new WheelEvent('wheel', { ctrlKey: true, deltaY: -50, bubbles: true, cancelable: true })
    header.dispatchEvent(e)
    return e.defaultPrevented
  })
  expect(prevented).toBe(false)
})

test("the desktop's styles stay on the desktop: a host's own menu outside it, and the host's page, are the host's", async ({ page }) => {
  await desktop(page, { listed: [notes] })
  const outside = await page.evaluate(() => {
    const menu = document.body.appendChild(document.createElement('div'))
    menu.dataset.slot = 'dropdown-menu-content'
    const s = getComputedStyle(menu)
    return { radius: s.borderRadius, filter: s.backdropFilter, overscroll: getComputedStyle(document.documentElement).overscrollBehaviorX }
  })
  expect(outside).toEqual({ radius: '0px', filter: 'none', overscroll: 'auto' })
})

test("a skin's bar height moves the windows under the bar: what is kept for the chrome is what the chrome draws", async ({ page }) => {
  const doc = { skin: { '--bar-h': '60px' }, workspaces: [{ id: '1', home: [], windows: [win('a', notes, { box: { x: 200, y: 0, w: 500, h: 400 } })] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const bar = await box(page, '[data-bar]'),
    w = await box(page, '[data-window-id="a"]')
  expect(bar.height).toBeGreaterThanOrEqual(60)
  expect(w.y).toBeGreaterThanOrEqual(bar.y + bar.height)
})

test('in a chosen arrangement a floating window let go in the middle stays where it is put; at a side it takes a place', async ({ page }) => {
  const doc = {
    skin: {},
    workspaces: [{ id: '1', home: [], windows: [win('a', notes), win('f', chat)], arrangement: [{ rows: [{ id: 'pa', window: 'a' }] }, { rows: [{ id: 'pe' }] }] }],
  }
  await desktop(page, { listed: [notes, chat], doc: doc as unknown as Document })
  const view = page.viewportSize()!
  const saved = async () => (await state(page)).workspaces[0] as unknown as { arrangement: { rows: { window?: string }[] }[] }
  await drag(page, await title(page, 'f'), { x: (view.width * 3) / 4, y: view.height / 2 })
  await page.mouse.up()
  expect((await saved()).arrangement[1].rows[0].window).toBeUndefined()
  await drag(page, await title(page, 'f'), { x: view.width - 3, y: view.height / 2 })
  await page.mouse.up()
  await expect.poll(async () => (await saved()).arrangement.flatMap((c) => c.rows.map((r) => r.window ?? null))).toContain('f')
})

test('a window let go at a side of a narrow screen takes that half, the halves narrower than a window is, as Windows snaps', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 860 })
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes, { box: { x: 200, y: 200, w: 450, h: 400 } })] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const from = await title(page, 'a')
  await drag(page, from, { x: 3, y: from.y + 40 })
  await page.mouse.up()
  const saved = async () => (await state(page)).workspaces[0] as unknown as { arrangement?: { rows: { window?: string }[] }[] }
  await expect.poll(async () => (await saved()).arrangement?.map((c) => c.rows.map((r) => r.window ?? null))).toEqual([['a'], [null]])
})
test('the launcher keeps the keyboard while open, and a click anywhere outside it, a sidebar too, closes it', async ({ page }) => {
  await desktop(page, { listed: [notes, chat], sidebars: { right: { address: chat.address } } })
  await page.locator('[aria-label=Launcher][aria-haspopup], button[aria-label=Launcher]').first().click()
  const launcher = page.locator('[role=dialog][aria-label=Launcher]')
  await expect(launcher).toBeVisible()
  await expect(launcher).toHaveAttribute('aria-modal', 'true')
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog][aria-label=Launcher]'))).toBe(true)
  const side = await box(page, '[data-sidebar=right]')
  await page.mouse.click(side.x + side.width / 2, side.y + side.height / 2)
  await expect(launcher).toHaveCount(0)
})

test("the island grown, a press in a sidebar shrinks it as a press anywhere else outside it does", async ({ page }) => {
  await desktop(page, { listed: [notes, chat], shell: 'island', sidebars: { right: { address: chat.address } } })
  await page.locator('[data-island] [aria-label="Control Center"]').first().click()
  await expect(page.locator('[data-island=control]')).toHaveCount(1)
  const side = await box(page, '[data-sidebar=right]')
  await page.mouse.click(side.x + side.width / 2, side.y + side.height / 2)
  await expect(page.locator('[data-island=control]')).toHaveCount(0)
})

test('an app with only a card on Home is not an open window in a taskbar of open apps', async ({ page }) => {
  const card = { id: 'c', item: { address: notes.address }, entry: 'notes', kind: 'card' }
  const doc = { skin: { shell: 'ninetyfive' }, workspaces: [{ id: '1', home: [card], windows: [] }] }
  await desktop(page, { listed: [notes], shell: 'ninetyfive', doc: doc as unknown as Document })
  // A taskbar of open apps lists its entries as `open`.
  await expect(page.locator('[data-app-icon="notes"][data-app-source="open"]:visible')).toHaveCount(0)
})

test('the overview opens and closes with F3, not with a pinch; its windows are picked with the arrow keys and Enter', async ({ page }) => {
  await desktop(page, { listed: [books, goals] })
  await page.locator('[data-app-icon="books"][data-app-source="dock"]').click()
  await page.locator('[data-app-icon="goals"][data-app-source="dock"]').click()
  const overview = () => page.evaluate(() => (window as unknown as { store: { getState(): { overview: boolean } } }).store.getState().overview)
  // A pinch over the desktop (a wheel with Ctrl) is the page's: it does not open the overview, and is not stopped.
  const prevented = await page.evaluate(() => {
    const e = new WheelEvent('wheel', { ctrlKey: true, deltaY: 80, bubbles: true, cancelable: true })
    document.querySelector('[data-desktop]')!.dispatchEvent(e)
    return e.defaultPrevented
  })
  expect(prevented).toBe(false)
  expect(await overview()).toBe(false)
  await page.keyboard.press('F3')
  await expect.poll(overview).toBe(true)
  // The front window's place has the keyboard; an arrow moves it to the place beside, and Enter picks that one.
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-tile'))
  await expect.poll(focused).not.toBeNull()
  const first = await focused()
  await page.keyboard.press('ArrowLeft')
  if ((await focused()) === first) await page.keyboard.press('ArrowRight')
  const other = await focused()
  expect(other).not.toBe(first)
  await page.keyboard.press('Enter')
  await expect.poll(overview).toBe(false)
  const front = await page.evaluate(() => (window as unknown as { store: { getState(): { doc: { workspaces: { windows: { id: string }[] }[] } } } }).store.getState().doc.workspaces[0].windows.at(-1)!.id)
  expect(front).toBe(other)
  // The overview's focus scope gives the keyboard back to what had it a moment after it ends; F3 is the desktop's from there.
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-app-icon'))).toBe('goals')
  await page.keyboard.press('F3')
  await expect.poll(overview).toBe(true)
  await page.keyboard.press('F3')
  await expect.poll(overview).toBe(false)
})

const homeDoc = (more: object = {}) => ({ skin: {}, ...more, workspaces: [{ id: '1', windows: [], home: [{ kind: 'icon', id: 'n', entry: 'notes', item: { address: notes.address } }] }] })
const editing = (page: Page) => page.evaluate(() => (window as unknown as { store: { getState(): { editing: boolean } } }).store.getState().editing)

test('a Home icon dragged to the dock with a mouse is pinned and stays on Home, as the macOS Dock keeps a reference', async ({ page }) => {
  await desktop(page, { listed: [notes, chat], doc: homeDoc({ dock: docked('chat') }) as unknown as Document })
  const icon = await box(page, '[data-home-icon]'),
    dock = await box(page, '[data-app-dock]')
  await drag(page, { x: icon.x + icon.width / 2, y: icon.y + icon.height / 2 }, { x: dock.x + dock.width - 8, y: dock.y + dock.height / 2 })
  await page.mouse.up()
  const saved = (await state(page)) as unknown as Dock & { workspaces: { home: { id: string }[] }[] }
  expect(entries(saved)).toContain('notes')
  expect(saved.workspaces[0].home.map((i) => i.id)).toEqual(['n'])
})

test('a Home icon dragged with a mouse is moved without edit mode, and the grid stays where it is', async ({ page }) => {
  await desktop(page, { listed: [notes], doc: homeDoc() as unknown as Document })
  const icon = await box(page, '[data-home-icon]'),
    grid = await box(page, '[data-cards]')
  await drag(page, { x: icon.x + icon.width / 2, y: icon.y + icon.height / 2 }, { x: icon.x + 300, y: icon.y + 200 })
  expect(await editing(page)).toBe(false)
  expect((await box(page, '[data-cards]')).y).toBe(grid.y)
  await page.mouse.up()
  expect(await editing(page)).toBe(false)
})

test('a card held at the side of the screen turns to the next page, goes on being dragged, and is placed there when let go, as a home screen does', async ({ page }) => {
  const card = { id: 'c', item: { address: notes.address }, entry: 'notes', kind: 'card', cells: { desktop: { x: 2, y: 0, w: 4, h: 2 } } }
  const doc = { skin: {}, workspaces: [{ id: '1', home: [card], windows: [] }, { id: '2', home: [], windows: [] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  await storeCall(page, 'store.getState().setEditing(true)')
  const c = await box(page, '.react-grid-item'),
    view = page.viewportSize()!
  await drag(page, { x: c.x + c.width / 2, y: c.y + c.height / 2 }, { x: view.width - 4, y: c.y + c.height / 2 })
  // Held at the side: the next page is shown, and nothing is saved before it is let go.
  await expect.poll(() => page.evaluate(() => (window as unknown as { store: { getState(): { shown: number } } }).store.getState().shown), { timeout: 5000 }).toBe(1)
  const held = (await state(page)).workspaces as unknown as { home: unknown[] }[]
  expect(held.map((w) => w.home.length)).toEqual([1, 0])
  // Dragged on there, and let go.
  await page.mouse.move(view.width / 2, c.y + c.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => ((await state(page)).workspaces as unknown as { home: unknown[] }[]).map((w) => w.home.length)).toEqual([0, 1])
})

test('a window held over a place of the automatic arrangement keeps its size; the place is outlined', async ({ page }) => {
  const doc = { skin: { shell: 'island' }, workspaces: [{ id: '1', home: [], windows: [win('a', notes), win('f', chat, { floating: true })], order: ['a', 'f'] }] }
  await desktop(page, { listed: [notes, chat], shell: 'island', doc: doc as unknown as Document })
  const before = await box(page, '[data-window-id="f"]')
  await drag(page, await title(page, 'f'), { x: 3, y: page.viewportSize()!.height / 2 })
  await expect(page.locator('[data-outline]')).toHaveCount(1)
  const held = await box(page, '[data-window-id="f"]')
  expect([Math.round(held.width), Math.round(held.height)]).toEqual([Math.round(before.width), Math.round(before.height)])
  await page.mouse.up()
})

test('Ctrl+Alt with an arrow snaps, maximises and restores the front window, as Rectangle does; Alt with an arrow is the browser\'s', async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const saved = async () => (await state(page)).workspaces[0] as unknown as { windows: { zoomed?: boolean; minimised: boolean }[]; arrangement?: { rows: { window?: string }[] }[] }
  const open = async () => (await saved()).windows[0]
  const halves = async () => (await saved()).arrangement?.map((c) => c.rows.map((r) => r.window ?? null))
  await page.locator('[data-window-id="a"] header').click()
  await page.keyboard.press('Alt+ArrowLeft')
  expect(await halves()).toBeUndefined()
  // Snapped to the left half: the edge command's halves, as a drag to that side makes them.
  await page.keyboard.press('Control+Alt+ArrowLeft')
  await expect.poll(halves).toEqual([['a'], [null]])
  await page.keyboard.press('Control+Alt+ArrowUp')
  await expect.poll(async () => (await open()).zoomed).toBe(true)
  await page.keyboard.press('Control+Alt+ArrowDown')
  await expect.poll(async () => (await open()).zoomed).toBe(false)
  // Out of its half, as Win+Down restores a snapped window; then minimised.
  await page.keyboard.press('Control+Alt+ArrowDown')
  await expect.poll(halves).toEqual([[null], [null]])
  await page.keyboard.press('Control+Alt+ArrowDown')
  await expect.poll(async () => (await open()).minimised).toBe(true)
})

test('Alt with ` brings the next window to the front, as GNOME does among an app\'s windows', async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes), win('b', chat, { box: { x: 600, y: 150, w: 500, h: 400 } })] }] }
  await desktop(page, { listed: [notes, chat], doc: doc as unknown as Document })
  const front = async () => ((await state(page)).workspaces[0] as unknown as { windows: { id: string }[] }).windows.at(-1)!.id
  expect(await front()).toBe('b')
  await page.keyboard.press('Alt+Backquote')
  await expect.poll(front).toBe('a')
  await page.keyboard.press('Alt+Backquote')
  await expect.poll(front).toBe('b')
})

test('a chosen arrangement too wide for the screen is still tiled, its places narrower, as i3 and Windows shrink tiles', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  const doc = {
    skin: {},
    workspaces: [
      {
        id: '1',
        home: [],
        windows: [win('a', notes), win('b', chat), win('c', books)],
        arrangement: [{ rows: [{ id: 'pa', window: 'a' }] }, { rows: [{ id: 'pb', window: 'b' }] }, { rows: [{ id: 'pc', window: 'c' }] }],
      },
    ],
  }
  await desktop(page, { listed: [notes, chat, books], doc: doc as unknown as Document })
  const boxes = await Promise.all(['a', 'b', 'c'].map((id) => box(page, `[data-window-id="${id}"]`)))
  // Side by side, left to right, none overlapping: tiles, not windows at their own boxes.
  expect(boxes[0].x + boxes[0].width).toBeLessThanOrEqual(boxes[1].x)
  expect(boxes[1].x + boxes[1].width).toBeLessThanOrEqual(boxes[2].x)
})


test('a card dragged in edit mode to another place on its page is saved there; out of edit mode it is not taken up', async ({ page }) => {
  const card = { id: 'c', item: { address: notes.address }, entry: 'notes', kind: 'card', cells: { desktop: { x: 0, y: 0, w: 4, h: 2 } } }
  await desktop(page, { listed: [notes], doc: { skin: {}, workspaces: [{ id: '1', home: [card], windows: [] }] } as unknown as Document })
  const cell = async () => ((await state(page)).workspaces[0] as unknown as { home: { cells: { desktop: { x: number; y: number } } }[] }).home[0].cells.desktop
  const c = await box(page, '.react-grid-item')
  const from = { x: c.x + c.width / 2, y: c.y + c.height / 2 }
  await drag(page, from, { x: from.x + c.width + 40, y: from.y })
  await page.mouse.up()
  expect(await cell()).toMatchObject({ x: 0, y: 0 })
  await storeCall(page, 'store.getState().setEditing(true)')
  await drag(page, from, { x: from.x + c.width + 40, y: from.y })
  await expect(page.locator('[data-app-drag]')).toHaveCount(1)
  await page.mouse.up()
  await expect.poll(async () => (await cell()).x).toBeGreaterThan(0)
})

test("a gesture's preview is drawn by each window from the store, and the saved boxes once it ends", async ({ page }) => {
  const doc = {
    skin: {},
    workspaces: [{ id: '1', home: [], windows: [win('a', notes), win('b', chat)], arrangement: [{ rows: [{ id: 'pa', window: 'a' }] }, { rows: [{ id: 'pb', window: 'b' }] }] }],
  }
  await desktop(page, { listed: [notes, chat], doc: doc as unknown as Document })
  const saved = await box(page, '[data-window-id="b"]')
  await storeCall(
    page,
    "const s = store.getState(), ws = s.visible.workspaces[0]; s.setPreviewing({ key: '1', instant: true, workspace: { ...ws, arrangement: [{ ...ws.arrangement[0], w: 3 }, ws.arrangement[1]] } })",
  )
  await expect.poll(async () => (await box(page, '[data-window-id="b"]')).width).toBeLessThan(saved.width - 50)
  await storeCall(page, 'store.getState().setPreviewing(undefined)')
  await expect.poll(async () => Math.round((await box(page, '[data-window-id="b"]')).width)).toBe(Math.round(saved.width))
})

test('the launcher ranks names that begin with what is typed first; the arrow keys move the highlighted one, and Enter opens it', async ({ page }) => {
  const determine: Entry = { id: 'determine', name: 'Determine', address: 'https://one.test/determine' }
  const terminal: Entry = { id: 'terminal', name: 'Terminal', address: 'https://one.test/terminal' }
  await desktop(page, { listed: [determine, terminal, notes] })
  await page.locator('[aria-label=Launcher][aria-haspopup], button[aria-label=Launcher]').first().click()
  await page.keyboard.type('ter')
  const options = page.locator('[role=dialog][aria-label=Launcher] [role=option]')
  await expect(options).toHaveCount(2)
  await expect(options.first()).toHaveAttribute('data-value', 'terminal')
  await expect(page.locator('[role=dialog][aria-label=Launcher] [role=option][aria-selected=true]')).toHaveAttribute('data-value', 'terminal')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[role=dialog][aria-label=Launcher] [role=option][aria-selected=true]')).toHaveAttribute('data-value', 'determine')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await state(page)).workspaces[0].windows.map((o) => o.entry)).toEqual(['determine'])
})

test("the island's Control Center keeps the keyboard while open, and Escape gives it back to the button that opened it", async ({ page }) => {
  await desktop(page, { listed: [notes, chat], shell: 'island' })
  const button = page.locator('[data-island] [aria-label="Control Center"]').first()
  await button.focus()
  await page.keyboard.press('Enter')
  const panel = page.locator('[data-island=control] [role=dialog]')
  await expect(panel).toHaveAttribute('aria-modal', 'true')
  for (let i = 0; i < 30; i++) await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-island]'))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-island=control]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Control Center')
})

test("removing a workspace asks in an alert dialog, which keeps the keyboard until it is answered", async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [] }, { id: '2', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  await storeCall(page, 'store.getState().show(1)')
  await page.locator('[aria-label="Control Center"]').first().click()
  await page.getByRole('button', { name: /Workspaces|Manage workspaces/ }).first().click()
  await page.getByRole('button', { name: 'Remove workspace' }).first().click()
  const ask = page.getByRole('alertdialog')
  await expect(ask).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(ask).toHaveCount(0)
  expect((await state(page)).workspaces).toHaveLength(2)
})

test("a sidebar's edge is a window splitter: focused, the arrow keys size it, Home and End go to its least and most", async ({ page }) => {
  await desktop(page, { listed: [notes], sidebars: { right: { address: notes.address } } })
  const edge = page.getByRole('separator', { name: 'Width of the right sidebar' })
  await edge.focus()
  const now = Number(await edge.getAttribute('aria-valuenow'))
  expect(now).toBeGreaterThan(0)
  expect(Number(await edge.getAttribute('aria-valuemin'))).toBeGreaterThan(0)
  // The right sidebar's edge is on its left: the left arrow widens it.
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => Number(await edge.getAttribute('aria-valuenow'))).toBeGreaterThan(now)
  await page.keyboard.press('Home')
  await expect.poll(async () => Number(await edge.getAttribute('aria-valuenow'))).toBe(Number(await edge.getAttribute('aria-valuemin')))
  await expect.poll(async () => ((await state(page)).sidebars as Record<string, { width?: number }>).right.width).toBe(Number(await edge.getAttribute('aria-valuemin')))
})

test('the overview keeps the keyboard while open, starting on the front window, and Escape gives it back to what had it', async ({ page }) => {
  await desktop(page, { listed: [books, goals] })
  await page.locator('[data-app-icon="books"][data-app-source="dock"]').click()
  await page.locator('[data-app-icon="goals"][data-app-source="dock"]').click()
  const dockGoals = page.locator('[data-app-icon="goals"][data-app-source="dock"]')
  await dockGoals.focus()
  await page.keyboard.press('F3')
  await expect.poll(() => page.evaluate(() => document.activeElement?.hasAttribute('data-front-tile'))).toBe(true)
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog][aria-label=Overview]'))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.locator('[role=dialog][aria-label=Overview]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-app-icon'))).toBe('goals')
})

test('Ctrl+Alt with an arrow snaps a floating window into the layout there, as Win+Arrow snaps it beside snapped ones', async ({ page }) => {
  const doc = {
    skin: {},
    workspaces: [
      {
        id: '1',
        home: [],
        windows: [win('a', notes), win('b', chat), win('f', books)],
        arrangement: [{ rows: [{ id: 'pa', window: 'a' }] }, { rows: [{ id: 'pb', window: 'b' }] }],
      },
    ],
  }
  await desktop(page, { listed: [notes, chat, books], doc: doc as unknown as Document })
  await page.keyboard.press('Control+Alt+ArrowLeft')
  const saved = (await state(page)).workspaces[0] as unknown as { arrangement: { rows: { window?: string }[] }[] }
  expect(saved.arrangement[0].rows.map((r) => r.window)).toEqual(['f'])
})

// Home defects from the review of the audit's fixes.
type Cells = { workspaces: { windows: { id: string; cells?: { desktop?: { x?: number; y?: number; w?: number; h?: number } } }[]; home: { id: string; cells?: { phone?: object; desktop?: { x: number; y: number } } }[] }[] } & Dock
const saved = async (page: Page) => (await state(page)) as unknown as Cells

test("a card with no place is saved at its own size on a screen too narrow for it, never at the narrower width it is drawn", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 })
  const card = { id: 'c', item: { address: notes.address }, entry: 'notes', kind: 'card', cells: { desktop: { w: 10, h: 2 } } }
  await desktop(page, { listed: [notes], doc: { skin: {}, workspaces: [{ id: '1', home: [card], windows: [] }] } as unknown as Document })
  await expect.poll(async () => (await saved(page)).workspaces[0].home[0].cells?.desktop?.x).toBe(0)
  expect((await saved(page)).workspaces[0].home[0].cells?.desktop).toMatchObject({ w: 10, h: 2 })
})

test("a card's resize handle sizes it in place, and does not move it too", async ({ page }) => {
  const card = { id: 'c', item: { address: notes.address }, entry: 'notes', kind: 'card', cells: { desktop: { x: 0, y: 0, w: 4, h: 2 } } }
  await desktop(page, { listed: [notes], doc: { skin: {}, workspaces: [{ id: '1', home: [card], windows: [] }] } as unknown as Document })
  await storeCall(page, 'store.getState().setEditing(true)')
  const handle = await box(page, '.react-grid-item .react-resizable-handle')
  await drag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: handle.x + 240, y: handle.y + handle.height / 2 })
  // Home takes nothing up: no dragged outline is drawn while the handle is held.
  await expect(page.locator('[data-app-drag]')).toHaveCount(0)
  await page.mouse.up()
  await expect.poll(async () => (await saved(page)).workspaces[0].home[0].cells?.desktop?.w).toBeGreaterThan(4)
  expect((await saved(page)).workspaces[0].home[0].cells?.desktop).toMatchObject({ x: 0, y: 0 })
})

test('a card taken up away from its corner and moved a little lands where its outline was, not a jump away', async ({ page }) => {
  const card = { id: 'c', item: { address: notes.address }, entry: 'notes', kind: 'card', cells: { desktop: { x: 0, y: 0, w: 4, h: 3 } } }
  await desktop(page, { listed: [notes], doc: { skin: {}, workspaces: [{ id: '1', home: [card], windows: [] }] } as unknown as Document })
  await storeCall(page, 'store.getState().setEditing(true)')
  const c = await box(page, '.react-grid-item')
  const from = { x: c.x + c.width - 40, y: c.y + c.height - 40 }
  await drag(page, from, { x: from.x + 9, y: from.y })
  await page.mouse.up()
  expect((await saved(page)).workspaces[0].home[0].cells?.desktop).toMatchObject({ x: 0, y: 0 })
})

test("a bookmark on Home of no listed app's can be moved, as any icon", async ({ page }) => {
  const icon = { kind: 'icon', id: 'b', item: { address: 'https://elsewhere.test/page', name: 'Elsewhere' }, cells: { desktop: { x: 0, y: 0, w: 1, h: 1 } } }
  await desktop(page, { listed: [notes], doc: { skin: {}, workspaces: [{ id: '1', windows: [], home: [icon] }] } as unknown as Document })
  const tile = await box(page, '[data-home-icon]')
  await drag(page, { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 }, { x: tile.x + tile.width * 3.5, y: tile.y + tile.height / 2 })
  await page.mouse.up()
  await expect.poll(async () => (await saved(page)).workspaces[0].home[0].cells?.desktop?.x).toBeGreaterThan(0)
})

test("a dock app let go over a window is not dropped on the Home behind it: no icon, and its pin stays", async ({ page }) => {
  const doc = { skin: {}, dock: docked('notes'), workspaces: [{ id: '1', home: [], windows: [win('a', chat, { box: { x: 200, y: 100, w: 900, h: 560 } })] }] }
  await desktop(page, { listed: [notes, chat], doc: doc as unknown as Document })
  const entry = await box(page, '[data-app-icon="notes"][data-app-source="dock"]'),
    w = await box(page, '[data-window-id="a"]')
  await drag(page, { x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 }, { x: w.x + w.width / 2, y: w.y + w.height / 2 })
  await page.mouse.up()
  const s = await saved(page)
  expect(s.workspaces[0].home).toHaveLength(0)
  expect(entries(s)).toEqual(['notes'])
})

test("a phone's Home that is full refuses a drop that would push an icon off the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const icons = Array.from({ length: 40 }, (_, i) => ({ kind: 'icon', id: `b${i}`, item: { address: `https://x.test/${i}`, name: `B${i}` }, cells: { phone: { x: i % 4, y: Math.floor(i / 4), w: 1, h: 1 } } }))
  const doc = { skin: {}, dock: docked('notes'), workspaces: [{ id: '1', windows: [], home: icons }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const entry = await box(page, '[data-app-icon="notes"][data-app-source="dock"]'),
    first = await box(page, '[data-home-icon]')
  // By the corner of its cell: in its middle the two would make a folder, which needs no more room.
  await drag(page, { x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 }, { x: first.x + 2, y: first.y + first.height - 2 })
  await page.mouse.up()
  await expect(page.getByRole('status').filter({ hasText: /Notes|cancelled/ })).toHaveText('Move cancelled')
  expect((await saved(page)).workspaces[0].home).toHaveLength(40)
})

test("a phone's Home in edit mode counts its rows from the grid's own box: a drop that would push an icon under the controls is refused", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  const icons = Array.from({ length: 20 }, (_, i) => ({ kind: 'icon', id: `b${i}`, item: { address: `https://x.test/${i}`, name: `B${i}` }, cells: { phone: { x: i % 4, y: Math.floor(i / 4), w: 1, h: 1 } } }))
  const doc = { skin: {}, dock: docked('notes'), workspaces: [{ id: '1', windows: [], home: icons }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  await storeCall(page, 'store.getState().setEditing(true)')
  await page.locator('.home-edit-controls').waitFor()
  const entry = await box(page, '[data-app-icon="notes"][data-app-source="dock"]'),
    first = await box(page, '[data-home-icon]')
  // By the corner of its cell: in its middle the two would make a folder, which needs no more room.
  await drag(page, { x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 }, { x: first.x + 2, y: first.y + first.height - 2 })
  await page.mouse.up()
  await expect(page.getByRole('status').filter({ hasText: /Notes|cancelled/ })).toHaveText('Move cancelled')
  const s = await saved(page)
  expect(s.workspaces[0].home).toHaveLength(20)
  expect(entries(s)).toEqual(['notes'])
})

test("a Home that arranged windows cover takes no drop, even in the gap at their side", async ({ page }) => {
  const doc = { ...halvesDoc(), dock: docked('books') }
  await desktop(page, { listed: [notes, chat, books], doc: doc as unknown as Document })
  const entry = await box(page, '[data-app-icon="books"][data-app-source="dock"]')
  await drag(page, { x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 }, { x: 1, y: 240 })
  await page.mouse.up()
  const s = await saved(page)
  expect(s.workspaces[0].home).toHaveLength(0)
  expect(entries(s)).toEqual(['books'])
})

test("on a phone a Home shortcut to a document dragged to the dock moves there, as any icon does: the document, not its app", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const icon = { kind: 'icon', id: 'd', entry: 'notes', item: { address: 'desktop:notes/doc/42' }, cells: { phone: { x: 0, y: 0, w: 1, h: 1 } } }
  const doc = { skin: {}, dock: docked('chat'), workspaces: [{ id: '1', windows: [], home: [icon] }] }
  await desktop(page, { listed: [notes, chat], doc: doc as unknown as Document })
  const tile = await box(page, '[data-home-icon]'),
    dock = await box(page, '[data-app-dock]')
  await drag(page, { x: tile.x + tile.width / 2, y: tile.y + tile.height / 2 }, { x: dock.x + dock.width - 20, y: dock.y + dock.height / 2 })
  await page.mouse.up()
  await expect.poll(async () => (await saved(page)).dock?.at(-1)?.item?.address).toBe('desktop:notes/doc/42')
  expect((await saved(page)).workspaces[0].home).toHaveLength(0)
})

test('a maximised window moves under a bar a skin makes taller, as the bar is drawn', async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes, { zoomed: true })] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  await storeCall(page, "const s = store.getState(); s.setSkin({ ...s.doc.skin, '--bar-h': '100px' })")
  await expect.poll(async () => (await box(page, '[data-bar] > *')).height).toBeGreaterThan(90)
  const bar = await box(page, '[data-bar] > *')
  await expect.poll(async () => (await box(page, '[data-window-id="a"]')).y).toBeGreaterThanOrEqual(bar.y + bar.height)
})

const halves = { rows: [{ id: 'pa', window: 'a' }] }
const halvesDoc = () => ({
  skin: {},
  workspaces: [{ id: '1', home: [], windows: [win('a', notes), win('b', chat)], arrangement: [halves, { rows: [{ id: 'pb', window: 'b' }] }] }],
})

test('Ctrl+Alt+Shift with an arrow moves the line that way, from the last tile too', async ({ page }) => {
  await desktop(page, { listed: [notes, chat], doc: halvesDoc() as unknown as Document })
  const before = await box(page, '[data-window-id="a"]')
  await page.locator('[data-window-id="b"] header').click()
  await page.keyboard.press('Control+Alt+Shift+ArrowRight')
  await expect.poll(async () => (await box(page, '[data-window-id="a"]')).width).toBeGreaterThan(before.width)
})

test('a tiled window dragged to the top edge, away from the corners, is maximised, not put in the tile under the pointer', async ({ page }) => {
  // Ninety-five's bar is at the bottom, so the windows' area starts at the screen's top edge.
  await desktop(page, { listed: [notes, chat], doc: { ...halvesDoc(), skin: { shell: 'ninetyfive' } } as unknown as Document })
  const view = page.viewportSize()!
  await drag(page, await title(page, 'a'), { x: (view.width * 3) / 4, y: 2 })
  await page.mouse.up()
  const saved = (await state(page)).workspaces[0] as unknown as { windows: { id: string; zoomed?: boolean }[]; arrangement: { rows: { window?: string }[] }[] }
  expect(saved.windows.find((o) => o.id === 'a')!.zoomed).toBe(true)
  expect(saved.arrangement.map((c) => c.rows.map((r) => r.window))).toEqual([['a'], ['b']])
})

test('F3 in a field outside the desktop is the field\'s, not the overview\'s', async ({ page }) => {
  await desktop(page, { listed: [notes] })
  await page.evaluate(() => {
    const field = Object.assign(document.createElement('input'), { id: 'outside' })
    document.body.prepend(field)
    field.focus()
  })
  await page.keyboard.press('F3')
  expect(await page.evaluate(() => (window as unknown as { store: { getState(): { overview: boolean } } }).store.getState().overview)).toBe(false)
})

test('a pinch on the desktop is the browser\'s zoom', async ({ page }) => {
  await desktop(page, { listed: [notes] })
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-desktop]')!).touchAction)).toBe('manipulation')
})

test("a host's own dialog overlay outside the desktop is left as it is while the desktop's picker is dragged from", async ({ page }) => {
  await desktop(page, { listed: [notes] })
  const opacity = await page.evaluate(() => {
    const overlay = Object.assign(document.createElement('div'), {})
    overlay.dataset.slot = 'dialog-overlay'
    const picker = document.createElement('div')
    picker.setAttribute('data-app-picker', '')
    picker.setAttribute('data-dragging', '')
    document.body.append(overlay, picker)
    return getComputedStyle(overlay).opacity
  })
  expect(opacity).toBe('1')
})

test('Escape in the launcher gives the keyboard back to the button that opened it', async ({ page }) => {
  await desktop(page, { listed: [notes] })
  const launcher = page.locator('[data-app-launcher]').first()
  await launcher.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[role=dialog][aria-label=Launcher]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('[role=dialog][aria-label=Launcher]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.hasAttribute('data-app-launcher'))).toBe(true)
})

test('Escape in the phone\'s workspaces dialog gives the keyboard back to its button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await desktop(page, { listed: [notes] })
  const button = page.getByRole('button', { name: 'Workspaces' })
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-workspaces]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-workspaces]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Workspaces')
})

test("the island's Control Center button, pressed with the launcher open, shows the Control Center, and the keyboard reaches it", async ({ page }) => {
  await desktop(page, { listed: [notes], shell: 'island' })
  await page.locator('[data-app-launcher]').first().click()
  await expect(page.locator('[data-island=launcher]')).toHaveCount(1)
  const cc = page.getByRole('button', { name: 'Control Center' })
  await expect(cc).toHaveAttribute('aria-expanded', 'false')
  // Tab, round what the island holds, reaches it.
  let reached = false
  for (let i = 0; i < 8 && !reached; i++) {
    await page.keyboard.press('Tab')
    reached = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Control Center')
  }
  expect(reached).toBe(true)
  await cc.click()
  await expect(page.locator('[data-island=control]')).toHaveCount(1)
  await expect(cc).toHaveAttribute('aria-expanded', 'true')
})

test("a window's menu moves it to another workspace, as a menu's Move to Workspace does", async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }, { id: '2', home: [], windows: [] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  await page.getByRole('button', { name: 'Windows for Notes' }).first().click()
  await page.getByRole('menuitem', { name: /Move to Workspace 2/ }).click()
  await expect.poll(async () => ((await state(page)).workspaces as unknown as { windows: unknown[] }[]).map((w) => w.windows.length)).toEqual([0, 1])
})

test("a floating window is moved and sized from the keyboard, as GNOME's Move and Resize: the arrows, Enter to keep, Escape to undo", async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const saved = async () => ((await state(page)).workspaces[0] as unknown as { windows: { box: { x: number; y: number; w: number; h: number } }[] }).windows[0].box
  const was = await saved()
  await page.getByRole('button', { name: 'Windows for Notes' }).first().click()
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await saved()).x).toBeGreaterThan(was.x)
  const moved = await saved()
  await page.getByRole('button', { name: 'Windows for Notes' }).first().click()
  await page.getByRole('menuitem', { name: 'Resize', exact: true }).click()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  expect(await saved()).toEqual(moved)
})

test('a window moved by the keyboard stays inside the workspace, as one put down by the pointer does', async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes, { box: { x: 0, y: 200, w: 500, h: 400 } })] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const saved = async () => ((await state(page)).workspaces[0] as unknown as { windows: { box: { x: number } }[] }).windows[0].box
  const before = (await page.locator('[data-window]').boundingBox())!
  await page.getByRole('button', { name: 'Windows for Notes' }).first().click()
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click()
  for (let i = 0; i < 32; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  expect((await saved()).x).toBeGreaterThanOrEqual(0)
  expect((await page.locator('[data-window]').boundingBox())!.x).toBe(before.x)
})

test('a window sized by the keyboard stops at the workspace edge, as an edge dragged by the pointer does', async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const saved = async () => ((await state(page)).workspaces[0] as unknown as { windows: { box: { x: number; w: number } }[] }).windows[0].box
  const before = (await page.locator('[data-window]').boundingBox())!
  await page.getByRole('button', { name: 'Windows for Notes' }).first().click()
  await page.getByRole('menuitem', { name: 'Resize', exact: true }).click()
  for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  const after = (await page.locator('[data-window]').boundingBox())!
  expect(after.x).toBe(before.x)
  expect((await saved()).x + (await saved()).w).toBeLessThanOrEqual(1400)
})

// A host's field, outside the desktop, counting the keys that reach it unhandled.
const hostField = (page: Page) =>
  page.evaluate(() => {
    const input = Object.assign(document.createElement('input'), { id: 'host-field' })
    input.addEventListener('keydown', (e) => {
      if (!e.defaultPrevented) input.dataset.keys = `${input.dataset.keys ?? ''}${e.key} `
    })
    document.body.append(input)
  })

test("keyboard Move ends when the window loses focus: the arrows and Enter are the field's that has it", async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  await hostField(page)
  const saved = async () => ((await state(page)).workspaces[0] as unknown as { windows: { box: object }[] }).windows[0].box
  const was = await saved()
  const menu = page.getByRole('button', { name: 'Windows for Notes' }).first()
  await menu.click()
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click()
  // The menu, closed, gives the focus back to its button: then the field takes it.
  await expect(menu).toBeFocused()
  await page.locator('#host-field').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('#host-field')).toHaveAttribute('data-keys', 'ArrowRight Enter ')
  expect(await saved()).toEqual(was)
})

test('keyboard Move ended by the overview taking the focus leaves the window in its overview place', async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const saved = async () => ((await state(page)).workspaces[0] as unknown as { windows: { box: object }[] }).windows[0].box
  const was = await saved()
  const menu = page.getByRole('button', { name: 'Windows for Notes' }).first()
  await menu.click()
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click()
  await expect(menu).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('F3')
  await expect.poll(() => page.evaluate(() => document.activeElement?.hasAttribute('data-front-tile'))).toBe(true)
  await page.waitForTimeout(200)
  const tile = (await page.locator('[data-front-tile]').boundingBox())!,
    drawn = (await page.locator('[data-window]').boundingBox())!
  expect([Math.round(drawn.x), Math.round(drawn.y)]).toEqual([Math.round(tile.x), Math.round(tile.y)])
  expect(await saved()).toEqual(was)
})

test('keyboard Move ends when its workspace stops being shown', async ({ page }) => {
  const doc = { skin: {}, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }, { id: '2', home: [], windows: [] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const saved = async () => ((await state(page)).workspaces[0] as unknown as { windows: { box: object }[] }).windows[0].box
  const was = await saved()
  const menu = page.getByRole('button', { name: 'Windows for Notes' }).first()
  await menu.click()
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click()
  await expect(menu).toBeFocused()
  await storeCall(page, 'store.getState().show(1)')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  expect(await saved()).toEqual(was)
})

test('Tab from the island at rest goes on into the rest of the desktop: only the grown island keeps the keyboard', async ({ page }) => {
  await desktop(page, { listed: [notes], shell: 'island' })
  await page.locator('[data-island] [aria-label="Control Center"]').first().focus()
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-island]'))).toBe(false)
})

test("Escape in the island's launcher gives the keyboard back to the dock's launcher button that opened it", async ({ page }) => {
  await desktop(page, { listed: [notes], shell: 'island' })
  const dock = page.locator('[data-app-launcher]:not([data-island] *)').first()
  await dock.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-island=launcher]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-island=launcher]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-island]'))).toBe(false)
  await expect(dock).toBeFocused()
})

test("Escape in the island's launcher gives the keyboard back to the island's own launcher button that opened it", async ({ page }) => {
  await desktop(page, { listed: [notes], shell: 'island' })
  await page.locator('[data-island] [data-app-launcher]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-island=launcher]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-island=launcher]')).toHaveCount(0)
  await expect(page.locator('[data-island] [data-app-launcher]')).toBeFocused()
})

test("Escape from the island's Control Center gives the keyboard back to its button after a sheet launcher was opened from the island", async ({ page }) => {
  const isle = { ...classic, name: 'isle', layout: { ...classic.layout, bar: 'island', launcher: 'sheet' } }
  await desktop(page, { listed: [notes], doc: { skin: { shell: isle.name }, shells: [isle], workspaces: [{ id: '1', windows: [], home: [] }] } as unknown as Document })
  await page.locator('[data-island] [data-app-launcher]').click()
  await expect(page.locator('[data-launcher=sheet]')).toHaveCount(1)
  // Closed by picking an app in it (cmdk's Enter), not by Escape, which in the first frames after it opens can reach the
  // island's Radix layer before the sheet's has settled (#72).
  await expect(page.locator('[data-launcher=sheet] input')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-launcher=sheet]')).toHaveCount(0)
  await page.locator('[data-island] [aria-label="Control Center"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-island=control]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-island=control]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Control Center')
})

test("the island's tucked dock stays out of sight when a skin makes its tiles larger", async ({ page }) => {
  const doc = { skin: { shell: 'island', '--tile': '48px' }, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const dock = page.locator('nav[aria-label=Dock] > div')
  await expect(page.locator('nav[aria-label=Dock]')).toHaveAttribute('data-risen', 'false')
  const bottom = page.viewportSize()!.height
  await expect.poll(async () => (await dock.boundingBox())!.y).toBeGreaterThanOrEqual(bottom)
  await storeCall(page, "const s = store.getState(); s.setSkin({ ...s.doc.skin, '--tile': '96px' })")
  await expect.poll(async () => (await dock.boundingBox())!.height).toBeGreaterThan(96)
  await page.waitForTimeout(200)
  expect((await dock.boundingBox())!.y).toBeGreaterThanOrEqual(bottom)
})

test("the island's tucked dock stays out of sight when a skin raises it from the edge", async ({ page }) => {
  const doc = { skin: { shell: 'island', '--dock-inset': '48px', '--dock-pad': '32px' }, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  await expect(page.locator('nav[aria-label=Dock]')).toHaveAttribute('data-risen', 'false')
  await page.waitForTimeout(400)
  expect((await page.locator('nav[aria-label=Dock] > div').boundingBox())!.y).toBeGreaterThanOrEqual(page.viewportSize()!.height)
})

test("the overview places its windows below the workspaces' strip after a skin makes the bar taller", async ({ page }) => {
  const doc = { skin: { '--bar-h': '40px' }, workspaces: [{ id: '1', home: [], windows: [win('a', notes)] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const overview = (on: boolean) => storeCall(page, `store.getState().setOverview(${on})`)
  await overview(true)
  await expect(page.locator('[data-tile]')).toHaveCount(1)
  await overview(false)
  await storeCall(page, "const s = store.getState(); s.setSkin({ ...s.doc.skin, '--bar-h': '140px' })")
  await expect.poll(async () => (await box(page, '[data-bar] > *')).height).toBeGreaterThan(130)
  await overview(true)
  const strip = await box(page, '[data-workspace-picture]')
  await expect.poll(async () => (await box(page, '[data-tile]')).y).toBeGreaterThan(strip.y + strip.height)
})

test("Cairn's dock and open launcher move down with a bar a skin makes taller", async ({ page }) => {
  await desktop(page, { listed: [notes], shell: 'cairn' })
  await page.locator('[data-app-launcher]').first().click()
  await expect(page.locator('[data-launcher]')).toHaveCount(1)
  await storeCall(page, "const s = store.getState(); s.setSkin({ ...s.doc.skin, '--bar-h': '100px' })")
  await expect.poll(async () => (await box(page, '[data-bar] > *')).height).toBeGreaterThan(90)
  const bar = await box(page, '[data-bar] > *')
  await expect.poll(async () => (await box(page, '[data-launcher]')).y).toBeGreaterThanOrEqual(bar.y + bar.height)
  await expect.poll(async () => (await box(page, '[data-app-dock]')).y).toBeGreaterThanOrEqual(bar.y + bar.height)
})

test("Edit Home's toolbar moves down with a bar a skin makes taller", async ({ page }) => {
  await desktop(page, { listed: [notes] })
  await storeCall(page, 'store.getState().setEditing(true)')
  await expect(page.getByRole('toolbar', { name: 'Edit Home' })).toBeVisible()
  await storeCall(page, "const s = store.getState(); s.setSkin({ ...s.doc.skin, '--bar-h': '140px' })")
  await expect.poll(async () => (await box(page, '[data-bar] > *')).height).toBeGreaterThan(130)
  const bar = await box(page, '[data-bar] > *')
  await expect.poll(async () => (await page.getByRole('toolbar', { name: 'Edit Home' }).boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height)
})

// Whether a key pressed on what has the focus was left to the page: not cancelled by the desktop.
const keyLeft = (page: Page, key: string) =>
  page.evaluate(
    (key) =>
      new Promise<boolean>((done) => {
        addEventListener('keydown', (e) => done(!e.defaultPrevented), { once: true })
        ;(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      }),
    key,
  )

test('F3 with nothing focused is the host page\'s: the desktop neither takes it nor opens the overview', async ({ page }) => {
  await desktop(page, { listed: [notes] })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  expect(await keyLeft(page, 'F3')).toBe(true)
  expect(await storeCall(page, 'return store.getState().overview')).toBe(false)
})

test("F3 on the phone, which has no overview, is left to the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await desktop(page, { listed: [notes] })
  await page.getByRole('button', { name: 'Workspaces' }).focus()
  expect(await keyLeft(page, 'F3')).toBe(true)
})

test('a window given back while it goes is drawn whole again', async ({ page }) => {
  const open = { id: 'n1', item: { address: notes.address }, entry: notes.id, minimised: false, box: { x: 80, y: 80, w: 500, h: 360 } }
  await desktop(page, { listed: [notes], doc: { skin: {}, workspaces: [{ id: '1', windows: [open], home: [], order: ['n1'] }] } })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // The host's list emptied and given back within the window's way out.
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const s = (window as unknown as { store: { getState(): { listed: unknown[]; setListed(l: unknown[]): void } } }).store
        const was = s.getState().listed
        s.getState().setListed([])
        setTimeout(() => {
          s.getState().setListed(was)
          done()
        }, 50)
      }),
  )
  await page.waitForTimeout(600)
  const win = page.locator('[data-window-id=n1]')
  await expect(win).toBeVisible()
  expect(await win.evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
})

test('a link dragged from Home stands in the dock, and dragged out of it goes back to Home', async ({ page }) => {
  const link = { kind: 'icon', id: 'l', item: { address: 'https://link.test/', name: 'Link' }, cells: { desktop: { x: 2, y: 1, w: 1, h: 1 } } }
  const doc = { skin: {}, dock: docked('notes'), workspaces: [{ id: '1', windows: [], home: [link] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const middle = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
  const home = middle(await box(page, '[data-home-icon]')),
    dock = await box(page, '[data-app-dock]')
  await drag(page, home, { x: dock.x + dock.width - 8, y: dock.y + dock.height / 2 })
  await page.mouse.up()
  await expect.poll(async () => (await saved(page)).dock?.map((i) => i.entry ?? i.item?.address)).toEqual(['notes', 'https://link.test/'])
  expect((await saved(page)).workspaces[0].home).toHaveLength(0)
  await expect(page.getByRole('button', { name: 'Link', exact: true })).toBeVisible()
  await drag(page, middle(await box(page, '[data-app-dock] [aria-label="Link"]')), home)
  await page.mouse.up()
  await expect.poll(async () => (await saved(page)).workspaces[0].home).toHaveLength(1)
  expect(entries(await saved(page))).toEqual(['notes'])
})

test('a file dragged is drawn as its icon is, under its own name and not its app\'s', async ({ page }) => {
  const file = { kind: 'icon', id: 'f', entry: 'notes', item: { address: 'desktop:notes/plan', name: 'Plan' }, cells: { desktop: { x: 2, y: 1, w: 1, h: 1 } } }
  const doc = { skin: {}, workspaces: [{ id: '1', windows: [], home: [file] }] }
  await desktop(page, { listed: [notes], doc: doc as unknown as Document })
  const b = await box(page, '[data-home-icon]')
  await drag(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, { x: b.x + 200, y: b.y + 150 })
  await expect(page.locator('[data-app-drag]')).toHaveText('P')
  await page.mouse.up()
})
