// Folders as they are used: made by dropping one icon on another, on Home, in the dock and by touch; opened, renamed,
// ordered and taken out of; and the parts a host may give.
import { expect, test, type Page } from '@playwright/test'

const names = ['Notes', 'Chat', 'Books', 'Goals']
const listed = names.map((name) => ({ id: name.toLowerCase(), name, address: `desktop:${name.toLowerCase()}` }))
const icon = (entry: string, x?: number, y = 1) => ({
  kind: 'icon',
  id: entry,
  entry,
  ...(x !== undefined && { cells: { desktop: { x, y, w: 1, h: 1 }, phone: { x, y, w: 1, h: 1 } } }),
})
const folder = (items: string[], x?: number) => ({ ...icon('f', x), entry: undefined, kind: 'folder', name: 'Work', icons: items.map((i) => icon(i)) })
type Thing = { kind: string; id: string; entry?: string; name?: string; icons?: { entry: string }[]; cells?: { desktop?: { x: number; y: number } } }
type Doc = { dock?: Thing[]; workspaces: { home: Thing[]; windows: { entry?: string }[] }[] }

async function desktop(page: Page, home: object[], dock: object[] = [], more: object = {}) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const doc = { skin: {}, dock, workspaces: [{ id: '1', windows: [], home }, { id: '2', windows: [], home: [] }] }
  await page.addInitScript((given) => Object.assign(window, { __desktop: given }), { listed, doc, ...more })
  await page.goto('/')
  await page.locator('[data-desktop]').waitFor()
}
const saved = (page: Page) => page.evaluate(() => (window as unknown as { store: { getState(): { doc: Doc } } }).store.getState().doc)
const at = (page: Page, id: string, source = 'home') => page.locator(`[data-icon-id="${id}"][data-app-source=${source}]`)
const tile = async (page: Page, id: string, source = 'home') => {
  const b = (await at(page, id, source).locator('[data-tile], .app-tile').first().boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
async function drag(page: Page, from: { x: number; y: number }, ...to: { x: number; y: number }[]) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y + 12, { steps: 2 })
  for (const p of to) await page.mouse.move(p.x, p.y, { steps: 6 })
}
const status = (page: Page) => page.getByRole('status').filter({ hasText: /./ }).first()
const panel = (page: Page) => page.locator('[data-folder-panel]')
const inside = async (page: Page) => (await saved(page)).workspaces[0].home.find((t) => t.kind === 'folder')?.icons?.map((i) => i.entry)

test('an icon dropped on another makes a folder there, named and ringed as it is about to; the next goes in it', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 2), icon('books', 4)])
  await drag(page, await tile(page, 'notes'), await tile(page, 'chat'))
  await expect(page.locator('[data-app-drop][data-group]')).toBeVisible()
  await page.mouse.up()
  await expect(status(page)).toHaveText('Notes grouped with Chat')
  const [made] = (await saved(page)).workspaces[0].home.filter((t) => t.kind === 'folder')
  expect([made.name, made.icons?.map((i) => i.entry), made.cells?.desktop]).toEqual(['Folder', ['chat', 'notes'], { x: 2, y: 1, w: 1, h: 1 }])
  await drag(page, await tile(page, 'books'), await tile(page, made.id))
  await page.mouse.up()
  await expect(status(page)).toHaveText('Books added to Folder')
  expect(await inside(page)).toEqual(['chat', 'notes', 'books'])
})

test('dropped by the corner of a cell, an icon takes the cell and makes no folder', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 2)])
  const b = (await at(page, 'chat').boundingBox())!
  await drag(page, await tile(page, 'notes'), { x: b.x + 3, y: b.y + b.height - 3 })
  await expect(page.locator('[data-app-drop]:not([data-group])')).toBeVisible()
  await page.mouse.up()
  const home = (await saved(page)).workspaces[0].home
  expect(home.map((t) => t.kind)).toEqual(['icon', 'icon'])
  expect(home.find((t) => t.id === 'notes')!.cells!.desktop).toMatchObject({ x: 2, y: 1 })
})

