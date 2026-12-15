import type { Tier } from '../content/tiers'
import type { ThemeChoice } from '../session/preferences'

/**
 * The palettes (spec: "Themes — System (default), Light and Dark, each
 * defined as a palette of named colours; each Tier contributes an accent
 * palette applied on top"). One module, one source of truth: the DOM
 * applier writes these values out as CSS variables and the Phaser scene
 * reads the same object, so a theme switch restyles everything without a
 * reload and the two renderers can never drift apart (ADR 0011).
 *
 * Every value is a hand-picked literal, checked against WCAG AA by
 * tests/palette.test.ts's independent contrast arithmetic — never tune a
 * value without re-running that check.
 */

/** The theme System resolves to at runtime (GLOSSARY: Theme). */
export type EffectiveTheme = 'light' | 'dark'

/** One theme's palette: named colours, plus each Tier's accent. */
export interface ThemePalette {
  readonly name: EffectiveTheme
  /** Page and play-area background; also the browser tab colour. */
  readonly bg: string
  /** Card and sheet surfaces. */
  readonly surface: string
  /** Decorative card edges (content, layout and the focus outline carry
   * the structure, so a quiet border is deliberate). */
  readonly border: string
  /** Body text. */
  readonly text: string
  /** Secondary text. */
  readonly muted: string
  /** The theme's own accent: header total, settings, focus outline. */
  readonly accent: string
  /** Failure: the fail banner, the Timer countdown. */
  readonly fail: string
  /** Text on the failure fill (the settings' reset confirmation reads in it). */
  readonly onFail: string
  /** Cautions: the editor pane's refusals and warnings. Noticeable, not
   * alarming — the amber says "the Maze's own rules said no", where the
   * fail red stays for real failures (the fail banner, the countdown). */
  readonly notice: string
  /** Stars. */
  readonly star: string
  /** The Hint reveal's highlight (distinct from walls, accent and stars). */
  readonly hint: string
  /** Scene strokes: each Ring's Walls in that Ring's own colour (ADR 0019:
   * the Outer Ring's and the Inner Ring's differ, so the two pairs of Walls
   * tell apart at a glance), plus Paddles, Pocket lips, Trap sectors, Home,
   * the Ball (and its outline), and the hit-area guide hue (the guides are
   * no longer drawn every frame — ADR 0015: a 1-unit circle across a Gate's
   * opening reads as a crack — but the hue stays here for hand-checks to
   * borrow). Each Ring's Channel fills with the matching colour at half
   * alpha, so a Ring's floor wears its own hue too. */
  readonly wallOuter: string
  /** The Inner Ring's wall stroke; see {@link wallOuter} (ADR 0019). */
  readonly wallInner: string
  readonly paddle: string
  readonly pocket: string
  readonly trap: string
  readonly home: string
  readonly ball: string
  readonly ballStroke: string
  readonly guide: string
  /** Per-Tier accents (spec: "progress feels like a journey"): gallery
   * sections and cards, the HUD, results and stage accents of the open
   * Maze's Tier. Green, orange and blue for the launch Tiers — blue
   * rather than the Hint's violet, so a Tier accent is never mistaken
   * for a Hint — then pink for Dense, cyan for Ramps and indigo for the
   * Black Hole, all keeping that same distance from the Hint. */
  readonly tiers: Record<Tier, string>
  /** The browser tab's and the manifest's theme colour for this theme. */
  readonly themeColor: string
}

/** The Dark palette: the game's original shell, AA-checked. */
const DARK: ThemePalette = {
  name: 'dark',
  bg: '#0b1317',
  surface: '#101d23',
  border: '#22343c',
  text: '#dfe7ea',
  muted: '#8fa3a8',
  accent: '#2dd4bf',
  fail: '#ef4444',
  onFail: '#0b1317',
  notice: '#fbbf24',
  star: '#fbbf24',
  hint: '#c084fc',
  wallOuter: '#526d78',
  wallInner: '#8a7260',
  paddle: '#7dd3fc',
  pocket: '#fbbf24',
  trap: '#ef4444',
  home: '#22c55e',
  ball: '#f8fafc',
  ballStroke: '#0b1317',
  guide: '#1d2b30',
  tiers: {
    'warm-up': '#4ade80',
    traps: '#fb923c',
    'against-the-clock': '#60a5fa',
    dense: '#f472b6',
    ramps: '#22d3ee',
    'black-hole': '#a5b4fc',
  },
  themeColor: '#0b1317',
}

