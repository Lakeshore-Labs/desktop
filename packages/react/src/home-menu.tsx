// The menu of Home itself, where nothing is: what a desktop's right click gives. A host may give its own in its place
// (`homeMenu` of `Desktop`), and its own may hold this one.
import { useContext, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { Check, LayoutGrid, Palette, Plus, Redo2, SquarePlus, Undo2 } from 'lucide-react'
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from './ui/dropdown-menu.tsx'
import { addWorkspace, MAX_WORKSPACES } from './core/index.ts'
import { HomeContext } from './home.tsx'
import { useDesktop } from './store.ts'
import { drawn } from './wallpaper.ts'

/** `workspace`: the key of the one shown. */
export type HomeMenuProps = {
  workspace: string
  close(): void
  /** Drawn after its own items. */
  children?: ReactNode
}

export function HomeMenu({ children }: HomeMenuProps) {
  const { store, wallpapers, wallpaper, editing } = useDesktop(),
    { addCard, announce } = useContext(HomeContext)!,
    canUndo = useStore(store, (s) => s.canUndo),
    canRedo = useStore(store, (s) => s.canRedo)
  const count = useStore(store, (s) => s.doc.workspaces.length)
  return (
    <>
      <DropdownMenuItem onSelect={addCard}>
        <Plus />
        Add card
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => store.getState().setEditing(!editing)}>
        {editing ? <Check /> : <LayoutGrid />}
        {editing ? 'Done editing' : 'Edit desktop'}
      </DropdownMenuItem>
      {(canUndo || canRedo) && <DropdownMenuSeparator />}
      {canUndo && (
        <DropdownMenuItem onSelect={() => store.getState().undo() && announce('Undone')}>
          <Undo2 />
          Undo
        </DropdownMenuItem>
      )}
      {canRedo && (
        <DropdownMenuItem onSelect={() => store.getState().redo() && announce('Done again')}>
          <Redo2 />
          Redo
        </DropdownMenuItem>
      )}
      {(canUndo || canRedo) && <DropdownMenuSeparator />}
      {wallpapers.length > 1 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Palette />
            Change wallpaper
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto">
            <DropdownMenuRadioGroup
              value={wallpaper?.name}
              onValueChange={(name) => {
                const s = store.getState()
                s.setSkin({ ...s.doc.skin, wallpaper: name })
              }}
            >
              {wallpapers.map((w) => {
                const { className, style } = drawn(w)
                return (
                  // The menu stays, so one after another is seen on the desktop behind it.
                  <DropdownMenuRadioItem key={w.name} value={w.name} onSelect={(e) => e.preventDefault()}>
                    <span
                      aria-hidden
                      className={`${className} relative h-6 w-9 shrink-0 overflow-hidden rounded-md ring-1 ring-foreground/15`}
                      style={style}
                    />
                    {w.title}
                  </DropdownMenuRadioItem>
                )
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {count < MAX_WORKSPACES && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              const s = store.getState()
              s.setDocument((d) => addWorkspace(d, s.next.id))
              store.getState().show(count)
            }}
          >
            <SquarePlus />
            New workspace
          </DropdownMenuItem>
        </>
      )}
      {children}
    </>
  )
}
