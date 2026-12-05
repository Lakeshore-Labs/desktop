import { expect, test } from 'vitest'
import { narrow } from './store.ts'
import { rectOf, view, watch } from './view.ts'

test("sizes and rectangles are the desktop's own box, not the browser's viewport", () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  const at = (x: number, y: number, w: number, h: number) =>
    Object.assign(document.createElement('div'), { getBoundingClientRect: () => new DOMRect(x, y, w, h) })
  // Beside a host's 280 px panel and under its 56 px header, in a browser 1000 px wide.
  const stop = watch(at(280, 56, 720, 744))
  expect([view.w, view.h]).toEqual([720, 744])
  expect(narrow()).toBe(true)
  const r = rectOf(at(300, 100, 50, 20))
  expect([r.x, r.y, r.width]).toEqual([20, 44, 50])
  stop()

  // A host console reserves the foot of that box. The chrome still reaches its edges.
  const box = at(280, 56, 720, 744)
  document.body.append(box)
  box.style.paddingBottom = '96px'
  const unwatch = watch(box)
  expect([view.w, view.h]).toEqual([720, 648])
  unwatch()
  box.remove()
})
