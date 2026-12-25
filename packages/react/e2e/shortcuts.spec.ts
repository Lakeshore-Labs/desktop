// An app's shortcuts as they are used: chosen in its icon's menu, dragged out of it to Home or a folder, and put there
// from the menu itself.
import { expect, test, type Page } from '@playwright/test'

const notes = {
  id: 'notes',
  name: 'Notes',
  address: 'desktop:notes',
  shortcuts: [
    { id: 'new', name: 'New note', address: 'desktop:notes?new' },
    { id: 'sync', name: 'Sync now' },
  ],
}
const chat = { id: 'chat', name: 'Chat', address: 'desktop:chat' }
const icon = (id: string, x: number, more: object = {}) => ({ kind: 'icon', id, entry: id, cells: { desktop: { x, y: 1, w: 1, h: 1 }, phone: { x, y: 1, w: 1, h: 1 } }, ...more })
type Thing = { kind: string; id: string; entry?: string; shortcut?: string; icons?: Thing[]; cells?: { desktop?: { x: number; y: number } } }
type Doc = { dock?: Thing[]; workspaces: { home: Thing[]; windows: { entry?: string; item: { address: string; name?: string } }[] }[] }

async function desktop(page: Page, home: object[], dock: object[] = [], shortcuts: object[] = notes.shortcuts) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const doc = { skin: {}, dock, workspaces: [{ id: '1', windows: [], home }] }
  await page.addInitScript((given) => Object.assign(window, { __desktop: given }), { listed: [{ ...notes, shortcuts }, chat], doc })
  await page.goto('/')
  await page.locator('[data-desktop]').waitFor()
}
const saved = (page: Page) => page.evaluate(() => (window as unknown as { store: { getState(): { doc: Doc } } }).store.getState().doc)
const ran = (page: Page) => page.evaluate(() => (window as unknown as { ran: string[] }).ran)
const at = (page: Page, id: string, source = 'home') => page.locator(`[data-icon-id="${id}"][data-app-source=${source}]`)
const middle = async (page: Page, of: ReturnType<Page['locator']>) => {
  const b = (await of.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const item = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true })

test("an app's shortcuts come first in its menu, on Home and in the dock: one opens its address as the app, one is run and opens nothing", async ({ page }) => {
  await desktop(page, [icon('notes', 0)], [{ kind: 'icon', id: 'd', entry: 'notes' }])
  await at(page, 'notes').click({ button: 'right' })
  await expect(page.getByRole('menuitem').first()).toHaveText('New note')
  const before = await saved(page)
  await item(page, 'Sync now').click()
  expect(await ran(page)).toEqual(['sync'])
  expect(await saved(page)).toEqual(before)
  await at(page, 'd', 'dock').click({ button: 'right' })
  await item(page, 'New note').click()
  const { windows } = (await saved(page)).workspaces[0]
  // The window is the app's: it takes the address, not the shortcut's name.
  expect(windows.map((w) => [w.entry, w.item])).toEqual([['notes', { address: 'desktop:notes?new' }]])
})

test('a shortcut dragged out of the menu is an icon where it is dropped, over a window nothing; its click does what the menu did', async ({ page }) => {
  await desktop(page, [icon('notes', 0)])
  await at(page, 'notes').click({ button: 'right' })
  const from = await middle(page, item(page, 'Sync now')),
    own = await middle(page, at(page, 'notes'))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y + 12, { steps: 2 })
  await expect(page.locator('[data-app-drag]')).toBeAttached()
  await expect(page.locator('[data-icon-menu]')).toBeHidden()
  await page.mouse.move(own.x + 400, own.y + 150, { steps: 6 })
  await expect(page.locator('[data-app-drop]')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('[data-icon-menu]')).toHaveCount(0)
  expect(await ran(page)).toEqual([])
  const made = (await saved(page)).workspaces[0].home.at(-1)!
  expect(made).toMatchObject({ kind: 'icon', entry: 'notes', shortcut: 'sync' })
  expect(Object.keys(made).sort()).toEqual(['cells', 'entry', 'id', 'kind', 'shortcut'])
  await expect(at(page, made.id)).toContainText('Sync now')
  await at(page, made.id).click()
  expect(await ran(page)).toEqual(['sync'])
  // Its own menu has no shortcuts and no windows: it does what it does, and is put away.
  await at(page, made.id).click({ button: 'right' })
  await expect(item(page, 'New note')).toHaveCount(0)
  await item(page, 'Remove from Home').click()
  expect((await saved(page)).workspaces[0].home).toHaveLength(1)
})

