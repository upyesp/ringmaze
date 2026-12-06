/**
 * The reduced-motion seam (ticket #15 leaves it named for the settings
 * ticket, #13, whose acceptance criteria — "a reduced-motion preference
 * suppresses non-essential animation" — cover the whole game).
 *
 * DOM animation respects the preference declaratively: every coach
 * animation lives inside `@media (prefers-reduced-motion: no-preference)`
 * in style.css, so it switches with the OS setting on its own. This
 * module is the JS half for anything non-declarative (canvas pulses,
 * trails, celebrations): read the preference through
 * {@link prefersReducedMotion} and listen with {@link onReducedMotionChange}
 * rather than matching the query string ad hoc, so the query stays in
 * one place when #13 wires it through themes.
 */

/** The media query that says non-essential animation should stop. */
export const REDUCED_MOTION_MEDIA_QUERY = '(prefers-reduced-motion: reduce)'

/** Whether the player has asked for reduced motion. */
export function prefersReducedMotion(): boolean {
  return window.matchMedia(REDUCED_MOTION_MEDIA_QUERY).matches
}

/** Observe changes to the preference (System theme followers, #13). */
export function onReducedMotionChange(callback: (reduced: boolean) => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION_MEDIA_QUERY)
  const listener = (): void => callback(query.matches)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}
