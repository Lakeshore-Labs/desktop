// Retained DOM owners end on removal, not when React Activity hides their effects.
const pending = new Map<object, { element: Element; dispose: () => void }>()
let observer: MutationObserver | undefined
const sweep = () => {
  for (const [owner, { element, dispose }] of pending)
    if (!element.isConnected) {
      pending.delete(owner)
      dispose()
    }
  if (!pending.size) {
    observer?.disconnect()
    observer = undefined
  }
}

export function keep(owner: object) {
  pending.delete(owner)
  sweep()
}

export function endWhenGone(element: Element, owner: object, dispose: () => void) {
  pending.set(owner, { element, dispose })
  ;(observer ??= new element.ownerDocument.defaultView!.MutationObserver(sweep)).observe(
    element.ownerDocument.documentElement,
    { childList: true, subtree: true },
  )
  sweep()
}
