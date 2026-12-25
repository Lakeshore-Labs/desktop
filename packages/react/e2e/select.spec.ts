// Several icons at once on Home, by a band or by clicks, and undoing what was done to them.
import { expect, test, type Page } from '@playwright/test'

const names = ['Notes', 'Chat', 'Books', 'Goals']
const listed = names.map((name) => ({ id: name.toLowerCase(), name, address: `desktop:${name.toLowerCase()}` }))
const cell = (x: number, y: number) => ({ desktop: { x, y, w: 1, h: 1 }, phone: { x, y, w: 1, h: 1 } })
const icon = (entry: string, x: number, y = 1) => ({ kind: 'icon', id: entry, entry, cells: cell(x, y) })
const four = () => [icon('notes', 1), icon('chat', 2), icon('books', 1, 2), icon('goals', 5)]

async function desktop(page: Page, home: object[] = four(), dock: object[] = [], more: object = {}) {
  const doc = { skin: {}, dock, workspaces: [{ id: '1', windows: [], home }, { id: '2', windows: [], home: [] }] }
  await page.addInitScript((given) => Object.assign(window, { __desktop: given }), { listed, doc, ...more })
  await page.goto('/')
  await page.locator('[data-desktop]').waitFor()
  await at(page, 'notes').waitFor()
}
const at = (page: Page, id: string) => page.locator(`[data-icon-id="${id}"][data-app-source=home]`)
const boxOf = async (page: Page, id: string) => (await at(page, id).boundingBox())!
const middle = async (page: Page, id: string) => {
  const b = (await at(page, id).locator('.app-tile, [data-tile]').first().boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const selected = (page: Page) => page.locator('[data-app-source=home][data-selected]').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.iconId).sort())
// Round notes, chat and books, from the wallpaper above and left of them.
const band = async (page: Page, up = true) => {
  const a = await boxOf(page, 'notes'),
    b = await boxOf(page, 'chat'),
    c = await boxOf(page, 'books')
  await page.mouse.move(a.x - 20, a.y - 20)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, c.y + c.height / 2, { steps: 6 })
  if (up) await page.mouse.up()
}
const drag = async (page: Page, id: string, to: { x: number; y: number }) => {
  const from = await middle(page, id)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
}
const moved = async (page: Page, id: string, was: { x: number; y: number }) => {
  const b = await boxOf(page, id)
  return [Math.round(b.x - was.x), Math.round(b.y - was.y)]
}

test('a band over the wallpaper selects the icons it touches, and a press elsewhere none', async ({ page }) => {
  await desktop(page)
  await band(page, false)
  await expect(page.locator('[data-app-band]')).toBeVisible()
  expect(await selected(page)).toEqual(['books', 'chat', 'notes'])
  await page.mouse.up()
  await expect(page.locator('[data-app-band]')).toHaveCount(0)
  expect(await selected(page)).toEqual(['books', 'chat', 'notes'])
  await expect(at(page, 'notes')).toHaveAccessibleName(/, selected$/)
  const g = await boxOf(page, 'goals')
  await page.mouse.click(g.x + g.width + 40, g.y + 10)
  expect(await selected(page)).toEqual([])
  await expect(page.locator('[data-window]')).toHaveCount(0)
})

test('Escape in a band gives back what was selected, and then selects none', async ({ page }) => {
  await desktop(page)
  await at(page, 'goals').click({ modifiers: ['Shift'] })
  await page.keyboard.down('Shift')
  await band(page, false)
  expect(await selected(page)).toEqual(['books', 'chat', 'goals', 'notes'])
  await page.keyboard.press('Escape')
  await page.keyboard.up('Shift')
  await page.mouse.up()
  expect(await selected(page)).toEqual(['goals'])
  await page.keyboard.press('Escape')
  expect(await selected(page)).toEqual([])
})

