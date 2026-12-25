// The launcher's folders: the host puts an entry in one by its name, and they are the launcher's alone.
import { expect, test, type Page } from '@playwright/test'

const app = (id: string, folder?: string) => ({ id, name: id[0].toUpperCase() + id.slice(1), address: `desktop:${id}`, ...(folder && { folder }) })
const listed = [app('admin', 'System'), app('books'), app('files', 'System'), app('orders'), app('solo', 'Alone')]
async function start(page: Page, shell: string, more: object = {}) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((g) => Object.assign(window, { __desktop: g }), { listed, doc: { skin: { shell }, workspaces: [{ id: '1', windows: [], home: [] }] }, ...more })
  await page.goto('/')
  await page.locator('[data-app-launcher]').first().click()
}
const names = (page: Page) => page.locator('[data-launcher] [role=option]').evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.getAttribute('aria-label')))
const opened = (page: Page) => page.evaluate(() => (window as unknown as { store: { getState(): { doc: { workspaces: { windows: { entry?: string }[] }[] } } } }).store.getState().doc.workspaces[0].windows.map((w) => w.entry))
const all = ['Books', 'Orders', 'Solo', 'System, folder']

for (const shell of ['classic', 'liquid', 'hal', 'spine', 'bar', 'ninetyfive', 'island'])
  test(`${shell}: a folder opens in the launcher, Escape and Back leave it, and an app in it opens`, async ({ page }) => {
    await start(page, shell)
    const field = page.locator('[data-launcher] input')
    // One alone in its folder stands by itself.
    await expect.poll(() => names(page)).toEqual(all)
    await page.getByRole('option', { name: 'System, folder' }).click()
    await expect.poll(() => names(page)).toEqual(['Admin', 'Files'])
    await expect(field).toBeFocused()
    await page.keyboard.press('Escape')
    await expect.poll(() => names(page)).toEqual(all)
    await page.getByRole('option', { name: 'System, folder' }).click()
    await page.getByRole('button', { name: 'Back from System' }).click()
    await expect.poll(() => names(page)).toEqual(all)
    // By the keyboard: into the folder, the one just left, to its second app.
    await expect(field).toBeFocused()
    await page.keyboard.press('Enter')
    await expect.poll(() => names(page)).toEqual(['Admin', 'Files'])
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-launcher]')).toHaveCount(0)
    expect(await opened(page)).toEqual(['files'])
  })

for (const shell of ['classic', 'hal', 'bar', 'island'])
  test(`${shell}: by the keyboard Back is Back, and the folder left is the one highlighted`, async ({ page }) => {
    await start(page, shell)
    const field = page.locator('[data-launcher] input')
    const lit = () => page.locator('[data-launcher] [role=option][aria-selected=true]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
    const folder = page.getByRole('option', { name: 'System, folder' })
    for (const key of ['Enter', 'Space', 'Escape', 'Backspace']) {
      await folder.click()
      await expect.poll(lit).toEqual(['Admin'])
      if (key === 'Enter' || key === 'Space') await page.getByRole('button', { name: 'Back from System' }).focus()
      await page.keyboard.press(key)
      await expect.poll(() => names(page)).toEqual(all)
      await expect(field).toBeFocused()
      await expect.poll(lit).toEqual(['System, folder'])
      expect(await opened(page)).toEqual([])
    }
    // From its last app as well, which goes with the folder.
    for (const key of ['Escape', 'Backspace']) {
      await folder.click()
      await page.keyboard.press('ArrowDown')
      await expect.poll(lit).toEqual(['Files'])
      await page.keyboard.press(key)
      await expect.poll(() => names(page)).toEqual(all)
      await expect.poll(lit).toEqual(['System, folder'])
      await page.keyboard.press('Enter')
      await expect.poll(() => names(page)).toEqual(['Admin', 'Files'])
      await page.keyboard.press('Escape')
    }
    // A double-click opens the folder and nothing in it.
    await folder.dblclick()
    await expect.poll(() => names(page)).toEqual(['Admin', 'Files'])
    await page.waitForTimeout(200)
    expect(await opened(page)).toEqual([])
    await expect(field).toBeFocused()
    // Escape leaves the folder alone from the island's own buttons too.
    if (shell === 'island') {
      await page.locator('[data-island]').getByRole('button', { name: 'Control Center' }).focus()
      await page.keyboard.press('Escape')
      await expect.poll(() => names(page)).toEqual(all)
      await expect(field).toBeFocused()
    }
  })

for (const shell of ['classic', 'liquid', 'hal', 'spine', 'bar', 'ninetyfive', 'island'])
  test(`${shell}: a double-click on Back leaves the folder and keeps the keyboard in the field`, async ({ page }) => {
    await start(page, shell)
    const back = page.getByRole('button', { name: 'Back from System' })
    // At its middle and at both ends: what comes under the second press is not the same.
    for (const at of [0.5, 0.05, 0.95]) {
      await page.getByRole('option', { name: 'System, folder' }).click()
      const b = (await back.boundingBox())!
      await page.mouse.dblclick(b.x + b.width * at, b.y + b.height / 2)
      await expect.poll(() => names(page)).toEqual(all)
      await expect(page.locator('[data-launcher] input')).toBeFocused()
      expect(await opened(page)).toEqual([])
    }
  })

test('a long folder opens at its top', async ({ page }) => {
  const many = (n: number, folder?: string) => Array.from({ length: n }, (_, i) => app(`${folder ? 'in' : 'out'}${i}`, folder))
  await start(page, 'classic', { listed: [...many(60), ...many(60, 'System')] })
  await page.getByRole('option', { name: 'System, folder' }).click()
  await expect(page.getByRole('option').first()).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option', { name: 'System, folder' })).toBeInViewport()
})

test('searching finds an app in a folder; Escape at the top closes the launcher', async ({ page }) => {
  await start(page, 'classic')
  await page.keyboard.type('adm')
  await expect.poll(() => names(page)).toEqual(['Admin'])
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await expect.poll(() => names(page)).toEqual(all)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-launcher]')).toHaveCount(0)
})

test('a host that draws no folders has none in the launcher', async ({ page }) => {
  await start(page, 'classic', { parts: 'none' })
  await expect.poll(() => names(page)).toEqual(['Admin', 'Books', 'Files', 'Orders', 'Solo'])
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test("the apps' folder opens in the sheet, and is left by Back; the sheet opens at the top again", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript((g) => Object.assign(window, { __desktop: g }), { listed, doc: { skin: {}, workspaces: [{ id: '1', windows: [], home: [] }] } })
    await page.goto('/')
    const sheet = page.locator('[data-app-picker]')
    const inSheet = () => sheet.locator('.desktop-app').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
    await page.getByRole('button', { name: 'All apps' }).tap()
    await expect.poll(inSheet).toEqual(all)
    await sheet.getByRole('button', { name: 'System, folder' }).tap()
    await expect.poll(inSheet).toEqual(['Admin', 'Files'])
    await sheet.getByRole('button', { name: 'Back from System' }).tap()
    await expect.poll(inSheet).toEqual(all)
    await sheet.getByRole('button', { name: 'System, folder' }).tap()
    await sheet.getByRole('button', { name: 'Files' }).tap()
    await expect(page.locator('[data-pane="desktop:files"]')).toBeVisible()
  })
})
