import { describe, expect, it } from 'vitest'
import { MENU_GAP_PX, placeAnchoredMenu } from '../src/presentation/menu-placement'

/**
 * The gallery menu's anchored-popover placement (ticket #102): a pure
 * seam — the trigger's box, the viewport and the device's safe-area
 * insets in, the dialog's fixed-position offset out. No DOM inside:
 * the caller (gallery-screen) reads the boxes and writes the style, so
 * the flip and clamp decisions are pinned here against worked examples
 * from the parent probe's measured geometry (412×915, trigger 89×38 at
 * {161, 467}, menu 320×182).
 */

/** No notch on any probe viewport unless the test is about insets. */
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 }

describe('the anchored menu\u2019s placement', () => {
  it('drops below the trigger, centred on it, with the gap \u2014 the probe\u2019s measured geometry', () => {
    const placement = placeAnchoredMenu({
      trigger: { x: 161, y: 467, width: 89, height: 38 },
      menu: { x: 0, y: 0, width: 320, height: 182 },
      viewport: { width: 412, height: 915 },
      safeArea: NO_INSETS,
      gap: MENU_GAP_PX,
    })
    // Centred: trigger centre 205.5 − half the 320px panel = 45.5.
    // Below: trigger bottom 505 + the 8px gap = 513.
    expect(placement).toEqual({ x: 45.5, y: 513 })
    // The seam itself: the below gap is exactly the shared 8px the
    // anchor CSS's margin carries (the review-fix one-owner rule).
    expect(placement.y - (467 + 38)).toBe(MENU_GAP_PX)
  })

  it('flips above when the trigger sits too close to the viewport bottom', () => {
    const placement = placeAnchoredMenu({
      trigger: { x: 161, y: 890, width: 89, height: 20 },
      menu: { x: 0, y: 0, width: 320, height: 182 },
      viewport: { width: 412, height: 915 },
      safeArea: NO_INSETS,
      gap: MENU_GAP_PX,
    })
    // Below would end at 918 + 182 = 1100, past the 915 viewport.
    // Above: trigger top 890 − the gap − the panel = 700.
    expect(placement).toEqual({ x: 45.5, y: 700 })
    // The panel hangs above (its bottom edge at/above the trigger's
    // top) and the above gap is exactly the shared 8px.
    expect(placement.y + 182).toBeLessThanOrEqual(890)
    expect(890 - (placement.y + 182)).toBe(MENU_GAP_PX)
  })

  it('clamps the 320px panel inside the left edge at a 320px viewport', () => {
    const placement = placeAnchoredMenu({
      trigger: { x: 10, y: 100, width: 120, height: 38 },
      menu: { x: 0, y: 0, width: 294, height: 182 },
      viewport: { width: 320, height: 700 },
      safeArea: NO_INSETS,
      gap: MENU_GAP_PX,
    })
    // Centred would be 70 − 147 = −77: pinned to the 0 edge.
    expect(placement.x).toBe(0)
    // Below the trigger: the panel's top at trigger bottom + gap.
    expect(placement.y).toBe(100 + 38 + 8)
  })

  it('clamps the 320px panel inside the right edge at a 412px viewport', () => {
    const placement = placeAnchoredMenu({
      trigger: { x: 300, y: 100, width: 100, height: 38 },
      menu: { x: 0, y: 0, width: 320, height: 182 },
      viewport: { width: 412, height: 915 },
      safeArea: NO_INSETS,
      gap: MENU_GAP_PX,
    })
    // Centred would be 350 − 160 = 190; the panel ends at 510, past
    // the 412 edge: pinned to 412 − 320 = 92.
    expect(placement.x).toBe(92)
  })

  it('flips above when a bottom safe-area inset would leave no room below', () => {
    const placement = placeAnchoredMenu({
      trigger: { x: 161, y: 500, width: 89, height: 38 },
      menu: { x: 0, y: 0, width: 320, height: 182 },
      viewport: { width: 412, height: 700 },
      safeArea: { top: 0, right: 0, bottom: 34, left: 0 },
      gap: MENU_GAP_PX,
    })
    // Below ends at 546 + 182 = 728, past the 700 − 34 inset line;
    // above lands at 500 − 8 − 182 = 310, clear of the top.
    expect(placement).toEqual({ x: 45.5, y: 310 })
  })

  it('keeps the panel clear of the side safe-area insets', () => {
    const safeArea = { top: 0, right: 20, bottom: 0, left: 20 }
    // A trigger at the left edge: centred −110.5 pins to the 20 inset.
    const left = placeAnchoredMenu({
      trigger: { x: 5, y: 100, width: 89, height: 38 },
      menu: { x: 0, y: 0, width: 320, height: 182 },
      viewport: { width: 412, height: 915 },
      safeArea,
      gap: MENU_GAP_PX,
    })
    expect(left.x).toBe(20)
    // At the right edge: centred 202.5 pins to 412 − 20 − 320 = 72.
    const right = placeAnchoredMenu({
      trigger: { x: 318, y: 100, width: 89, height: 38 },
      menu: { x: 0, y: 0, width: 320, height: 182 },
      viewport: { width: 412, height: 915 },
      safeArea,
      gap: MENU_GAP_PX,
    })
    expect(right.x).toBe(72)
  })

  it('lands the panel inside the safe viewport when neither side fits', () => {
    const placement = placeAnchoredMenu({
      trigger: { x: 161, y: 100, width: 89, height: 38 },
      menu: { x: 0, y: 0, width: 320, height: 182 },
      viewport: { width: 412, height: 250 },
      safeArea: { top: 0, right: 0, bottom: 34, left: 0 },
      gap: MENU_GAP_PX,
    })
    // Below ends at 146 + 182 = 328, past 250 − 34; above starts at
    // −90, above the viewport: stay below, pinned to the last spot
    // that fits — 250 − 34 − 182 = 34.
    expect(placement).toEqual({ x: 45.5, y: 34 })
  })
})
