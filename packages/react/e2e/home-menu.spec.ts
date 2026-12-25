// The menu of Home itself, where nothing is.
import { expect, test, type Page } from '@playwright/test'

const listed = [{ id: 'notes', name: 'Notes', address: 'desktop:notes' }]
const doc = {
  skin: { shell: 'classic' },
  dock: [],
  workspaces: [{ id: '1', windows: [], home: [{ kind: 'icon', id: 'n', entry: 'notes', cells: { desktop: { x: 0, y: 0, w: 1, h: 1 } } }] }],
}
async function start(page: Page, more = {}) {
  await page.addInitScript((given) => Object.assign(window, { __desktop: given }), { listed, doc, ...more })
  await page.goto('/')
  await page.locator('[data-icon-id=n]').waitFor()
}
type Saved = { skin: { wallpaper?: string }; workspaces: { home: { kind: string }[] }[] }
const saved = (page: Page) =>
  page.evaluate(() => (window as unknown as { store: { getState(): { doc: unknown; shown: number } } }).store.getState()).then((s) => s as unknown as { doc: Saved; shown: number })
const item = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })
const ask = (page: Page) => page.mouse.click(700, 400, { button: 'right' })

test('a right click where nothing is gives the menu there, and on an icon its own', async ({ page }) => {
  await start(page)
  await ask(page)
  await expect(page.getByRole('menuitem')).toHaveText(['Add card', 'Edit desktop', 'Change wallpaper', 'New workspace'])
  const at = (await page.getByRole('menu').boundingBox())!
  expect(Math.abs(at.x - 700)).toBeLessThan(4)
  expect(Math.abs(at.y - 402)).toBeLessThan(4)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.locator('[data-icon-id=n]').click({ button: 'right' })
  await expect(item(page, 'Remove from Home')).toBeVisible()
  await expect(item(page, 'New workspace')).toHaveCount(0)
})

test('asked for at the edge of the screen, it stands clear of it', async ({ page }) => {
  await start(page)
  await page.mouse.click(1390, 600, { button: 'right' })
  await expect.poll(async () => { const b = (await page.getByRole('menu').boundingBox())!; return Math.round(b.x + b.width) }).toBeLessThanOrEqual(1392)
})

test('a card is added from it', async ({ page }) => {
  await start(page)
  await ask(page)
  await item(page, 'Add card').click()
  await page.getByRole('button', { name: 'Add Notes card' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await saved(page)).doc.workspaces[0].home.map((t) => t.kind)).toEqual(['icon', 'card'])
})

test('a card saved with no entry is the one offered, so it is not offered again', async ({ page }) => {
  const [ws] = doc.workspaces
  await start(page, { doc: { ...doc, workspaces: [{ ...ws, home: [...ws.home, { kind: 'card', id: 'c', item: { address: 'desktop:notes' } }] }] } })
  await ask(page)
  await item(page, 'Add card').click()
  await expect(page.getByRole('button', { name: 'Add Notes card' })).toBeDisabled()
})

test('the wallpaper is changed from it, which stays to try another', async ({ page }) => {
  await start(page)
  await ask(page)
  await item(page, 'Change wallpaper').click()
  const offered = page.getByRole('menuitemradio')
  await offered.nth(1).click()
  const first = (await saved(page)).doc.skin.wallpaper
  await expect(offered.nth(1)).toHaveAttribute('aria-checked', 'true')
  await offered.nth(2).click()
  const second = (await saved(page)).doc.skin.wallpaper
  expect(first).toBeTruthy()
  expect(second).not.toBe(first)
})

test('it makes a workspace and shows it, and sets the desktop to be edited', async ({ page }) => {
  await start(page)
  await ask(page)
  await item(page, 'New workspace').click()
  await expect.poll(async () => (await saved(page)).shown).toBe(1)
  expect((await saved(page)).doc.workspaces).toHaveLength(2)
  await ask(page)
  await item(page, 'Edit desktop').click()
  await expect(page.locator('.home-edit-controls')).toBeVisible()
})

test('the keyboard asks for it with nothing in focus', async ({ page }) => {
  await start(page)
  await page.keyboard.press('Shift+F10')
  await expect(item(page, 'Add card')).toBeVisible()
})

test("a window over Home keeps its own right click, and a host's own menu or none is kept to", async ({ page, context }) => {
  await start(page, { parts: 'own' })
  await ask(page)
  await expect(page.getByRole('menuitem').last()).toHaveText('Refresh')
  await page.keyboard.press('Escape')
  await page.locator('[data-icon-id=n]').click()
  await page.locator('[data-pane]').click({ button: 'right' })
  await expect(page.getByRole('menu')).toHaveCount(0)
  const none = await context.newPage()
  await start(none, { parts: 'none' })
  await ask(none)
  await expect(none.getByRole('menu')).toHaveCount(0)
})