test('Ctrl or Cmd and a click selects one more or one fewer and opens none; a click alone opens', async ({ page }) => {
  await desktop(page)
  await at(page, 'notes').click({ modifiers: ['ControlOrMeta'] })
  await at(page, 'chat').click({ modifiers: ['ControlOrMeta'] })
  expect(await selected(page)).toEqual(['chat', 'notes'])
  await at(page, 'notes').click({ modifiers: ['ControlOrMeta'] })
  expect(await selected(page)).toEqual(['chat'])
  await expect(page.locator('[data-window]')).toHaveCount(0)
  await at(page, 'chat').click()
  expect(await selected(page)).toEqual([])
  await expect(page.locator('[data-window]')).toHaveCount(1)
})

test('those selected move together as they stood, are pictured while held, and one undo puts them all back', async ({ page }) => {
  await desktop(page)
  const was = { notes: await boxOf(page, 'notes'), chat: await boxOf(page, 'chat'), books: await boxOf(page, 'books'), goals: await boxOf(page, 'goals') }
  const step = was.chat.x - was.notes.x
  await band(page)
  const from = await middle(page, 'chat')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + step * 2, from.y, { steps: 8 })
  await expect(page.locator('.app-drag-icon .app-tile')).toHaveCount(3)
  await expect(page.locator('.app-drop')).toHaveCount(3)
  await page.mouse.up()
  await expect(page.getByRole('status').filter({ hasText: '3 icons placed' })).toHaveCount(1)
  for (const id of ['notes', 'chat', 'books'] as const) await expect.poll(async () => Math.abs((await moved(page, id, was[id]))[0] - step * 2)).toBeLessThan(3)
  expect(await moved(page, 'goals', was.goals)).toEqual([0, 0])
  expect(await selected(page)).toEqual(['books', 'chat', 'notes'])
  await page.keyboard.press('ControlOrMeta+z')
  for (const id of ['notes', 'chat', 'books', 'goals'] as const) await expect.poll(() => moved(page, id, was[id])).toEqual([0, 0])
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(async () => Math.abs((await moved(page, 'notes', was.notes))[0] - step * 2)).toBeLessThan(3)
})

test('those held at the edge stay on the grid together', async ({ page }) => {
  await desktop(page)
  await band(page)
  const a = await boxOf(page, 'notes'),
    b = await boxOf(page, 'chat'),
    step = b.x - a.x
  // Chat, the right one of the two, let go in the first column.
  const first = await middle(page, 'chat')
  await drag(page, 'chat', { x: first.x - step * 2, y: first.y })
  await expect.poll(async () => Math.abs((await moved(page, 'notes', a))[0] + step)).toBeLessThan(3)
  await expect.poll(async () => Math.abs((await moved(page, 'chat', b))[0] + step)).toBeLessThan(3)
})

test('those selected dropped on another are one folder with it, undone at once', async ({ page }) => {
  await desktop(page)
  await band(page)
  await drag(page, 'chat', await middle(page, 'goals'))
  const folder = page.locator('[data-folder][data-app-source=home]')
  await expect(folder).toHaveCount(1)
  await expect(page.locator('[data-app-icon][data-app-source=home]')).toHaveCount(0)
  await folder.click()
  await expect(page.locator('[data-folder-panel] [data-icon-id]')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-folder-panel]')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(folder).toHaveCount(0)
  await expect(page.locator('[data-app-icon][data-app-source=home]')).toHaveCount(4)
})

test('those selected dropped in the dock are each kept there, and stay on Home', async ({ page }) => {
  await desktop(page, four(), [icon('goals', 0)].map((i) => ({ kind: 'icon', id: 'docked', entry: i.entry })))
  await band(page)
  const d = (await page.locator('[data-app-dock]').boundingBox())!
  const docked = (await page.locator('[data-app-dock] [data-icon-id=docked]').boundingBox())!
  await drag(page, 'chat', { x: docked.x + docked.width + 8, y: d.y + d.height / 2 })
  await expect(page.locator('[data-app-dock] [data-icon-id]')).toHaveCount(4)
  await expect(page.locator('[data-app-icon][data-app-source=home]')).toHaveCount(4)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('[data-app-dock] [data-icon-id]')).toHaveCount(1)
})

