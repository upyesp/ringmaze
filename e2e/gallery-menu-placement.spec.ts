import { expect, test, type Page } from '@playwright/test'

/**
 * The open menu's placement (ticket #102): the app owns it, not the
 * UA — the panel hangs from the Menu trigger, adjacent to it, fully
 * inside the viewport, under the 320px cap, in the built app. Headless
 * Chromium takes the CSS anchor-positioning path; the last test
 * answers the engine probe false, so the JS fallback positioner must
 * land the same popover in the same real engine.
 */

interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Open the gallery menu at a viewport size and return both boxes. */
const openMenuAt = async (page: Page, width: number, height: number): Promise<{ triggerBox: Box; menuBox: Box }> => {
  await page.setViewportSize({ width, height })
  await page.goto('/')
  const trigger = page.locator('[data-gallery-menu-open]')
  const menu = page.locator('[data-gallery-menu]')
  await trigger.click()
  await expect(menu).toBeVisible()
  const triggerBox = await trigger.boundingBox()
  const menuBox = await menu.boundingBox()
  expect(triggerBox, 'the trigger renders').not.toBeNull()
  expect(menuBox, 'the open menu renders').not.toBeNull()
  return { triggerBox: triggerBox!, menuBox: menuBox! }
}

/** The anchored-popover contract: adjacent to the trigger (no overlap,
 * a real gap between the boxes), aligned to it, fully inside the
 * viewport, under the 320px panel cap. */
const expectAnchoredInside = (triggerBox: Box, menuBox: Box, viewport: { width: number; height: number }): void => {
  const below = menuBox.y >= triggerBox.y + triggerBox.height
  const above = menuBox.y + menuBox.height <= triggerBox.y
  expect(below || above, 'the panel must not overlap its trigger').toBe(true)
  const centre = triggerBox.x + triggerBox.width / 2
  expect(centre, 'the panel is aligned to the trigger').toBeGreaterThanOrEqual(menuBox.x)
  expect(centre).toBeLessThanOrEqual(menuBox.x + menuBox.width)
  expect(menuBox.x).toBeGreaterThanOrEqual(0)
  expect(menuBox.y).toBeGreaterThanOrEqual(0)
  expect(menuBox.x + menuBox.width, 'no clip at the right edge').toBeLessThanOrEqual(viewport.width)
  expect(menuBox.y + menuBox.height, 'no clip at the bottom edge').toBeLessThanOrEqual(viewport.height)
  expect(menuBox.width, 'the 320px cap holds').toBeLessThanOrEqual(320.5)
}

/** The rendered trigger↔panel gap: the panel hangs on the expected
 * side and the seam between the boxes is exactly the 8px
 * MENU_GAP_PX — the review-fix contract that the gap is owned by
 * exactly one mechanism per path (no doubled below-gap, no lost
 * flipped gap). */
const expectGap = (triggerBox: Box, menuBox: Box, side: 'below' | 'above'): void => {
  if (side === 'below') {
    expect(menuBox.y, 'the panel hangs below its trigger').toBeGreaterThan(triggerBox.y + triggerBox.height)
    expect(menuBox.y - (triggerBox.y + triggerBox.height), 'the below gap is the seam\u2019s 8px (MENU_GAP_PX)').toBeCloseTo(8)
  } else {
    expect(menuBox.y + menuBox.height, 'the panel hangs above its trigger').toBeLessThanOrEqual(triggerBox.y)
    expect(triggerBox.y - (menuBox.y + menuBox.height), 'the flipped-above gap is the seam\u2019s 8px (MENU_GAP_PX)').toBeCloseTo(8)
  }
}

/** Simulate an engine without CSS anchor positioning honestly: the
 * probe answers false AND the anchor declarations are inert (in a
 * real engine they would be unparseable). Otherwise this Chromium
 * still applies the stylesheet's position-area and the two
 * mechanisms — which never coexist in reality — fight. The gap margin
 * is inerted too: the real engine never sees the @supports-scoped
 * margin-top, so the JS positioner's own gap is the only one. */
const withoutAnchorPositioning = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const real = CSS.supports.bind(CSS)
    CSS.supports = ((property: string, value?: string) => {
      const query = value === undefined ? property : `${property}: ${value}`
      if (query.includes('anchor-name') || query.includes('position-area')) {
        return false
      }
      return value === undefined ? real(property) : real(property, value)
    }) as typeof CSS.supports
    const inert = document.createElement('style')
    inert.textContent = `
      .menu-button { anchor-name: none !important; }
      .gallery-menu { position-anchor: auto !important; position-area: none !important; justify-self: auto !important; position-try-fallbacks: none !important; margin-top: 0 !important; }
    `
    // Init scripts run before <head> even exists (null here); install
    // the inerting stylesheet once the document can take it.
    const install = (): void => {
      document.head!.append(inert)
    }
    if (document.head) {
      install()
    } else {
      document.addEventListener('DOMContentLoaded', install, { once: true })
    }
  })
}

test.describe('the gallery menu\u2019s anchored placement (ticket #102)', () => {
  test('the open menu drops anchored beside its trigger, inside a 412px viewport', async ({ page }) => {
    const { triggerBox, menuBox } = await openMenuAt(page, 412, 915)
    expectAnchoredInside(triggerBox, menuBox, { width: 412, height: 915 })
    expectGap(triggerBox, menuBox, 'below')
  })

  test('the same at a 320px viewport \u2014 the panel clamps, never clips', async ({ page }) => {
    const { triggerBox, menuBox } = await openMenuAt(page, 320, 915)
    expectAnchoredInside(triggerBox, menuBox, { width: 320, height: 915 })
    expectGap(triggerBox, menuBox, 'below')
  })

  test('near the viewport\u2019s bottom the menu flips above its trigger, gap intact', async ({ page }) => {
    // A 560px viewport leaves the mid-page trigger clear of the bottom
    // edge, but the below placement (trigger bottom + gap + panel
    // \u2248 711px) overflows it — the anchor path must flip above with
    // its 8px gap on the trigger-facing edge, not lose the gap to a
    // margin on the wrong side.
    const { triggerBox, menuBox } = await openMenuAt(page, 412, 560)
    expectAnchoredInside(triggerBox, menuBox, { width: 412, height: 560 })
    expectGap(triggerBox, menuBox, 'above')
  })

  test('the JS fallback lands the same popover when the engine probe answers false', async ({ page }) => {
    await withoutAnchorPositioning(page)
    const { triggerBox, menuBox } = await openMenuAt(page, 412, 915)
    expectAnchoredInside(triggerBox, menuBox, { width: 412, height: 915 })
    // The positioner owns the gap: its top already counts the 8px, and
    // no CSS margin may double it.
    expectGap(triggerBox, menuBox, 'below')
  })

  test('the JS fallback flips above near the bottom, gap intact', async ({ page }) => {
    await withoutAnchorPositioning(page)
    const { triggerBox, menuBox } = await openMenuAt(page, 412, 560)
    expectAnchoredInside(triggerBox, menuBox, { width: 412, height: 560 })
    expectGap(triggerBox, menuBox, 'above')
  })
})