test('a shortcut dropped from the menu on an icon makes a folder of the two', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 5)])
  await at(page, 'notes').click({ button: 'right' })
  const from = await middle(page, item(page, 'New note')),
    onto = await middle(page, at(page, 'chat').locator('.app-tile').first())
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y + 12, { steps: 2 })
  await page.mouse.move(onto.x, onto.y, { steps: 6 })
  await page.mouse.up()
  const folder = (await saved(page)).workspaces[0].home.find((t) => t.kind === 'folder')!
  expect(folder.icons!.map((i) => [i.entry, i.shortcut])).toEqual([['chat', undefined], ['notes', 'new']])
})

test('by the keyboard, Add shortcut to Home does what the drag does, and offers it no more', async ({ page }) => {
  await desktop(page, [icon('notes', 0)])
  await at(page, 'notes').focus()
  await page.keyboard.press('Shift+F10')
  await item(page, 'Add shortcut to Home').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await saved(page)).workspaces[0].home.map((t) => t.shortcut)).toEqual([undefined, 'new'])
  await at(page, 'notes').click({ button: 'right' })
  await item(page, 'Add shortcut to Home').hover()
  await expect(item(page, 'Sync now')).toHaveCount(2)
  await expect(item(page, 'New note')).toHaveCount(1)
})

test('what a shortcut run focuses keeps the focus; a menu closed with nothing chosen gives it back to its icon', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 2)])
  await page.evaluate(() => {
    const own = document.body.appendChild(document.createElement('input'))
    own.setAttribute('aria-label', 'Own')
    ;(window as unknown as { ran: { push(): void } }).ran.push = () => own.focus()
  })
  await at(page, 'notes').click({ button: 'right' })
  await item(page, 'Sync now').click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByLabel('Own')).toBeFocused()
  await at(page, 'chat').click({ button: 'right' })
  // An app of no shortcuts has no line above its first command.
  await expect(page.getByRole('menuitem').first()).toBeVisible()
  await expect(page.locator('[data-icon-menu] > [role=separator]').first()).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(at(page, 'chat')).toBeFocused()
})

