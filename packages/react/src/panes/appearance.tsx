// Appearance, the desktop's own pane: the mode, the theme, four colors of the user's own, the
// corners and the wallpaper, each applied at once. A host that wants other controls lists a pane of its own instead.
import type { Skin } from '../core/index.ts'
import { useState, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { RadioGroup } from 'radix-ui'
import { Check, ChevronsUpDown, RotateCcw } from 'lucide-react'
import { byName, Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '../ui/command.tsx'
import { useDesktop } from '../store.ts'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import { fromColor, withoutLook, withTheme, type Colors } from '../theme.ts'
import { drawn } from '../wallpaper.ts'

/** The look the shell suggests, a wallpaper, a mode and colours, offered where the skin is not already that look:
 * drawn as its wallpaper and colours as that mode shows them, and applied in one click. A wallpaper the host does
 * not list is no part of it, as the desktop would draw its first in its place. */
export function Look() {
  const { store, shell, wallpapers, wallpaper } = useDesktop()
  const own = useStore(store, (s) => s.doc.skin)
  const paper = wallpapers.find((w) => w.name === shell.suggests?.wallpaper)
  const look = Object.fromEntries(
    Object.entries((shell.suggests ?? {}) as Skin).filter(([k]) => k !== 'wallpaper' || paper),
  ) as Skin
  // The wallpaper as drawn now, the first where the skin names none; the mode as auto where it names none.
  const isOn = ([k, v]: [string, string]) =>
    k === 'wallpaper' ? wallpaper?.name === v : (own[k] ?? (k === 'mode' ? 'auto' : undefined)) === v
  const entries = Object.entries(look)
  if (!entries.length || entries.every(isOn)) return null
  const colors = ['--background', '--primary', '--foreground'].flatMap((k) => look[k] ?? [])
  const mode = look.mode === 'light' || look.mode === 'dark' ? look.mode : undefined
  const what = [paper && 'wallpaper', colors.length && 'colours', mode].filter(Boolean).join(', ')
  const { className, style } = drawn(paper)
  return (
    <button
      type="button"
      aria-label={`Apply ${shell.title}'s look`}
      onClick={() => store.getState().setSkin({ ...store.getState().doc.skin, ...look })}
      className="flex items-center gap-2.5 rounded-[10px] bg-background/50 p-1.5 pr-2.5 text-left ring-1 ring-foreground/10 transition-colors hover:bg-foreground/[.08]"
    >
      {/* light-dark() colours resolve by the element's color-scheme: the look's mode, not the desktop's now. */}
      <span
        aria-hidden
        className={`relative h-9 w-14 shrink-0 overflow-hidden rounded-md ring-1 ring-foreground/15 ${paper ? className : 'bg-foreground/10'}`}
        style={{ ...(paper ? style : {}), colorScheme: mode }}
      >
        <span className="absolute right-1 bottom-1 flex -space-x-1">
          {colors.map((c, i) => (
            <span key={i} className="size-2.5 rounded-full ring-1 ring-background/80" style={{ background: c }} />
          ))}
        </span>
      </span>
      <span aria-hidden className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-xs font-semibold">{shell.title}'s look</span>
        {what && <span className="truncate text-[11px] text-muted-foreground first-letter:uppercase">{what}</span>}
      </span>
      <span aria-hidden className="rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">
        Apply
      </span>
    </button>
  )
}

/** The wallpapers offered, to pick from by name. */
export function WallpaperPicker({ size }: { size: 'small' | 'large' }) {
  const { store, wallpapers, wallpaper } = useDesktop()
  const large = size === 'large'
  const ring = (on: boolean) =>
    on ? 'ring-2 ring-primary ring-offset-1 ring-offset-background' : 'ring-1 ring-foreground/15'
  const swatch = `relative block w-full overflow-hidden transition-transform ${large ? 'h-16 rounded-xl' : 'h-9 rounded-[10px]'}`
  return (
    // A radio group (Radix): one stop for Tab, the arrow keys move the choice and make it.
    <RadioGroup.Root
      aria-label="Wallpaper"
      value={wallpaper?.name}
      onValueChange={(name) => {
        const s = store.getState()
        s.setSkin({ ...s.doc.skin, wallpaper: name })
      }}
      className={`grid ${large ? 'grid-cols-3 gap-3 sm:grid-cols-5' : 'grid-cols-5 gap-1.5'}`}
    >
      {wallpapers.map((w) => {
        const on = w === wallpaper,
          { className, style } = drawn(w)
        return (
          <RadioGroup.Item
            key={w.name}
            value={w.name}
            aria-label={`${w.title} wallpaper`}
            title={w.title}
            className="group flex flex-col items-center gap-1.5 text-xs font-medium outline-none"
          >
            <span data-swatch className={`${className} ${swatch} group-hover:scale-[1.03] group-focus-visible:ring-ring ${ring(on)}`} style={style} />
            {large && w.title}
          </RadioGroup.Item>
        )
      })}
    </RadioGroup.Root>
  )
}

const title = (s: string) => s[0].toUpperCase() + s.slice(1)
const modes = { auto: 'Auto', light: 'Light', dark: 'Dark' }
const corners = { '0rem': 'Square', '0.375rem': 'Small', '0.625rem': 'Medium', '0.875rem': 'Large' }
const densities = { '0.225rem': 'Compact', '0.25rem': 'Default', '0.28rem': 'Spacious' }
// The system's own faces, so no font is fetched.
const fonts = {
  '': 'Default',
  'system-ui, sans-serif': 'System',
  'ui-rounded, system-ui, sans-serif': 'Rounded',
  'ui-serif, Georgia, serif': 'Serif',
  'ui-monospace, Menlo, monospace': 'Mono',
}
const roles: (keyof Colors)[] = ['primary', 'accent', 'background', 'foreground']
const first: Colors = { primary: '#6d4aff', accent: '#ece8ff', background: '#f6f5fb', foreground: '#1b1a24' }
const ring = (on: boolean) =>
  on ? 'ring-[2.5px] ring-primary ring-offset-2 ring-offset-background' : 'ring-1 ring-foreground/15 group-hover:ring-foreground/30'

// A small picture of a window in each mode, as System Settings draws them.
function ModePreview({ mode }: { mode: string }) {
  const pane = (dark: boolean) => (
    <span
      className={`absolute inset-0 flex items-end justify-center p-2 ${dark ? 'bg-linear-to-br from-[#3b3b98] to-[#1b1b3a]' : 'bg-linear-to-br from-[#9ecbff] to-[#f3b7d6]'}`}
    >
      <span className={`flex h-3/5 w-4/5 flex-col gap-1 rounded-md p-1.5 shadow ${dark ? 'bg-zinc-800' : 'bg-white'}`}>
        <span className="flex gap-0.5">
          {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
            <span key={c} className="size-1 rounded-full" style={{ background: c }} />
          ))}
        </span>
        <span className={`h-1 w-3/4 rounded-full ${dark ? 'bg-zinc-600' : 'bg-zinc-200'}`} />
        <span className={`h-1 w-1/2 rounded-full ${dark ? 'bg-zinc-600' : 'bg-zinc-200'}`} />
      </span>
    </span>
  )
  if (mode !== 'auto') return pane(mode === 'dark')
  return (
    <>
      {pane(false)}
      <span className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">{pane(true)}</span>
    </>
  )
}