test('the menu of one of those selected is of them all; Home’s menu undoes', async ({ page }) => {
  await desktop(page)
  await band(page)
  await at(page, 'chat').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Group 3 icons' }).click()
  const folder = page.locator('[data-folder][data-app-source=home]')
  await expect(folder).toHaveCount(1)
  const g = await boxOf(page, 'goals')
  await page.mouse.click(g.x + g.width + 40, g.y + 10, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Undo' }).click()
  await expect(folder).toHaveCount(0)
  await at(page, 'goals').click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: /icons/ })).toHaveCount(0)
})

test('Delete takes those selected off Home, and undo brings them back', async ({ page }) => {
  await desktop(page)
  await page.keyboard.press('Delete')
  await expect(page.locator('[data-app-icon][data-app-source=home]')).toHaveCount(4)
  await band(page)
  await page.keyboard.press('Delete')
  await expect(page.locator('[data-app-icon][data-app-source=home]')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('[data-app-icon][data-app-source=home]')).toHaveCount(4)
})

test('the keys pressed in a window are its own', async ({ page }) => {
  await desktop(page)
  await band(page)
  await page.keyboard.press('Delete')
  await at(page, 'goals').click()
  const win = page.locator('[data-window]')
  await expect(win).toHaveCount(1)
  const b = (await win.boundingBox())!
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('[data-app-icon][data-app-source=home]')).toHaveCount(1)
})

test('a phone selects nothing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await desktop(page)
  await at(page, 'notes').click({ modifiers: ['Shift'] })
  expect(await selected(page)).toEqual([])
})

test('with motion on, those held settle together and leave none hidden', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await desktop(page)
  await band(page)
  const from = await middle(page, 'chat')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 250, from.y + 20, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('.app-drag-icon')).toHaveCount(0)
  await expect(page.locator('[data-landing], [data-held]')).toHaveCount(0)
  for (const id of ['notes', 'chat', 'books']) await expect(at(page, id).locator('.app-tile').first()).toBeVisible()
  // Escape while held: all back, none hidden.
  const now = await middle(page, 'chat')
  await page.mouse.move(now.x, now.y)
  await page.mouse.down()
  await page.mouse.move(now.x - 200, now.y + 30, { steps: 5 })
  await page.keyboard.press('Escape')
  await expect(page.locator('.app-drag-icon, [data-landing], [data-held]')).toHaveCount(0)
  await page.mouse.up()
  expect(await middle(page, 'chat')).toEqual(now)
})

