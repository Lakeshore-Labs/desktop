// What waits in an app, on its icon wherever it stands.
import { expect, test, type Page } from '@playwright/test'

const app = (id: string, more = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), address: `desktop:${id}`, ...more })
const listed = [app('notes', { shortcuts: [{ id: 'new', name: 'New note', address: 'desktop:notes?new' }] }), app('chat'), app('mail')]
const at = (x: number) => ({ cells: { desktop: { x, y: 0, w: 1, h: 1 }, phone: { x, y: 0, w: 1, h: 1 } } })
const icon = (id: string, entry: string, more = {}) => ({ kind: 'icon', id, entry, ...more })
const doc = {
  skin: { shell: 'classic' },
  dock: [icon('d', 'notes')],
  workspaces: [{ id: '1', windows: [], home: [
    icon('n', 'notes', at(0)),
    icon('s', 'notes', { shortcut: 'new', ...at(1) }),
    { kind: 'folder', id: 'f', name: 'Talk', icons: [icon('fc', 'chat'), icon('fm', 'mail'), icon('fc2', 'chat')], ...at(2) },
  ] }],
}
async function start(page: Page) {
  await page.addInitScript((given) => Object.assign(window, { __desktop: given }), { listed, doc })
  await page.goto('/')
  await page.locator('[data-icon-id=n]').waitFor()
}
const set = (page: Page, entry: string, badge?: number | true) =>
  page.evaluate(([e, b]) => (window as unknown as { store: { getState(): { setBadge(e: string, b?: number | true): void } } }).store.getState().setBadge(e as string, b as number | true), [entry, badge] as const)
const on = (page: Page, id: string) => page.locator(`[data-icon-id=${id}] .app-badge`)

test("an app's badge is on its icons and in the launcher, not on its shortcut, and is said after its name", async ({ page }) => {
  await start(page)
  await expect(page.locator('.app-badge')).toHaveCount(0)
  await set(page, 'notes', 120)
  await expect(on(page, 'n')).toHaveText('99+')
  await expect(on(page, 'd')).toHaveText('99+')
  await expect(on(page, 's')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open Notes, 120 notifications' })).toBeVisible()
  await page.locator('[data-app-launcher]').click()
  await expect(page.getByRole('option', { name: 'Notes, 120 notifications' })).toBeVisible()
  await page.keyboard.press('Escape')
  await set(page, 'notes', 0)
  await expect(page.locator('.app-badge')).toHaveCount(0)
})

test("a folder's is its apps' added, each once; a dot where there is no number", async ({ page }) => {
  await start(page)
  await set(page, 'chat', true)
  await expect(on(page, 'f')).toHaveAttribute('data-badge', 'true')
  await set(page, 'chat', 2)
  await set(page, 'mail', 5)
  await expect(on(page, 'f')).toHaveText('7')
  await expect(page.getByRole('button', { name: 'Talk, folder, 7 notifications' })).toBeVisible()
  await page.locator('[data-icon-id=f]').click()
  await expect(on(page, 'fm')).toHaveText('5')
})

test('one that changes closes no open menu and ends no drag', async ({ page }) => {
  await start(page)
  await page.locator('[data-icon-id=n]').click({ button: 'right' })
  await set(page, 'notes', 1)
  await expect(page.getByRole('menuitem', { name: 'New note' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  const b = (await page.locator('[data-icon-id=n]').boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + 30)
  await page.mouse.down()
  await page.mouse.move(700, 400, { steps: 6 })
  await set(page, 'notes', 2)
  await expect(page.locator('[data-app-drag]')).toBeVisible()
  await page.mouse.up()
  await expect.poll(async () => (await page.locator('[data-icon-id=n]').boundingBox())!.x).toBeGreaterThan(500)
})

test('on a phone it is on Home, in the dock and in the apps', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await start(page)
  await set(page, 'notes', 4)
  await expect(on(page, 'n')).toHaveText('4')
  await expect(on(page, 'd')).toHaveText('4')
  await page.getByRole('button', { name: 'All apps' }).click()
  await expect(page.locator('[data-app-picker] .app-badge')).toHaveText('4')
})
