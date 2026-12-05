import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromDesignTokens } from './tokens.ts'

test('a Design Tokens file is the custom property of each token, in CSS, with both modes in light-dark()', () => {
  const light = {
    primary: { $type: 'color', $value: { colorSpace: 'oklch', components: [0.62, 0.14, 39], alpha: 0.5 } },
    background: { $type: 'color', $value: { colorSpace: 'srgb', components: [1, 1, 1], hex: '#ffffff' } },
    ring: { $type: 'color', $value: '{primary}' },
    radius: { $type: 'dimension', $value: { value: 0.5, unit: 'rem' } },
    font: { $type: 'fontFamily', sans: { $value: ['Inter', 'Helvetica Neue', 'sans-serif'] } },
    bar: { h: { $type: 'dimension', $value: { value: 36, unit: 'px' } } },
    shadow: { $type: 'shadow', $value: { color: '#000', offsetX: '0px' } },
  }
  const dark = { ...light, background: { $type: 'color', $value: { colorSpace: 'srgb', components: [0, 0, 0] } } }
  assert.deepEqual(fromDesignTokens(light, dark), {
    '--primary': 'oklch(0.62 0.14 39 / 0.5)',
    '--background': 'light-dark(#ffffff, color(srgb 0 0 0))',
    '--ring': 'var(--primary)',
    '--radius': '0.5rem',
    '--font-sans': 'Inter, "Helvetica Neue", sans-serif',
    '--bar-h': '36px',
  })
})

test("a part of a value may point at another token's, as the format's $ref does", () => {
  const tokens = {
    gray: { 50: { $type: 'color', $value: { colorSpace: 'srgb', components: [0.5, 0.5, 0.5], hex: '#808080' } } },
    active: {
      $type: 'color',
      $value: { colorSpace: { $ref: '#/gray/50/$value/colorSpace' }, components: { $ref: '#/gray/50/$value/components' }, alpha: 0.5 },
    },
    lost: { $type: 'color', $value: { colorSpace: { $ref: '#/no/such' }, components: [0, 0, 0] } },
  }
  assert.deepEqual(fromDesignTokens(tokens), { '--gray-50': '#808080', '--active': 'color(srgb 0.5 0.5 0.5 / 0.5)' })
})

test('a file as the Tokens Studio plugin exports it from Figma is read too: value and type, and names with spaces', () => {
  const tokens = {
    Color: { Brand: { Standard: { value: '#e20074', type: 'color' } } },
    'Text & Icon': { 'On Subtle': { value: '{Color.Brand.Standard}', type: 'color' } },
    Radius: { Small: { value: '4px', type: 'borderRadius' } },
  }
  assert.deepEqual(fromDesignTokens(tokens), {
    '--Color-Brand-Standard': '#e20074',
    '--Text-Icon-On-Subtle': 'var(--Color-Brand-Standard)',
    '--Radius-Small': '4px',
  })
})

test('a file whose pointers fan out without end is given up on, and names in other scripts stay apart', () => {
  const ring = { $ref: '#/x/$value' }
  const started = Date.now()
  assert.deepEqual(fromDesignTokens({ x: { $value: [ring, ring, ring, ring] } }), {})
  assert.ok(Date.now() - started < 1000)
  assert.deepEqual(fromDesignTokens({ größe: { $value: '1px' }, grüße: { $value: '2px' } }), { '--größe': '1px', '--grüße': '2px' })
  // A pointer copies what it names, so it is what is copied that is counted: a thousand pointers at a big group end too.
  const big = Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`t${i}`, { $value: '1px' }]))
  const again = Date.now()
  fromDesignTokens({ big, t: { $value: Array.from({ length: 1000 }, () => ({ $ref: '#/big' })) } })
  assert.ok(Date.now() - again < 2000)
  // So are its symbols: only what a custom property's name cannot hold, which is some of ASCII, is replaced.
  assert.deepEqual(fromDesignTokens({ 'x→y': { $value: '3' }, 'x←y': { $value: '4' }, 'a b': { $value: '5' } }), { '--x→y': '3', '--x←y': '4', '--a-b': '5' })
  // A name's combining marks are part of it.
  assert.deepEqual(fromDesignTokens({ 'e\u0301': { $value: '1' }, 'e\u0300': { $value: '3' } }), { '--e\u0301': '1', '--e\u0300': '3' })
})

test("a token of the dark file alone is left out: drawn in both modes it would be dark's in light too", () => {
  const color = (hex: string) => ({ $type: 'color', $value: hex })
  const skin = fromDesignTokens({ background: color('#ffffff') }, { background: color('#000000'), glow: color('#ff0000') })
  assert.equal(skin['--glow'], undefined)
  assert.equal(skin['--background'], 'light-dark(#ffffff, #000000)')
})
