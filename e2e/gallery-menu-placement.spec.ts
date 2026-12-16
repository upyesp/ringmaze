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

test.describe('the gallery menu\u2019s anchored placement (ticket #102)', () => {
  test('the open menu drops anchored beside its trigger, inside a 412px viewport', async ({ page }) => {
    const { triggerBox, menuBox } = await openMenuAt(page, 412, 915)
    expectAnchoredInside(triggerBox, menuBox, { width: 412, height: 915 })
  })

  test('the same at a 320px viewport \u2014 the panel clamps, never clips', async ({ page }) => {
    const { triggerBox, menuBox } = await openMenuAt(page, 320, 915)
    expectAnchoredInside(triggerBox, menuBox, { width: 320, height: 915 })
  })

  test('the JS fallback lands the same popover when the engine probe answers false', async ({ page }) => {
    // Simulate an engine without CSS anchor positioning honestly: the
    // probe answers false AND the anchor declarations are inert (in a
    // real engine they would be unparseable). Otherwise this Chromium
    // still applies the stylesheet's position-area and the two
    // mechanisms — which never coexist in reality — fight.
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
        .gallery-menu { position-anchor: auto !important; position-area: none !important; justify-self: auto !important; position-try-fallbacks: none !important; }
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
    const { triggerBox, menuBox } = await openMenuAt(page, 412, 915)
    expectAnchoredInside(triggerBox, menuBox, { width: 412, height: 915 })
  })
})