test('chosen in the menu of an icon in a folder, one closes the folder as a click there does, and keeps the focus it gives', async ({ page }) => {
  await desktop(page, [{ ...icon('f', 0), entry: undefined, kind: 'folder', name: 'Pair', icons: ['notes', 'chat'].map((id) => ({ kind: 'icon', id, entry: id })) }])
  await page.evaluate(() => {
    const own = document.body.appendChild(document.createElement('input'))
    own.setAttribute('aria-label', 'Own')
    ;(window as unknown as { ran: { push(): void } }).ran.push = () => own.focus()
  })
  const panel = page.locator('[data-folder-panel]')
  const inside = panel.locator('[data-icon-id=notes]')
  for (const name of ['Sync now', 'New note']) {
    await page.locator('[data-folder]').click()
    await inside.click({ button: 'right' })
    await item(page, name).click()
    await expect(panel).toHaveCount(0)
    if (name === 'Sync now') await expect(page.getByLabel('Own')).toBeFocused()
  }
  await expect(page.locator('[data-pane="desktop:notes?new"]')).toBeVisible()
  // Closed with nothing chosen, the menu gives the focus back to its icon in the folder, still open.
  await page.locator('[data-folder]').click({ force: true })
  await inside.click({ button: 'right' })
  await page.keyboard.press('Escape')
  await expect(inside).toBeFocused()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })
  test("a shortcut's icon in the dock opens the app at its address, full screen", async ({ page }) => {
    await desktop(page, [], [{ kind: 'icon', id: 's', entry: 'notes', shortcut: 'new' }])
    await at(page, 's', 'dock').tap()
    await expect(page.locator('[data-pane="desktop:notes?new"]')).toBeVisible()
  })
  test("a mouse moved straight down into a menu's own menu keeps it open, and so does one it covers", async ({ page }) => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, name: `Shortcut ${i}`, address: `desktop:notes?${i}` }))
    for (const [x, y, shortcuts] of [[0, 1, 2], [3, 1, 2], [3, 1, 9], [2, 4, 9]]) {
      await desktop(page, [icon('notes', x, { cells: { phone: { x, y, w: 1, h: 1 } } })], undefined, shortcuts === 9 ? many : undefined)
      await at(page, 'notes').click({ button: 'right' })
      const opener = item(page, 'Add shortcut to Home')
      const o = (await opener.boundingBox())!
      const sub = page.locator('[data-slot=dropdown-menu-sub-content]')
      await opener.hover()
      await expect(sub).toBeVisible()
      await page.waitForTimeout(250)
      const s = (await sub.boundingBox())!
      // Down with a slight drift to the left, a pixel at a time, where the two overlap.
      const from = Math.min(Math.max(o.x + o.width / 2, s.x + 20), s.x + s.width - 20)
      for (let y = o.y + o.height / 2; y < o.y + o.height + 30; y++) await page.mouse.move(Math.round(from - (y - o.y) / 10), Math.round(y))
      await page.waitForTimeout(400)
      await expect(sub).toBeVisible()
      await page.keyboard.press('Escape')
    }
  })
  test("a mouse that only passes an item opens no menu of its own", async ({ page }) => {
    const cells = (x: number) => ({ cells: { phone: { x, y: 1, w: 1, h: 1 } } })
    await desktop(page, [icon('notes', 3, cells(3)), icon('chat', 0, cells(0))])
    await at(page, 'notes').click({ button: 'right' })
    const passed = (await item(page, 'Group with').boundingBox())!,
      rest = (await item(page, 'Add shortcut to Home').boundingBox())!
    const x = passed.x + passed.width / 2
    // Within the tenth of a second an item is pointed at before its menu opens: at once, however slow the machine is.
    await page.evaluate(
      ([x, ys]) => {
        let was: Element | null = null
        for (const y of ys) {
          const el = document.elementFromPoint(x, y)!
          const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'mouse' }
          if (was && was !== el) was.dispatchEvent(new PointerEvent('pointerout', { ...init, relatedTarget: el }))
          el.dispatchEvent(new PointerEvent('pointermove', init))
          was = el
        }
      },
      [x, [passed.y + passed.height / 2, rest.y + rest.height / 2]] as const,
    )
    const sub = page.locator('[data-slot=dropdown-menu-sub-content]')
    await expect(sub.getByRole('menuitem', { name: 'New note' })).toBeVisible()
    await page.waitForTimeout(300)
    await expect(sub).toHaveCount(1)
    await expect(sub.getByRole('menuitem', { name: 'Chat' })).toHaveCount(0)
  })
  test("a menu's own menu stands whole on the screen", async ({ page }) => {
    for (const [x, y] of [[0, 1], [3, 1], [3, 5]]) {
      await desktop(page, [icon('notes', x, { cells: { phone: { x, y, w: 1, h: 1 } } })])
      await at(page, 'notes').click({ button: 'right' })
      await item(page, 'Add shortcut to Home').click()
      const sub = page.locator('[data-slot=dropdown-menu-sub-content]')
      await expect(sub).toBeVisible()
      await expect.poll(async () => { const b = (await sub.boundingBox())!; return b.x >= 0 && b.x + b.width <= 390 }).toBe(true)
      // It stays, under the mouse that opened it, and its items can be chosen.
      await page.waitForTimeout(400)
      await sub.getByRole('menuitem', { name: 'New note' }).click()
      await expect.poll(async () => (await saved(page)).workspaces[0].home.length).toBe(2)
    }
  })
})

test.describe('on the narrowest phone', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true })
  test('a submenu of an icon at either side stays in the view, however long its names', async ({ page }) => {
    const long = [{ id: 'long', name: 'A new note in the notebook that was opened last', address: 'desktop:notes?long' }, ...notes.shortcuts]
    await desktop(page, [icon('chat', 1)], [{ kind: 'icon', id: 'd', entry: 'notes' }, { kind: 'icon', id: 'e', entry: 'chat' }, { kind: 'icon', id: 'g', entry: 'chat', item: { address: 'desktop:chat?a' } }, { kind: 'icon', id: 'h', entry: 'notes', item: { address: 'desktop:notes?b', name: 'The minutes of a meeting that went on and on' } }], long)
    for (const [id, sub] of [['d', 'Add shortcut to Home'], ['d', 'Group with'], ['h', 'Group with']]) {
      await page.locator(`[data-icon-id="${id}"]`).first().click({ button: 'right' })
      await item(page, sub).click()
      const menu = page.locator('[data-slot=dropdown-menu-sub-content]')
      await expect(menu).toBeVisible()
      const b = (await menu.boundingBox())!
      expect(b.x, `${id} ${sub}`).toBeGreaterThanOrEqual(0)
      expect(b.x + b.width, `${id} ${sub}`).toBeLessThanOrEqual(320)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(page.locator('[data-icon-menu]')).toHaveCount(0)
    }
  })
})
