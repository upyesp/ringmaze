import { describe, expect, it } from 'vitest'
import type { Tier } from '../src/content/tiers'
import {
  PALETTES,
  cssVariables,
  hexToInt,
  resolveTheme,
  themePalette,
  type EffectiveTheme,
  type ThemePalette,
} from '../src/presentation/palette'

/** The named colours a palette must define (GLOSSARY: Palette). */
const NAMED_COLOURS = [
  'bg',
  'surface',
  'border',
  'text',
  'muted',
  'accent',
  'fail',
  'onFail',
  'notice',
  'star',
  'hint',
  'wallOuter',
  'wallInner',
  'paddle',
  'pocket',
  'trap',
  'home',
  'ball',
  'ballStroke',
  'guide',
] as const

const TIERS: readonly Tier[] = ['warm-up', 'traps', 'against-the-clock']

const isHex = (value: string): boolean => /^#[0-9a-f]{6}$/.test(value)

/**
 * WCAG 2.x relative luminance and contrast ratio, computed here
 * independently of the palette module: the palette values are hand-picked
 * literals, and this arithmetic is the external standard they must meet.
 */
const luminance = (hex: string): number => {
  const channels = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

const contrast = (a: string, b: string): number => {
  const sorted = [luminance(a), luminance(b)].sort((x, y) => y - x)
  const lighter = sorted[0]!
  const darker = sorted[1]!
  return (lighter + 0.05) / (darker + 0.05)
}

/** Text pairs held to AA body-text contrast (≥ 4.5:1) in every theme. */
const bodyTextPairs = (p: ThemePalette): [string, string, string][] => [
  ['body text on background', p.text, p.bg],
  ['body text on cards', p.text, p.surface],
  ['muted text on background', p.muted, p.bg],
  ['muted text on cards', p.muted, p.surface],
  ['accent text on background', p.accent, p.bg],
  ['accent text on cards', p.accent, p.surface],
  ['fail text on background', p.fail, p.bg],
  ['confirm text on the fail fill', p.onFail, p.fail],
  ['notice text on background', p.notice, p.bg],
  ['notice text on cards', p.notice, p.surface],
  ['star text on background', p.star, p.bg],
  ['star text on cards', p.star, p.surface],
  ...TIERS.map(
    (tier): [string, string, string] => [`${tier} accent text on background`, p.tiers[tier], p.bg],
  ),
  ...TIERS.map(
    (tier): [string, string, string] => [`${tier} accent text on cards`, p.tiers[tier], p.surface],
  ),
]

/** Large-text pairs (≥ 24px) held to AA large-text contrast (≥ 3:1). */
const largeTextPairs = (p: ThemePalette): [string, string, string][] => [
  ['result title on background', p.accent, p.bg],
  ['result stars on background', p.star, p.bg],
  ['fail banner on background', p.fail, p.bg],
  ['timer text on background', p.fail, p.bg],
]

describe('the theme resolution', () => {
  it('defaults to System, which resolves to the OS choice', () => {
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('system', true)).toBe('dark')
  })

  it('lets Light and Dark override the OS choice', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('re-resolves when the OS choice changes live', () => {
    // The controller re-applies on the OS change; resolution itself is pure.
    const before = resolveTheme('system', false)
    const after = resolveTheme('system', true)
    expect(before).not.toBe(after)
  })

  it('answers a full palette for any choice and OS state', () => {
    for (const choice of ['system', 'light', 'dark'] as const) {
      for (const systemDark of [false, true]) {
        expect(themePalette(choice, systemDark).name).toBe(resolveTheme(choice, systemDark))
      }
    }
  })
})

describe('the palettes', () => {
  it('define exactly the two themes System resolves to', () => {
    expect(Object.keys(PALETTES).sort()).toEqual(['dark', 'light'])
  })

  it.each(['light', 'dark'] as EffectiveTheme[])('name every colour in %s', (theme) => {
    const palette = PALETTES[theme]
    for (const colour of NAMED_COLOURS) {
      expect(palette, colour).toHaveProperty(colour)
      expect(isHex(palette[colour] as string), `${theme}.${colour} = ${palette[colour]}`).toBe(true)
    }
  })

  it.each(['light', 'dark'] as EffectiveTheme[])('carry a per-Tier accent palette in %s', (theme) => {
    const palette = PALETTES[theme]
    for (const tier of TIERS) {
      expect(isHex(palette.tiers[tier]), `${theme} ${tier}`).toBe(true)
    }
  })

  it('gives the three Tiers distinct accents (the journey reads at a glance)', () => {
    for (const palette of Object.values(PALETTES)) {
      const accents = TIERS.map((tier) => palette.tiers[tier])
      expect(new Set(accents).size).toBe(3)
    }
  })

  it('differs between Light and Dark beyond just the name', () => {
    expect(PALETTES.light.bg).not.toBe(PALETTES.dark.bg)
    expect(PALETTES.light.text).not.toBe(PALETTES.dark.text)
  })

  it('carries the browser tab / manifest colour per theme', () => {
    expect(isHex(PALETTES.light.themeColor)).toBe(true)
    expect(isHex(PALETTES.dark.themeColor)).toBe(true)
    expect(PALETTES.light.themeColor).toBe(PALETTES.light.bg)
    expect(PALETTES.dark.themeColor).toBe(PALETTES.dark.bg)
  })
})

describe('WCAG AA text contrast (spec: "text contrast meets WCAG AA in every theme")', () => {
  it.each(['light', 'dark'] as EffectiveTheme[])(
    'meets 4.5:1 for every body-text pair in %s',
    (theme) => {
      const palette = PALETTES[theme]
      for (const [name, fg, bg] of bodyTextPairs(palette)) {
        const ratio = contrast(fg, bg)
        expect(ratio, `${theme}: ${name} (${fg} on ${bg}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  it.each(['light', 'dark'] as EffectiveTheme[])(
    'meets 3:1 for every large-text pair in %s',
    (theme) => {
      const palette = PALETTES[theme]
      for (const [name, fg, bg] of largeTextPairs(palette)) {
        const ratio = contrast(fg, bg)
        expect(ratio, `${theme}: ${name} (${fg} on ${bg}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3)
      }
    },
  )

  it('keeps the Light Dark-theme pairs honest where the UI is stroked, not filled', () => {
    // Non-text scene strokes (walls, Ball outline) stay visible on their
    // background: a 3:1 sanity check per theme (WCAG non-text contrast).
    for (const palette of Object.values(PALETTES)) {
      for (const stroke of ['wallOuter', 'wallInner', 'paddle', 'pocket', 'trap', 'home', 'ball', 'hint'] as const) {
        const ratio = contrast(palette[stroke], palette.bg)
        expect(ratio, `${palette.name}.${stroke} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('gives the two Rings distinct wall colours (ADR 0019: which two Walls belong to which Ring reads at a glance)', () => {
    for (const palette of Object.values(PALETTES)) {
      expect(palette.wallOuter, `${palette.name}.wallOuter vs wallInner`).not.toBe(palette.wallInner)
    }
  })
})

describe('the CSS variables', () => {
  it('carry the on-fail text colour, so the confirm button needs no literal', () => {
    // The settings' reset confirmation fills with the fail colour; its
    // label reads in onFail (ADR 0011: every theme value is a palette
    // entry, never a literal in the stylesheet).
    expect(cssVariables(PALETTES.light)['--on-fail']).toBe(PALETTES.light.onFail)
    expect(cssVariables(PALETTES.dark)['--on-fail']).toBe(PALETTES.dark.onFail)
  })

  it('carry the Ball and its outline, so the landing demo plays in theme', () => {
    // The landing demo is DOM vector markup (demo-screen.ts): its Ball
    // reads the same named colours the scene draws the Ball with.
    expect(cssVariables(PALETTES.light)['--ball']).toBe(PALETTES.light.ball)
    expect(cssVariables(PALETTES.light)['--ball-stroke']).toBe(PALETTES.light.ballStroke)
    expect(cssVariables(PALETTES.dark)['--ball']).toBe(PALETTES.dark.ball)
    expect(cssVariables(PALETTES.dark)['--ball-stroke']).toBe(PALETTES.dark.ballStroke)
  })
})

describe('the scene helper', () => {
  it('converts palette hex to Phaser colour integers', () => {
    expect(hexToInt('#ff0000')).toBe(0xff0000)
    expect(hexToInt('#0b1317')).toBe(0x0b1317)
    expect(hexToInt('#2dd4bf')).toBe(0x2dd4bf)
  })
})
