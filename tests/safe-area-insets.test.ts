// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { readSafeAreaInsets } from '../src/presentation/safe-area-insets'

/**
 * The safe-area read behind the menu placement's JS fallback (ticket
 * #102): the insets reach the pure positioner as numbers, so where no
 * cascade answers — jsdom has none — the read is zeros, never NaN
 * (which would silently poison the placement arithmetic).
 */
describe('the safe-area inset reader', () => {
  it('reads zeros where no cascade answers \u2014 never NaN', () => {
    expect(readSafeAreaInsets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
  })
})