test('those held go to the next page together, and one undo brings them back', async ({ page }) => {
  await desktop(page)
  await band(page)
  const from = await middle(page, 'chat'),
    width = page.viewportSize()!.width
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(width - 4, from.y, { steps: 8 })
  const homes = () => page.evaluate(`window.store.getState().doc.workspaces.map((w) => w.home.length)`)
  await expect.poll(() => page.evaluate('window.store.getState().shown')).toBe(1)
  await page.mouse.move(width / 2, from.y, { steps: 4 })
  await page.mouse.up()
  await expect.poll(homes).toEqual([1, 3])
  expect(await selected(page)).toEqual(['books', 'chat', 'notes'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(homes).toEqual([4, 0])
  expect(await page.evaluate('window.store.getState().shown')).toBe(0)
})

const icons = (page: Page) => page.locator('[data-app-icon][data-app-source=home]')

test('the launcher draws none of its apps as selected on Home', async ({ page }) => {
  await desktop(page)
  await page.locator('[data-app-launcher]').first().click()
  const app = page.locator('[data-launcher] [role=option]').first()
  await app.waitFor()
  const drawn = await page.locator('[data-launcher] [role=option] > *').evaluateAll((all) => all.map((e) => getComputedStyle(e).boxShadow))
  expect(drawn.length).toBeGreaterThan(0)
  expect(drawn.every((s) => s === 'none')).toBe(true)
})

test('keys after a press in a sidebar or a card, or with an app just opened, change nothing on Home', async ({ page }) => {
  const card = { kind: 'card', id: 'c', entry: 'goals', item: { address: 'desktop:goals' }, cells: { desktop: { x: 4, y: 3, w: 3, h: 2 } } }
  await desktop(page, [...four().slice(0, 3), card], [], { sidebars: { right: { address: 'desktop:goals' } } })
  await at(page, 'books').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Delete')
  await expect(icons(page)).toHaveCount(2)
  for (const place of ['[data-sidebar=right]', '[data-card-id=c]']) {
    await at(page, 'chat').click({ modifiers: ['Shift'] })
    const b = (await page.locator(place).boundingBox())!
    await page.keyboard.down('Shift')
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
    await page.keyboard.up('Shift')
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Backspace')
    await page.keyboard.press('ControlOrMeta+z')
    await expect(icons(page)).toHaveCount(2)
  }
  await at(page, 'notes').click()
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(icons(page)).toHaveCount(2)
  // The window closed, the keys are Home's again.
  await page.evaluate(`(() => { const s = window.store.getState(), w = s.doc.workspaces[0]; s.dispatch(w.id, { type: 'close', id: w.windows[0].id }) })()`)
  await expect(page.locator('[data-window]')).toHaveCount(0)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ControlOrMeta+z')
  await expect(icons(page)).toHaveCount(3)
})

test('no band is drawn behind an open folder, and its name’s keys are its own', async ({ page }) => {
  const folder = { kind: 'folder', id: 'f', name: 'Work', icons: [{ kind: 'icon', id: 'goals', entry: 'goals' }, { kind: 'icon', id: 'g2', entry: 'books' }], cells: cell(8, 4) }
  await desktop(page, [icon('notes', 1), icon('chat', 2), folder])
  await at(page, 'f').click()
  await expect(page.locator('[data-folder-panel]')).toBeVisible()
  const a = await boxOf(page, 'notes'),
    b = await boxOf(page, 'chat')
  await page.mouse.move(a.x - 20, a.y - 20)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width, b.y + b.height, { steps: 5 })
  await expect(page.locator('[data-app-band]')).toHaveCount(0)
  await page.mouse.up()
  expect(await selected(page)).toEqual([])
  if (!(await page.locator('[data-folder-panel]').count())) await at(page, 'f').click()
  await page.getByLabel('Folder name').fill('Play')
  await page.keyboard.press('Backspace')
  await expect(page.getByLabel('Folder name')).toHaveValue('Pla')
  await expect(icons(page)).toHaveCount(2)
})

test('one dragged that has gone since moves none of those held with it', async ({ page }) => {
  await desktop(page)
  await band(page)
  const from = await middle(page, 'chat'),
    width = page.viewportSize()!.width
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(width - 4, from.y, { steps: 6 })
  await expect.poll(() => page.evaluate('window.store.getState().shown')).toBe(1)
  await page.mouse.move(width / 2, from.y, { steps: 3 })
  await page.evaluate(`window.store.getState().home({ type: 'remove', id: 'chat' })`)
  await page.mouse.up()
  expect(await page.evaluate(`window.store.getState().doc.workspaces.map((w) => w.home.length)`)).toEqual([3, 0])
})

// Two pages, with a window on the second.
const windowed = async (page: Page) => {
  await desktop(page)
  await page.evaluate(`(() => { const s = window.store.getState(); s.show(1); s.dispatch('2', { type: 'open', item: { address: 'desktop:goals' }, viewport: { w: 1400, h: 860 } }) })()`)
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await page.evaluate('window.store.getState().show(0)')
  await expect.poll(() => page.evaluate('window.store.getState().shown')).toBe(0)
}
const counts = (page: Page) => page.evaluate(`window.store.getState().doc.workspaces.map((w) => w.home.length)`)

test('undo and redo go on where a drag or an undo turned to a page with a window', async ({ page }) => {
  await windowed(page)
  const from = await middle(page, 'chat'),
    { width, height } = page.viewportSize()!
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(width - 4, from.y, { steps: 8 })
  await expect.poll(() => page.evaluate('window.store.getState().shown')).toBe(1)
  await page.mouse.move(40, height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => counts(page)).toEqual([3, 1])
  for (const [key, want] of [['z', [4, 0]], ['Shift+z', [3, 1]], ['z', [4, 0]]] as const) {
    await page.keyboard.press(`ControlOrMeta+${key}`)
    await expect.poll(() => counts(page)).toEqual(want)
  }
})

test('by the keyboard alone, undo is Home’s again once the focus is moved back to it', async ({ page }) => {
  await desktop(page)
  await at(page, 'books').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Delete')
  await expect(icons(page)).toHaveCount(3)
  await at(page, 'notes').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await at(page, 'notes').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(icons(page)).toHaveCount(3)
  await page.keyboard.press('Tab')
  await at(page, 'notes').focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(at(page, 'notes')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(icons(page)).toHaveCount(4)
})

test('Home’s menu closed by a press outside leaves it the keys', async ({ page }) => {
  await desktop(page)
  await at(page, 'books').click({ modifiers: ['Shift'] })
  await page.keyboard.press('Delete')
  await expect(icons(page)).toHaveCount(3)
  const g = await boxOf(page, 'goals')
  await page.mouse.click(g.x + g.width + 40, g.y + 10, { button: 'right' })
  await expect(page.locator('[data-home-menu]')).toBeVisible()
  await page.mouse.click(g.x + g.width + 20, g.y + 300)
  await expect(page.locator('[data-home-menu]')).toHaveCount(0)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ControlOrMeta+z')
  await expect(icons(page)).toHaveCount(4)
})

test('the icon of an app already in front gives that app the keys', async ({ page }) => {
  // In the first column, which the window leaves clear.
  await desktop(page, [icon('notes', 0), icon('chat', 1)])
  await at(page, 'notes').click()
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await page.evaluate(`window.store.getState().home({ type: 'remove', id: 'chat' })`)
  await expect(icons(page)).toHaveCount(1)
  await at(page, 'notes').click()
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ControlOrMeta+z')
  expect(await counts(page)).toEqual([1, 0])
})

test('an arrow that moves the focus nowhere does not take the keys from the app just opened', async ({ page }) => {
  await desktop(page)
  await page.evaluate(`window.store.getState().home({ type: 'remove', id: 'books' })`)
  await at(page, 'notes').click()
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await counts(page)).toEqual([3, 0])
})

test('a drag given up on a page with a window leaves Home the keys', async ({ page }) => {
  await windowed(page)
  await page.evaluate(`window.store.getState().home({ type: 'remove', id: 'books' })`)
  const from = await middle(page, 'chat'),
    { width, height } = page.viewportSize()!
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(width - 4, from.y, { steps: 8 })
  await expect.poll(() => page.evaluate('window.store.getState().shown')).toBe(1)
  await page.mouse.move(40, height / 2, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await counts(page)).toEqual([3, 0])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => counts(page)).toEqual([4, 0])
})