test('a folder opens at its icon, is renamed there, closes by Escape and by a press outside, and gives focus back', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)])
  await at(page, 'f').click()
  await expect(panel(page)).toBeVisible()
  await expect(at(page, 'notes', 'folder')).toBeFocused()
  await page.getByLabel('Folder name').fill('Reading')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(at(page, 'f')).toBeFocused()
  await expect(at(page, 'f')).toHaveAttribute('aria-label', 'Reading, folder')
  await page.keyboard.press('Enter')
  await page.getByLabel('Folder name').fill('')
  await page.mouse.click(900, 600)
  await expect(panel(page)).toHaveCount(0)
  expect((await saved(page)).workspaces[0].home[0].name).toBe('Reading')
})

test("a folder's name cleared a letter at a time stays, and one typed is kept when Escape closes the folder", async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)])
  const name = async () => (await saved(page)).workspaces[0].home[0].name
  await at(page, 'f').click()
  await page.getByLabel('Folder name').focus()
  await page.keyboard.press('End')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace')
  await expect(page.getByLabel('Folder name')).toHaveValue('')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Folder name')).toHaveValue('Work')
  expect(await name()).toBe('Work')
  await page.getByLabel('Folder name').fill('Reading')
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  expect(await name()).toBe('Reading')
})

test('an icon in a folder opens its app and closes the folder', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)])
  await at(page, 'f').click()
  await at(page, 'chat', 'folder').click()
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('[data-window] [data-pane="desktop:chat"]')).toBeVisible()
})

test('in a folder icons take another order, and it stays open', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat', 'books'], 2)])
  await at(page, 'f').click()
  const first = (await at(page, 'notes', 'folder').boundingBox())!
  await drag(page, await tile(page, 'books', 'folder'), { x: first.x + 6, y: first.y + 20 })
  await page.mouse.up()
  expect(await inside(page)).toEqual(['books', 'notes', 'chat'])
  await expect(panel(page)).toBeVisible()
})

test('held outside its folder, an icon is dragged on over Home; the one left is an icon again, where the folder was', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)])
  await at(page, 'f').click()
  await drag(page, await tile(page, 'notes', 'folder'), { x: 900, y: 500 })
  await expect(panel(page)).toBeHidden()
  await expect(page.locator('[data-app-drop]')).toBeVisible()
  await page.mouse.up()
  await expect(panel(page)).toHaveCount(0)
  const home = (await saved(page)).workspaces[0].home
  expect(home.map((t) => [t.kind, t.entry])).toEqual([['icon', 'chat'], ['icon', 'notes']])
  expect(home[0].cells!.desktop).toMatchObject({ x: 2, y: 1 })
  expect(home[1].cells!.desktop!.x).toBeGreaterThan(4)
})

test('let go beside its folder at once, an icon stays in it', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)])
  await at(page, 'f').click()
  await drag(page, await tile(page, 'notes', 'folder'), { x: 900, y: 500 })
  await page.mouse.up()
  await expect(status(page)).toHaveText('Move cancelled')
  expect(await inside(page)).toEqual(['notes', 'chat'])
})

test("the dock's icons make a folder in the dock, which opens over it; between two they only move", async ({ page }) => {
  await desktop(page, [], [icon('notes'), icon('chat'), icon('books')])
  await drag(page, await tile(page, 'books', 'dock'), await tile(page, 'notes', 'dock'))
  await expect(page.locator('[data-app-drop][data-group]')).toBeVisible()
  await page.mouse.up()
  const [made, chat] = (await saved(page)).dock!
  expect([made.kind, made.icons?.map((i) => i.entry), chat.id]).toEqual(['folder', ['notes', 'books'], 'chat'])
  const label = () => at(page, made.id, 'dock').evaluate((e) => [getComputedStyle(e, '::after').content, getComputedStyle(e, '::after').display])
  await at(page, made.id, 'dock').hover()
  expect(await label()).toEqual(['"Folder"', 'block'])
  await at(page, made.id, 'dock').click()
  expect((await label())[1]).toBe('none')
  const p = (await panel(page).boundingBox())!,
    d = (await page.locator('[data-app-dock]').boundingBox())!
  expect(p.y + p.height).toBeLessThanOrEqual(d.y)
})

