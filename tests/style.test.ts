import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Presence pins for the phone-surfaces CSS (ticket #15). The behaviour
 * is pinned where it can be observed for real — the smoke check reads
 * computed styles and emulates the reduced-motion preference — and the
 * ticket asks for a test that pins the CSS itself, so here each concern
 * is asserted present, per surface, in src/style.css.
 */
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')

/** A top-level `@media` query's whole block, brace-counted (nested blocks
 * and keyframes inside it cannot end it early). */
const mediaBlock = (guard: string): string => {
  const start = css.indexOf(guard)
  expect(start, `${guard} must exist`).toBeGreaterThanOrEqual(0)
  let depth = 0
  let end = -1
  for (let i = start + guard.length; i < css.length; i++) {
    if (css[i] === '{') {
      depth++
    } else if (css[i] === '}') {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  expect(end).toBeGreaterThan(start)
  return css.slice(start, end + 1)
}

/** A top-level rule block for one selector, brace-counted. */
const blockOf = (selector: string): string => {
  const start = css.indexOf(`${selector} {`)
  expect(start, selector).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = start; i < css.length; i++) {
    if (css[i] === '{') {
      depth++
    } else if (css[i] === '}') {
      depth--
      if (depth === 0) {
        return css.slice(start, i + 1)
      }
    }
  }
  return css.slice(start)
}

describe('the phone-surfaces CSS', () => {
  it('carries safe-area insets on every full-screen surface, stage included', () => {
    const has = (block: string, side: string): boolean =>
      block.includes(`env(safe-area-inset-${side})`)

    // The stage: its container above Phaser's parent insets on every
    // side, so the canvas — and the HUD drawn inside it — stays clear
    // of the notch in any orientation.
    const stage = blockOf('main')
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(has(stage, side), `stage inset ${side}`).toBe(true)
    }
    // The gallery and the rotate prompt are full screens: every side.
    for (const selector of ['#gallery', '#rotate']) {
      const block = blockOf(selector)
      for (const side of ['top', 'right', 'bottom', 'left']) {
        expect(has(block, side), `${selector} inset ${side}`).toBe(true)
      }
    }
    // The coach is a bottom-anchored overlay: the home-indicator side
    // and the landscape notch's sides.
    const coach = blockOf('#coach')
    for (const side of ['right', 'bottom', 'left']) {
      expect(has(coach, side), `coach inset ${side}`).toBe(true)
    }
  })

  it('suppresses double-tap zoom and scroll gestures on the play surfaces', () => {
    // The canvas (the play surface) and the rotate overlay (which
    // replaces it) declare touch-action: none.
    const touchNone = css.match(/touch-action:\s*none/g) ?? []
    expect(touchNone.length).toBeGreaterThanOrEqual(2)
  })

  it('suppresses text selection on the play surfaces', () => {
    // body plus the canvas and both overlays; the -webkit- prefix rides
    // with each for the iOS engines.
    const selectNone = css.match(/user-select:\s*none/g) ?? []
    expect(selectNone.length).toBeGreaterThanOrEqual(4)
    expect((css.match(/-webkit-user-select:\s*none/g) ?? []).length).toBeGreaterThanOrEqual(4)
  })

  it('kills overscroll, so the page never pull-to-refreshes', () => {
    expect(css).toMatch(/overscroll-behavior:\s*none/)
  })

  it('animates the coach only without the reduced-motion preference', () => {
    // The coach bob is non-essential animation: it must exist ONLY
    // inside the no-preference media query. Everything outside the
    // guard is inert for a reduced-motion player, declaratively.
    const guard = '@media (prefers-reduced-motion: no-preference)'
    const guarded = mediaBlock(guard)
    expect(guarded).toMatch(/\.coach-prompt/)
    expect(guarded).toMatch(/animation:\s*coach-bob/)
    // And the animation appears nowhere outside the guard.
    expect(css.replace(guarded, '')).not.toMatch(/coach-bob/)
  })

  it('gives the gallery menu the one shared scrim behind every modal dialog (ticket #99)', () => {
    // The shared scrim rule — "one scrim behind every modal dialog: the
    // same dim, one rule" — must list the menu among its selectors. The
    // rule opens at the settings sheet's selector, so the slice to its
    // first closing brace is the whole rule (a plain rule, no nesting).
    const start = css.indexOf('.settings-sheet::backdrop')
    expect(start, 'the shared scrim rule must exist').toBeGreaterThanOrEqual(0)
    const rule = css.slice(start, css.indexOf('}', start))
    expect(rule).toContain('.gallery-menu::backdrop')
    expect(rule).toMatch(/rgb\(0 0 0 \/ 55%\)/)
  })

  it('removes transitions and animations outright under reduced motion, never with a tiny duration', () => {
    // Regression. `transition-duration: 0.01ms` still CREATES a transition
    // on every property (`transition-property` defaults to `all`), and
    // Phaser measures its canvas's place on the page in the same frame it
    // sets it — so it read where the canvas still was and mapped every
    // pointer there. The smoke check drives a real first gesture under
    // the preference; this pins the rule the fix is made of.
    const guarded = mediaBlock('@media (prefers-reduced-motion: reduce)')
    expect(guarded).toMatch(/transition:\s*none\s*!important/)
    expect(guarded).toMatch(/animation:\s*none\s*!important/)
    // Comments may name the old rule; rules may not.
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(rules).not.toMatch(/(transition|animation)-duration:\s*0?\.\d+m?s/)
  })
})

describe('the gallery menu\u2019s CSS (ticket #101)', () => {
  it('raises the trigger and every item to the 48px hit height (ADR 0013\u2019s rationale, extended to the DOM menu)', () => {
    // One number governs the menu: the header pill measured 38px and the
    // items 44px (the spec's probe) — under Apple's 44pt / Material's
    // 48dp and under the 48px the ADR's 96-stage-unit floor amounts to.
    // ADR 0013 governs the in-scene buttons; the DOM menu extends it by
    // the same rationale, not by the ADR's letter.
    expect(blockOf('.menu-button')).toMatch(/min-height:\s*48px/)
    expect(blockOf('.gallery-menu-item')).toMatch(/min-height:\s*48px/)
  })

  it('draws the Settings / Custom-maze grouping as a muted hairline', () => {
    // The grouping is drawn, not implied: a hairline in the theme's
    // muted border colour between Settings and the authoring pair.
    expect(blockOf('.gallery-menu-divider')).toMatch(/border-top:\s*1px solid var\(--border\)/)
  })

  it('elevates the panel with a soft shadow', () => {
    // The panel was border-only on a near-identical surface: a subtle
    // dark-theme shadow lifts it off the gallery behind it.
    expect(blockOf('.gallery-menu')).toMatch(/box-shadow:/)
  })
})

describe('the gallery menu\u2019s anchored placement CSS (ticket #102)', () => {
  it('names the trigger as the panel\u2019s anchor and drops the panel from it', () => {
    // The app owns the open menu's placement (the UA default landed it
    // flush at (0,0) under the notch — the universal reset already
    // removed the UA's margin auto centering). CSS anchor positioning
    // is the primary mechanism: the trigger is the named anchor, the
    // panel hangs from its block-end edge, centred on it, flipping
    // above when the trigger sits near the viewport bottom.
    expect(blockOf('.menu-button')).toMatch(/anchor-name:\s*--gallery-menu-trigger/)
    const panel = blockOf('.gallery-menu')
    expect(panel).toMatch(/position:\s*fixed/)
    expect(panel).toMatch(/position-anchor:\s*--gallery-menu-trigger/)
    expect(panel).toMatch(/position-area:\s*block-end/)
    expect(panel).toMatch(/justify-self:\s*anchor-center/)
    expect(panel).toMatch(/position-try-fallbacks:[^;]*flip-block/)
  })

  it('keeps the panel un-centred by any UA margin, with the seam\u2019s 8px gap owned by exactly one mechanism per path', () => {
    // The 8px trigger\u2194panel gap (MENU_GAP_PX in menu-placement.ts)
    // must live in exactly one mechanism per placement path. The JS
    // fallback's positioner already counts it into its top, so an
    // unconditional margin on the base rule would double the below-gap
    // to 16px and erase the flipped-above gap \u2014 and in the anchor
    // path the built-in flip would leave margin-top on the wrong side.
    const panel = blockOf('.gallery-menu')
    expect(panel).toMatch(/margin:\s*0/)
    expect(panel, 'the fallback path inherits this rule: no gap margin here').not.toMatch(/margin-top/)
    // The panel sizes against the viewport, not the position-area
    // region: the UA's region-relative modal max-height would clamp it
    // to a sliver on a short viewport, and a panel that cannot overflow
    // never triggers the try-tack flips.
    expect(panel).toMatch(/max-height:\s*min\(80dvh,\s*640px\)/)
    // Anchor engines own the below-gap in the stylesheet, scoped by
    // exactly the properties the JS feature probe tests, so every
    // engine applies precisely one of the two mechanisms.
    const anchorOwned = blockOf('@supports (anchor-name: --a) and (position-area: block-end)')
    expect(anchorOwned).toMatch(/\.gallery-menu/)
    expect(anchorOwned).toMatch(/margin-top:\s*8px/)
    // The flipped-above tack owns its gap on the trigger-facing edge:
    // the panel's block-end side, which faces the trigger's top when
    // the panel hangs above it.
    const tack = blockOf('@position-try --menu-flip-above')
    expect(tack).toMatch(/position-area:\s*block-start/)
    expect(tack).toMatch(/margin-block-start:\s*0/)
    expect(tack).toMatch(/margin-block-end:\s*8px/)
  })
})
