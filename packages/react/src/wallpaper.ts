// A wallpaper is what is drawn behind the workspaces. Like a shell, it is data the host lists: the user picks one
// by name, the skin keeps that name, and a name not listed is drawn as the first. The library's own are drawn by its
// stylesheet (`.wallpaper-<name>` in wallpapers.css, one file each in wallpapers/); any other carries the CSS background it is drawn with.
import type { CSSProperties } from 'react'
import ownWallpapers from './wallpapers.json' with { type: 'json' }

export type Wallpaper = {
  name: string
  title: string
  /** Any CSS background. Without it, the library's stylesheet draws the wallpaper by its name. */
  background?: string
}

/** The library's own wallpapers, listed where the host lists none: desktop.css's, generated into wallpapers.json. */
export const presets: Wallpaper[] = ownWallpapers

/** The wallpaper of that name, else the first; none where the host lists none. */
export const wallpaperNamed = (given: Wallpaper[], name?: string): Wallpaper | undefined =>
  given.find((w) => w.name === name) ?? given[0]

/** How a wallpaper is drawn, as a class and a style for the element it fills; nothing for none. */
export const drawn = (w?: Wallpaper): { className: string; style?: CSSProperties } =>
  !w ? { className: '' } : w.background ? { className: '', style: { background: w.background } } : { className: `wallpaper-${w.name}` }
