import * as React from "react"
import { Command as CommandPrimitive } from "cmdk"
import { cn } from "cn"

// shadcn's Command (cmdk): a search field and a list of options it filters, the arrow keys moving the highlighted one
// and Enter picking it.
function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn("flex size-full flex-col overflow-hidden text-foreground", className)}
      {...props}
    />
  )
}

function CommandInput({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <CommandPrimitive.Input
      data-slot="command-input"
      className={cn(
        "flex h-9 rounded-md border border-input bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  )
}

function CommandList({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.List>) {
  return <CommandPrimitive.List data-slot="command-list" className={cn("overflow-y-auto overflow-x-hidden", className)} {...props} />
}

function CommandEmpty(props: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return <CommandPrimitive.Empty data-slot="command-empty" className="py-6 text-center text-sm text-muted-foreground" {...props} />
}

function CommandItem({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        "relative cursor-default outline-none select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-foreground/[.08]",
        className,
      )}
      {...props}
    />
  )
}

/** A filter that ranks a name beginning with what is typed first, then one with a word beginning with it, then one holding
 * it anywhere, as Spotlight and Windows Start do; the name is the item's first keyword, else its value. */
function byName(value: string, search: string, keywords?: string[]): number {
  const name = (keywords?.[0] ?? value).toLowerCase(),
    q = search.trim().toLowerCase()
  if (!q) return 1
  if (name.startsWith(q)) return 1
  if (name.split(/[\s\-_.]+/).some((w) => w.startsWith(q))) return 0.8
  return name.includes(q) ? 0.5 : 0
}

export { byName, Command, CommandEmpty, CommandInput, CommandItem, CommandList }
