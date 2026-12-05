// The renderer for a web page: the page in a frame at its own address. The page is an ordinary one:
// it tells the desktop nothing, and the desktop tells it nothing. What a frame may load and with
// what sandbox is the host's to say, by a renderer of its own.
import type { RendererProps } from '../desktop.tsx'

export function frame({ open }: RendererProps) {
  const { address } = open.item
  return <iframe src={address} title={open.title ?? address} className="size-full border-0 bg-background" />
}