for (const [from, choose] of [
  ['the dock', (page: Page) => page.locator('[data-app-dock] [data-icon-id="dock:notes"], [data-icon-id="dock:notes"][data-app-source=dock]').first().click()],
  ['the launcher', async (page: Page) => {
    await page.locator('[data-app-launcher]').first().click()
    await page.locator('[data-launcher] [role=option]').filter({ hasText: 'Notes' }).first().click()
  }],
  ['its icon’s menu', async (page: Page) => {
    await at(page, 'notes').click({ button: 'right' })
    await page.locator('[role^=menuitem]').filter({ hasText: 'Notes' }).first().click()
  }],
  ['a folder', async (page: Page) => {
    await at(page, 'f').click()
    await page.locator('[data-folder-panel] [data-icon-id=n2]').click()
  }],
] as const)
  test(`an app already in front, chosen from ${from}, has the keys`, async ({ page }) => {
    const folder = { kind: 'folder', id: 'f', name: 'Work', icons: [{ kind: 'icon', id: 'n2', entry: 'notes' }, { kind: 'icon', id: 'g2', entry: 'goals' }], cells: cell(0, 2) }
    await desktop(page, [icon('notes', 0), icon('chat', 1), folder], [{ kind: 'icon', id: 'dock:notes', entry: 'notes' }])
    await at(page, 'notes').click()
    await expect(page.locator('[data-window]')).toHaveCount(1)
    await page.evaluate(`window.store.getState().home({ type: 'remove', id: 'chat' })`)
    await choose(page)
    await expect(page.locator('[data-folder-panel], [data-launcher], [role=menu]')).toHaveCount(0)
    expect(await page.evaluate(`window.store.getState().doc.workspaces[0].windows.filter((w) => !w.minimised).length`)).toBe(1)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('ControlOrMeta+z')
    expect(await counts(page)).toEqual([2, 0])
  })