/** The Light palette: the same named colours, AA-checked for white. */
const LIGHT: ThemePalette = {
  name: 'light',
  bg: '#f1f5f6',
  surface: '#ffffff',
  border: '#d5e0e3',
  text: '#17272d',
  muted: '#55666e',
  accent: '#0f766e',
  fail: '#b91c1c',
  onFail: '#ffffff',
  notice: '#854d0e',
  star: '#854d0e',
  hint: '#9333ea',
  wallOuter: '#5b6f77',
  wallInner: '#7a6353',
  paddle: '#0369a1',
  pocket: '#a16207',
  trap: '#dc2626',
  home: '#15803d',
  ball: '#1f2e35',
  ballStroke: '#f1f5f6',
  guide: '#d7e0e3',
  tiers: {
    'warm-up': '#15803d',
    traps: '#c2410c',
    'against-the-clock': '#1d4ed8',
    dense: '#be185d',
    ramps: '#0e7490',
    'black-hole': '#4338ca',
  },
  themeColor: '#f1f5f6',
}

export const PALETTES: Record<EffectiveTheme, ThemePalette> = {
  light: LIGHT,
  dark: DARK,
}

/**
 * The theme a choice means right now (spec: "System resolves to the OS
 * choice at runtime"). Pure, so the live matchMedia change feeds straight
 * back through it: the OS flipping re-resolves without any reload.
 */
export function resolveTheme(choice: ThemeChoice, systemPrefersDark: boolean): EffectiveTheme {
  if (choice === 'light' || choice === 'dark') {
    return choice
  }
  return systemPrefersDark ? 'dark' : 'light'
}

/** The palette a choice and the OS state mean right now. */
export function themePalette(choice: ThemeChoice, systemPrefersDark: boolean): ThemePalette {
  return PALETTES[resolveTheme(choice, systemPrefersDark)]
}

/** A palette hex as a Phaser colour integer (`#rrggbb` → 0xrrggbb). */
export function hexToInt(hex: string): number {
  return parseInt(hex.slice(1), 16)
}

/**
 * The named CSS variables a palette writes onto the document root (the
 * DOM half of the single source of truth; style.css consumes only these,
 * so no theme value lives in the stylesheet).
 */
export function cssVariables(palette: ThemePalette): Record<string, string> {
  return {
    '--bg': palette.bg,
    '--surface': palette.surface,
    '--border': palette.border,
    '--text': palette.text,
    '--muted': palette.muted,
    '--accent': palette.accent,
    '--fail': palette.fail,
    '--on-fail': palette.onFail,
    '--notice': palette.notice,
    '--star': palette.star,
    '--hint': palette.hint,
    // The gallery previews draw the Maze from the same named colours the
    // scene uses, so the previews restyle with the theme too. The landing
    // demo's Ball joins them: it is the one moving part the previews lack.
    '--wall-outer': palette.wallOuter,
    '--wall-inner': palette.wallInner,
    '--paddle': palette.paddle,
    '--pocket': palette.pocket,
    '--trap': palette.trap,
    '--home': palette.home,
    '--ball': palette.ball,
    '--ball-stroke': palette.ballStroke,
    '--tier-warm-up': palette.tiers['warm-up'],
    '--tier-traps': palette.tiers.traps,
    '--tier-against-the-clock': palette.tiers['against-the-clock'],
    '--tier-dense': palette.tiers.dense,
    '--tier-ramps': palette.tiers.ramps,
    '--tier-black-hole': palette.tiers['black-hole'],
  }
}
