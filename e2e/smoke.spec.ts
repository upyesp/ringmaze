import { expect, test } from '@playwright/test'

const APP_TITLE = 'Ring Maze'

test('the built Ring Maze app loads cleanly', async ({ page }) => {
  const consoleErrors: string[] = []
  const badResponses: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`)
  })

  await page.goto('/')

  await expect(page).toHaveTitle(APP_TITLE)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(APP_TITLE)

  // Phaser is mounted: the placeholder scene rendered a canvas.
  await expect(page.locator('#game canvas')).toBeVisible()

  // Relative base: every referenced URL resolves from the page directory,
  // so the same build works under the GitHub Pages sub-path.
  const html = await page.content()
  expect(html).toContain('href="./manifest.webmanifest"')
  expect(html).toMatch(/src="\.\/assets\//)

  // No 404s for scripts, styles, manifest or icons.
  expect(badResponses).toEqual([])

  // The generated service worker installs and activates.
  await page.evaluate(() => navigator.serviceWorker.ready)

  // The full build is precached; the hand-written worker's caches are gone.
  const cacheNames = await page.evaluate(() => caches.keys())
  expect(cacheNames.some((name) => name.includes('workbox-precache'))).toBe(true)
  for (const name of cacheNames) {
    expect(name.startsWith('ringmaze-'), `legacy cache "${name}" must be evicted`).toBe(false)
  }

  expect(consoleErrors).toEqual([])
})
