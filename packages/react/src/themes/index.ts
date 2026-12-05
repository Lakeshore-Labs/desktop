// Forty-nine themes, each a skin of shadcn's color tokens. The source of each is a pair of Design Tokens files in
// tokens/ (light and dark); themes.json is generated from them by gen.ts (`pnpm gen`), with each skin's light and dark
// values in CSS's light-dark(). Never edit themes.json: change the tokens files. Adapted from tweakcn and
// tweakcn-theme-picker; their licences are beside this file.
// A host passes the ones it offers to <Desktop themes>.
import type { Theme } from '../theme.ts'
import all from './themes.json' with { type: 'json' }

export const themes = all as Theme[]