test("an app's icon dragged from Home onto the dock's is in the dock's folder and on Home still", async ({ page }) => {
  await desktop(page, [icon('goals', 1)], [icon('notes'), icon('chat')])
  await drag(page, await tile(page, 'goals'), await tile(page, 'chat', 'dock'))
  await page.mouse.up()
  const doc = await saved(page)
  expect(doc.workspaces[0].home.map((t) => t.id)).toEqual(['goals'])
  expect(doc.dock!.map((t) => t.icons?.map((i) => i.entry) ?? t.id)).toEqual(['notes', ['chat', 'goals']])
})

test('a folder is moved whole, to the dock and to another page', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)], [icon('books')])
  const d = (await page.locator('[data-app-dock]').boundingBox())!
  await drag(page, await tile(page, 'f'), { x: d.x + d.width - 2, y: d.y + d.height / 2 })
  await page.mouse.up()
  expect((await saved(page)).dock!.map((t) => t.id)).toEqual(['books', 'f'])
  await drag(page, await tile(page, 'f', 'dock'), { x: 1439, y: 300 })
  await expect.poll(() => page.evaluate(() => (window as unknown as { store: { getState(): { shown: number } } }).store.getState().shown)).toBe(1)
  await page.mouse.move(700, 300, { steps: 3 })
  await page.mouse.up()
  const doc = await saved(page)
  expect([doc.dock!.map((t) => t.id), doc.workspaces[1].home.map((t) => t.id)]).toEqual([['books'], ['f']])
})

test('all of it by the menus: group, open to rename, take out, ungroup', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 2), icon('books', 4)])
  const pick = (name: string) => page.getByRole('menuitem', { name, exact: true }).click()
  await at(page, 'notes').click({ button: 'right' })
  await pick('Group with')
  await pick('Chat')
  const id = (await saved(page)).workspaces[0].home.find((t) => t.kind === 'folder')!.id
  await at(page, 'books').click({ button: 'right' })
  await pick('Group with')
  await pick('Folder')
  expect(await inside(page)).toEqual(['chat', 'notes', 'books'])
  await at(page, id).click({ button: 'right' })
  await pick('Rename')
  await expect(page.getByLabel('Folder name')).toBeFocused()
  await page.keyboard.type('Work')
  await at(page, 'books', 'folder').click({ button: 'right' })
  await pick('Remove from folder')
  expect(await inside(page)).toEqual(['chat', 'notes'])
  await page.keyboard.press('Escape')
  await at(page, id).click({ button: 'right' })
  await pick('Ungroup')
  await expect(status(page)).toHaveText('Work ungrouped')
  expect((await saved(page)).workspaces[0].home.map((t) => t.kind)).toEqual(['icon', 'icon', 'icon'])
})

test("after Rename, an icon's menu closed gives the focus back to that icon, and to the first where it is gone", async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat', 'books'], 2)])
  await at(page, 'f').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await expect(page.getByLabel('Folder name')).toBeFocused()
  await at(page, 'chat', 'folder').click({ button: 'right' })
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-icon-menu]')).toHaveCount(0)
  await expect(at(page, 'chat', 'folder')).toBeFocused()
  await at(page, 'chat', 'folder').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove from folder' }).click()
  await expect(page.locator('[data-icon-menu]')).toHaveCount(0)
  await expect(at(page, 'notes', 'folder')).toBeFocused()
})

test('a link of no app has a menu too', async ({ page }) => {
  await desktop(page, [{ kind: 'icon', id: 'l', item: { address: 'https://link.test/', name: 'Link' } }], [icon('notes')])
  await at(page, 'l').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove from Home' }).click()
  expect((await saved(page)).workspaces[0].home).toEqual([])
})

