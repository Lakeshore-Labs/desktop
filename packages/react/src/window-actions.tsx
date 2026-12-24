import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Where the window a renderer draws in puts its own controls: a place in its title bar, beside the window's menu.
export const WindowActionsContext = createContext<HTMLElement | null>(null)

/** A window's own controls (a Save button, say), drawn in its title bar; rendered anywhere in the window's content. */
export function WindowActions({ children }: { children: ReactNode }) {
  const slot = useContext(WindowActionsContext)
  return slot ? createPortal(children, slot) : null
}
