// The renderer for a web page: the page in a sandboxed frame at its own address. The page is an
// ordinary one: it tells the desktop nothing, and the desktop tells it nothing. With these sandbox
// tokens a page at the desktop's own origin could remove its sandbox, so one is not loaded. Nor is
// an address outside every listed entry's scope, unless the host allows any.
import type { RendererProps } from '../desktop.tsx'
import { inScope } from '../listed.ts'
import { useDesktop } from '../store.ts'

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-downloads'

/** Whether the frame loads the address: http or https, and not at the desktop's own origin. */
export function loads(address: string, origin = location.origin): boolean {
  const url = URL.parse(address)
  return !!url && (url.protocol === 'https:' || url.protocol === 'http:') && url.origin !== origin
}

export function frame({ open }: RendererProps) {
  const { address } = open.item
  const { listed, anyAddress } = useDesktop()
  return loads(address) && (anyAddress || inScope(listed, address)) ? (
    <iframe src={address} title={open.title ?? address} sandbox={SANDBOX} className="size-full border-0 bg-background" />
  ) : (
    <p className="p-4 text-sm text-muted-foreground">{address} cannot be opened here.</p>
  )
}