test("a link to an app's own address under its own name is not the app: neither's menu nor drag takes it for the other", async ({ page }) => {
  const mine = { kind: 'icon', id: 'm', entry: 'notes', item: { address: 'desktop:notes', name: 'Mine' }, cells: { desktop: { x: 2, y: 1, w: 1, h: 1 } } }
  const names = (things: Thing[] = []) => things.map((t) => (t as { item?: { name?: string } }).item?.name ?? t.entry)
  const pick = (name: string) => page.getByRole('menuitem', { name, exact: true }).click()
  await desktop(page, [mine], [icon('notes')])
  // The app's menu adds the app, and takes that away again, not the link.
  await at(page, 'notes', 'dock').click({ button: 'right' })
  await pick('Add to Home')
  expect(names((await saved(page)).workspaces[0].home)).toEqual(['Mine', 'notes'])
  await at(page, 'notes', 'dock').click({ button: 'right' })
  await pick('Remove from Home')
  expect(names((await saved(page)).workspaces[0].home)).toEqual(['Mine'])
  // The link's menu puts the link in the dock, under its name.
  await at(page, 'm').click({ button: 'right' })
  await pick('Add to Dock')
  expect(names((await saved(page)).dock)).toEqual(['notes', 'Mine'])
  await at(page, 'm').click({ button: 'right' })
  await pick('Remove from Dock')
  expect(names((await saved(page)).dock)).toEqual(['notes'])
  // So does a drag of it.
  const dock = (await page.locator('[data-app-dock]').boundingBox())!
  await drag(page, await tile(page, 'm'), { x: dock.x + dock.width - 2, y: dock.y + dock.height / 2 })
  await page.mouse.up()
  await expect.poll(async () => names((await saved(page)).dock).sort()).toEqual(['Mine', 'notes'])
})

test('in edit mode a folder still opens, its icons open nothing, and its button takes it apart', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)])
  await page.evaluate(() => (window as unknown as { store: { getState(): { setEditing(v: boolean): void } } }).store.getState().setEditing(true))
  await at(page, 'f').click()
  await at(page, 'chat', 'folder').click()
  await expect(panel(page)).toBeVisible()
  expect((await saved(page)).workspaces[0].windows).toEqual([])
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Ungroup Work' }).click()
  expect((await saved(page)).workspaces[0].home.map((t) => t.entry)).toEqual(['notes', 'chat'])
})

test("a host's own tile, panel and menu are drawn in place of the library's", async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)], [], { parts: 'own' })
  await expect(at(page, 'f').locator('[data-own-tile]')).toHaveText('2')
  await at(page, 'f').click()
  await expect(page.locator('[data-folder-panel] [data-own-folder]')).toBeVisible()
  await page.keyboard.press('Escape')
  await at(page, 'f').click({ button: 'right' })
  await expect(page.getByRole('menuitem')).toHaveText(['Open', 'Rename', 'Ungroup', 'Share'])
})

test('where the host has no folders none is made, and one saved is its icons', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2), icon('books', 5)], [], { parts: 'none' })
  await expect(page.locator('[data-folder]')).toHaveCount(0)
  await expect(page.locator('[data-home-icon]')).toHaveCount(3)
  await drag(page, await tile(page, 'books'), await tile(page, 'notes'))
  await expect(page.locator('[data-app-drop][data-group]')).toHaveCount(0)
  await page.mouse.up()
  expect((await saved(page)).workspaces[0].home.filter((t) => t.kind === 'folder')).toHaveLength(1)
})