function Segments({ label, value, options, onChange }: { label: string; value?: string; options: Record<string, string>; onChange(v: string): void }) {
  return (
    <RadioGroup.Root aria-label={label} value={value} onValueChange={onChange} orientation="horizontal" className="flex rounded-lg bg-foreground/[.07] p-0.5">
      {Object.entries(options).map(([key, text]) => (
        <RadioGroup.Item
          key={key}
          value={key}
          className={`rounded-md px-3 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${value === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {text}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  )
}

const Setting = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5 text-[13px] font-medium">
    {label}
    {children}
  </div>
)

// A theme's four leading colors, in the mode shown.
const Swatch = ({ skin }: { skin: Skin }) => (
  <span aria-hidden className="flex shrink-0 overflow-hidden rounded-sm ring-1 ring-foreground/15">
    {['--primary', '--accent', '--background', '--foreground'].map((k) => (
      <span key={k} className="size-3.5" style={{ background: skin[k] }} />
    ))}
  </span>
)

export function Appearance() {
  const { store, skin, shell, shells, wallpapers, themes = [] } = useDesktop()
  const [choosing, setChoosing] = useState(false)
  const own = () => store.getState().doc.skin
  const set = (next: Skin) => store.getState().setSkin(next)
  const entry = (key: string, value: string) => {
    const { [key]: _, ...rest } = own()
    set(value ? { ...rest, [key]: value } : rest)
  }
  // The four colors last picked here, for the pickers to show; a theme's are not read back out of its tokens.
  const picked = (role: keyof Colors) => skin[`color-${role}`] ?? first[role]
  // One color picked changes the tokens drawn from it alone: the theme, and its others, stay as they are.
  const pick = (role: keyof Colors, value: string) => set({ ...own(), ...fromColor(role, value), [`color-${role}`]: value })
  const theme = themes.find((t) => t.name === skin.theme)
  const label = 'mb-3 mt-7 text-[13px] font-semibold'
  return (
    <div className="h-full overflow-y-auto bg-background text-foreground">
      <div className="mx-auto w-full max-w-2xl px-5 pt-6 pb-10 sm:px-8">
        <h2 className="text-lg font-semibold tracking-tight">Appearance</h2>
        <p className="mb-6 text-sm text-muted-foreground">Light or dark, the colors, the shell and the wallpaper.</p>

        <RadioGroup.Root
          aria-label="Mode"
          value={skin.mode ?? 'auto'}
          onValueChange={(mode) => entry('mode', mode)}
          orientation="horizontal"
          className="grid max-w-md grid-cols-3 gap-4"
        >
          {Object.entries(modes).map(([mode, text]) => {
            const on = (skin.mode ?? 'auto') === mode
            return (
              <RadioGroup.Item key={mode} value={mode} className="group flex flex-col items-center gap-1.5 text-xs font-medium outline-none">
                <span className={`relative h-20 w-full overflow-hidden rounded-xl transition-shadow group-focus-visible:ring-ring ${ring(on)}`}>
                  <ModePreview mode={mode} />
                </span>
                {text}
              </RadioGroup.Item>
            )
          })}
        </RadioGroup.Root>

        <h3 className={label}>Shell</h3>
        <div className="flex flex-wrap items-center gap-3">
          <Segments
            label="Shell"
            value={shell.name}
            options={Object.fromEntries(shells.map((s) => [s.name, s.title]))}
            onChange={(name) => set({ ...skin, shell: name })}
          />
          <Look />
        </div>

        <h3 className={label}>Colors</h3>
        <div className="divide-y divide-foreground/[.07] overflow-hidden rounded-2xl border border-foreground/[.08] bg-foreground/[.025]">
          {themes.length > 0 && (
            <Setting label="Theme">
              <Popover open={choosing} onOpenChange={setChoosing}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Choose a theme"
                    className="flex h-8 w-56 items-center gap-2.5 rounded-lg border border-foreground/10 bg-background/70 px-2.5 text-sm"
                  >
                    {theme && <Swatch skin={theme.skin} />}
                    <span className="flex-1 truncate text-start font-normal">
                      {theme?.title ?? "The page's"}
                    </span>
                    <ChevronsUpDown aria-hidden className="size-3.5 text-muted-foreground" />
                  </button>
                </PopoverTrigger>
                {/* A searchable list (Command, cmdk): the arrow keys move the highlighted theme, Enter chooses it. */}
                <PopoverContent align="end" className="w-72 gap-0 overflow-hidden p-0" aria-label="Themes">
                  <Command filter={byName} loop label="Themes" defaultValue={skin.theme}>
                    <CommandInput
                      autoFocus
                      aria-label="Search themes"
                      placeholder="Search themes…"
                      className="h-10 w-full rounded-none border-0 border-b px-3"
                    />
                    <CommandList aria-label={`${themes.length} themes`} className="max-h-72 p-1">
                      <CommandEmpty>No matching themes.</CommandEmpty>
                      {themes.map((t) => (
                        <CommandItem
                          key={t.name}
                          value={t.name}
                          keywords={[t.title]}
                          onSelect={() => {
                            set(withTheme(own(), t))
                            setChoosing(false)
                          }}
                          className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-sm"
                        >
                          <Swatch skin={t.skin} />
                          <span className="flex-1 text-start">{t.title}</span>
                          {skin.theme === t.name && <Check aria-hidden className="size-4" />}
                        </CommandItem>
                      ))}
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </Setting>
          )}
          <Setting label="Your own">
            <div className="flex gap-3">
              {roles.map((role) => (
                <label key={role} title={title(role)} className="flex flex-col items-center gap-1 text-[10px] font-normal text-muted-foreground">
                  <input
                    type="color"
                    aria-label={title(role)}
                    value={picked(role)}
                    onChange={(e) => pick(role, e.target.value)}
                    className="size-7 cursor-pointer overflow-hidden rounded-full border border-foreground/15 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0"
                  />
                  {title(role)}
                </label>
              ))}
            </div>
          </Setting>
        </div>

        {wallpapers.length > 1 && (
          <>
            <h3 className={label}>Wallpaper</h3>
            <WallpaperPicker size="large" />
          </>
        )}

        <div className="mt-8 divide-y divide-foreground/[.07] overflow-hidden rounded-2xl border border-foreground/[.08] bg-foreground/[.025]">
          <Setting label="Font">
            <select
              aria-label="Font"
              value={skin['--font-sans'] ?? ''}
              onChange={(e) => entry('--font-sans', e.target.value)}
              className="h-8 rounded-lg border border-foreground/10 bg-background/70 px-2 text-sm outline-none"
            >
              {Object.entries(fonts).map(([family, text]) => (
                <option key={family} value={family}>
                  {text}
                </option>
              ))}
            </select>
          </Setting>
          <Setting label="Corners">
            <Segments label="Corners" value={skin['--radius']} options={corners} onChange={(v) => entry('--radius', v)} />
          </Setting>
          <Setting label="Density">
            <Segments label="Density" value={skin['--spacing'] ?? '0.25rem'} options={densities} onChange={(v) => entry('--spacing', v)} />
          </Setting>
        </div>
        <button
          type="button"
          onClick={() => set(withoutLook(own()))}
          className="mt-4 flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          <RotateCcw aria-hidden className="size-3.5" />
          Restore defaults
        </button>
      </div>
    </div>
  )
}
