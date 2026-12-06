/**
 * The phone/desktop boundary (ticket #15, spec: "Presentation —
 * Landscape on phones"): one explicit threshold and the one classifier
 * that applies it. Every surface asks this function, never re-derives
 * the rule, so the prompt and the game can never disagree about what
 * kind of screen they are on.
 *
 * A viewport is phone-held-landscape when it is strictly wider than
 * tall (landscape) AND its height — the short side, once landscape —
 * is below a phone-sized threshold. Portrait phones are the game's own
 * shape and just play; tablets and desktops in landscape letterbox.
 */

/**
 * The tallest viewport height still treated as a phone held landscape,
 * in CSS px. The largest common phone landscape height is 430 CSS px
 * (an iPhone Pro Max held sideways); the smallest screen anyone
 * letterboxes on is ~600 CSS px (small laptop) or 768 (iPad landscape).
 * 480 sits cleanly between them. Exported so tests pin the boundary.
 */
export const PHONE_LANDSCAPE_MAX_HEIGHT = 480

/** What a viewport asks of the app: the rotate prompt, or the game. */
export type ViewportClass = 'rotate' | 'play'

/**
 * Classify a viewport by its CSS pixel size. Pure and headless so the
 * boundary is unit-testable at representative device sizes; the DOM
 * wiring in `rotate-screen.ts` only feeds it real numbers.
 */
export function classifyViewport(width: number, height: number): ViewportClass {
  const landscape = width > height
  return landscape && height < PHONE_LANDSCAPE_MAX_HEIGHT ? 'rotate' : 'play'
}