test.describe('by touch, on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const touch = async (page: Page) => {
    const cdp = await page.context().newCDPSession(page)
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] })
    return async (from: { x: number; y: number }, where: () => Promise<{ x: number; y: number }>, hold = 0) => {
      await send('touchStart', from)
      await page.waitForTimeout(520)
      // Taken up, edit mode begins and its controls move the page: where to is read then.
      await send('touchMove', { x: from.x + 12, y: from.y + 12 })
      await page.locator('[data-app-drag]').waitFor({ state: 'attached' })
      const to = await where()
      for (let i = 1; i <= 8; i++) await send('touchMove', { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 })
      await page.waitForTimeout(hold)
      await send('touchEnd')
    }
  }
  test('a folder is made, opened in the middle of the screen, and taken out of', async ({ page }) => {
    await desktop(page, [icon('notes', 0), icon('chat', 2)], [icon('books')])
    const move = await touch(page)
    await move(await tile(page, 'notes'), () => tile(page, 'chat'))
    await expect(status(page)).toHaveText('Notes grouped with Chat')
    const id = (await saved(page)).workspaces[0].home[0].id
    await page.evaluate(() => (window as unknown as { store: { getState(): { setEditing(v: boolean): void } } }).store.getState().setEditing(false))
    await at(page, id).tap()
    const b = (await panel(page).boundingBox())!
    expect(Math.abs(b.x + b.width / 2 - 195)).toBeLessThan(2)
    await move(await tile(page, 'notes', 'folder'), async () => ({ x: 60, y: 640 }), 600)
    await expect(panel(page)).toHaveCount(0)
    expect((await saved(page)).workspaces[0].home.map((t) => t.entry)).toEqual(['chat', 'notes'])
  })
  test('the first icon of a folder with no place saved here is put where it is dropped, and the one left where the folder was', async ({ page }) => {
    await desktop(page, [{ ...folder(['notes', 'chat']), cells: { desktop: { x: 2, y: 1, w: 1, h: 1 } } }])
    const was = await tile(page, 'f')
    await at(page, 'f').tap()
    await expect(panel(page)).toBeVisible()
    const move = await touch(page)
    await move(await tile(page, 'notes', 'folder'), async () => ({ x: 300, y: 640 }), 600)
    await expect(status(page)).toHaveText('Notes placed')
    await page.evaluate(() => (window as unknown as { store: { getState(): { setEditing(v: boolean): void } } }).store.getState().setEditing(false))
    const [left, put] = [await tile(page, 'chat'), await tile(page, 'notes')]
    expect(Math.hypot(left.x - was.x, left.y - was.y)).toBeLessThan(3)
    expect(put.x).toBeGreaterThan(was.x + 60)
    expect(put.y).toBeGreaterThan(was.y + 100)
  })
  test('an app opened from a folder is shown full screen', async ({ page }) => {
    await desktop(page, [folder(['notes', 'chat'], 1)])
    await at(page, 'f').tap()
    await at(page, 'chat', 'folder').tap()
    await expect(page.locator('[data-full][data-active] [data-pane="desktop:chat"]')).toBeVisible()
  })
})

test('where the host draws no folders, an icon of a saved one is put where it is dropped', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat', 'books'], 2)], [], { parts: 'none' })
  const from = await tile(page, 'notes')
  await drag(page, from, { x: from.x + 400, y: from.y + 260 })
  await page.mouse.up()
  await expect(status(page)).toHaveText('Notes placed')
  const now = await tile(page, 'notes')
  expect(Math.hypot(now.x - from.x - 400, now.y - from.y - 260)).toBeLessThan(90)
  expect(await inside(page)).toEqual(['chat', 'books'])
})

test('a name being typed is kept when the page closes; one left empty is the one it had', async ({ page }) => {
  await desktop(page, [folder(['notes', 'chat'], 2)])
  const name = () => page.evaluate(() => (window as unknown as { store: { getState(): { doc: { workspaces: { home: { name?: string }[] }[] } } } }).store.getState().doc.workspaces[0].home[0].name)
  await page.locator('[data-folder]').click()
  const field = page.getByLabel('Folder name')
  await field.fill('Reading')
  expect(await name()).toBe('Reading')
  await field.press('Enter')
  await field.focus()
  await page.keyboard.press('End')
  for (let i = 0; i < 'Reading'.length; i++) await page.keyboard.press('Backspace')
  await expect(field).toHaveValue('')
  // Already, as the page may close now.
  expect(await name()).toBe('Reading')
  await page.keyboard.press('Escape')
  await expect.poll(name).toBe('Reading')
})

test('an app dropped on its own other icon makes no folder of the two', async ({ page }) => {
  await desktop(page, [icon('notes', 2)], [{ ...icon('notes'), id: 'docked' }])
  await drag(page, await tile(page, 'docked', 'dock'), await tile(page, 'notes'))
  await page.mouse.up()
  const doc = await saved(page)
  expect([doc.dock!.map((t) => t.kind), doc.workspaces[0].home.map((t) => t.kind)]).toEqual([['icon'], ['icon']])
})
