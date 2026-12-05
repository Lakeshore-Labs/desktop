import { expect, test } from 'vitest'
import { loads } from './frame.tsx'

test('the frame loads an http or https address at another origin, and nothing else', () => {
  const here = 'https://desktop.example'
  expect(loads('https://app.example/books', here)).toBe(true)
  expect(loads('http://localhost:5173/', here)).toBe(true)
  for (const address of ['javascript:alert(1)', 'data:text/html,<p>hi', 'blob:https://app.example/1', 'ui://view', '/books', ''])
    expect(loads(address, here), address).toBe(false)
  expect(loads('https://desktop.example/settings', here), 'the desktop\'s own origin').toBe(false)
})
