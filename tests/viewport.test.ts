import { describe, expect, it } from 'vitest'
import { PHONE_LANDSCAPE_MAX_HEIGHT, classifyViewport } from '../src/presentation/viewport'

/**
 * The phone/desktop boundary (ticket #15, spec: "Landscape on phones —
 * when the viewport is landscape and its height is below a phone-sized
 * threshold, a rotate-to-portrait prompt replaces the game; wider
 * screens letterbox"). The classifier is the one place the boundary
 * lives; these are the representative viewports it must separate.
 */
describe('the viewport classifier', () => {
  it('asks a landscape phone to rotate: every common phone held sideways', () => {
    // iPhone SE (smallest common phone), landscape.
    expect(classifyViewport(667, 375)).toBe('rotate')
    // iPhone 14/15, landscape.
    expect(classifyViewport(844, 390)).toBe('rotate')
    // iPhone 15 Pro Max — the tallest common phone landscape height.
    expect(classifyViewport(932, 430)).toBe('rotate')
  })

  it('plays a portrait phone as-is (portrait is the game\'s shape)', () => {
    expect(classifyViewport(375, 667)).toBe('play')
    expect(classifyViewport(390, 844)).toBe('play')
  })

  it('letterboxes desktop-sized landscape — no prompt on a wide screen', () => {
    // A small laptop at its minimum height.
    expect(classifyViewport(1280, 720)).toBe('play')
    // An iPad held landscape: wider than any phone, legitimately landscape.
    expect(classifyViewport(1024, 768)).toBe('play')
  })

  it('puts the boundary between the tallest phone landscape and the shortest wide screen', () => {
    // The largest common phone landscape height is 430 CSS px (iPhone
    // Pro Max); the smallest wide screen anybody plays on is ~600–768.
    // The threshold must sit between them, explicit and exported so
    // there is exactly one place it can be reasoned about.
    expect(PHONE_LANDSCAPE_MAX_HEIGHT).toBeGreaterThan(430)
    expect(PHONE_LANDSCAPE_MAX_HEIGHT).toBeLessThanOrEqual(600)
    // A landscape viewport just under the threshold is a phone; exactly
    // at (or over) it is not — the phone side is the exclusive one so
    // the boundary never pulls a wide screen into the prompt.
    expect(classifyViewport(700, PHONE_LANDSCAPE_MAX_HEIGHT - 1)).toBe('rotate')
    expect(classifyViewport(700, PHONE_LANDSCAPE_MAX_HEIGHT)).toBe('play')
  })

  it('needs a strictly wider-than-tall viewport: square is not landscape', () => {
    // Same phone-sized short side both ways: only the strictly wider
    // viewport is landscape (and therefore a rotate candidate).
    expect(classifyViewport(400, 400)).toBe('play')
    expect(classifyViewport(401, 400)).toBe('rotate')
  })
})