test('Undo in Home’s menu that turns to a page with a window leaves Home the keys', async ({ page }) => {
  await windowed(page)
  await page.evaluate(`(() => { const s = window.store.getState(); s.home({ type: 'add', thing: { kind: 'icon', id: 'n2', entry: 'notes' }, to: { workspace: '2' } }); s.home({ type: 'remove', id: 'n2' }) })()`)
  const g = await boxOf(page, 'goals')
  await page.mouse.click(g.x + g.width + 40, g.y + 10, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Undo' }).click()
  await expect.poll(() => counts(page)).toEqual([4, 1])
  expect(await page.evaluate('window.store.getState().shown')).toBe(1)
  await expect(page.locator('[data-home-menu]')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => counts(page)).toEqual([4, 0])
})

test('a drag the browser ends on a page with a window leaves Home the keys', async ({ page }) => {
  await windowed(page)
  await page.evaluate(`window.store.getState().home({ type: 'remove', id: 'books' })`)
  const from = await middle(page, 'chat')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(page.viewportSize()!.width - 4, from.y, { steps: 8 })
  await expect.poll(() => page.evaluate('window.store.getState().shown')).toBe(1)
  await page.evaluate(() => dispatchEvent(new Event('blur')))
  await page.mouse.up()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => counts(page)).toEqual([4, 0])
})

test('a window opened on another page takes no keys from Home on this one', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('chat', 1)])
  await at(page, 'notes').click()
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await page.evaluate(`window.store.getState().home({ type: 'remove', id: 'chat' })`)
  await at(page, 'notes').click({ modifiers: ['Shift'] })
  await page.evaluate(`window.store.getState().dispatch('2', { type: 'open', item: { address: 'desktop:goals' }, viewport: { w: 1400, h: 860 } })`)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => counts(page)).toEqual([2, 0])
})

test('an app opened in a sidebar takes the keys', async ({ page }) => {
  await desktop(page, [icon('notes', 0), icon('goals', 0, 2), icon('chat', 1)], [], { sidebars: { right: { address: 'desktop:goals' } } })
  await at(page, 'notes').click()
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await page.evaluate(`window.store.getState().home({ type: 'remove', id: 'chat' })`)
  await at(page, 'goals').click()
  await expect(page.locator('[data-window]')).toHaveCount(1)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ControlOrMeta+z')
  expect(await counts(page)).toEqual([2, 0])
})
