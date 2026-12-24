// What the desktop looks like: a screenshot of each built-in shell, in light and in dark, with three listed entries,
// one window open and a sidebar on the right, and of the default shell at a phone's width. The baselines are in
// looks.spec.ts-snapshots/; a change to how the desktop looks fails here until they are made again on purpose
// (`npm run e2e -- --update-snapshots`). The clock in the bar is fixed so the image does not change by the minute.
import { expect, test } from '@playwright/test'

const names = ['classic', 'liquid', 'hal', 'spine', 'bar', 'ninetyfive', 'island']
const entries = [
  { id: 'notes', name: 'Notes', address: 'desktop:notes' },
  { id: 'chat', name: 'Chat', address: 'desktop:chat' },
  { id: 'books', name: 'Books', address: 'desktop:books' },
]

async function look(page: import('@playwright/test').Page, shell: string, mode: 'light' | 'dark', phone = false) {
  await page.clock.setFixedTime(new Date('2026-01-15T10:30:00Z'))
  const doc = {
    skin: { mode, shell },
    dock: entries.map((l) => ({ kind: 'icon', id: `dock-${l.id}`, entry: l.id })),
    workspaces: [
      {
        id: '1',
        icons: [],
        order: ['window:1'],
        open: [{ id: 'window:1', entry: 'books', item: { address: 'desktop:books', name: 'Books' }, mode: 'window', minimised: false }],
      },
    ],
  }
  const asked = { listed: entries, sidebars: { right: { address: 'desktop:chat' } }, doc }
  await page.addInitScript((given) => Object.assign(window, { __desktop: given }), asked)
  await page.goto('/')
  await page.locator('[data-desktop]').waitFor()
  // At a phone's width the desktop is a page of apps and cards, with no windows or sidebars drawn over it.
  if (phone) return page.getByRole('tablist', { name: 'Pages' }).waitFor()
  await page.locator('[data-window]').first().waitFor()
  await page.locator('[data-sidebar=right]').waitFor()
}

for (const shell of names)
  for (const mode of ['light', 'dark'] as const)
    test(`${shell} shell, ${mode}`, async ({ page }) => {
      await look(page, shell, mode)
      await expect(page).toHaveScreenshot(`${shell}-${mode}.png`, { animations: 'disabled' })
    })

for (const mode of ['light', 'dark'] as const)
  test(`default shell on a phone, ${mode}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await look(page, 'classic', mode, true)
    await expect(page).toHaveScreenshot(`phone-${mode}.png`, { animations: 'disabled' })
  })
