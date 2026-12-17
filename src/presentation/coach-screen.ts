import type { RingMazeApp } from '../session/app'
import type { CoachStep } from '../session/coach'
import { onReducedMotionChange, prefersReducedMotion } from './motion'

/**
 * The coach's DOM half (ticket #15, spec: "Presentation — Coach"): two
 * one-time prompts over the play surface — "Drag to turn", then "Tap
 * the Spout to drop" — rendered from the app's {@link CoachController}
 * state and never deciding anything itself. The overlay lets every
 * touch pass through (pointer-events: none): its steps complete through
 * the player's REAL gestures, which the scene forwards to the
 * controller alongside the Session.
 */
export interface CoachScreen {
  /** Re-render from the app's current coach state (hidden when done). */
  refresh(): void
}

/** The prompt text per step, in the ticket's own words. */
const PROMPT_TEXT: Record<Exclude<CoachStep, 'done'>, string> = {
  drag: 'Drag to turn',
  tap: 'Tap the Spout to drop',
}

/**
 * Mount the coach into `root` (shown and hidden here; the bootstrapper
 * calls {@link CoachScreen.refresh} on every app change, which the
 * coach's step changes fire). Carries `data-step` for the smoke check
 * and `data-reduced-motion` from the reduced-motion preference (the
 * CSS keeps the animation inside the no-preference media query; this
 * attribute is the named seam the settings ticket, #13, can key the
 * rest of the game's animation off).
 */
export function mountCoach(root: HTMLElement, app: RingMazeApp): CoachScreen {
  root.setAttribute('aria-live', 'polite')
  const prompt = document.createElement('p')
  prompt.className = 'coach-prompt'
  root.appendChild(prompt)

  const refresh = (): void => {
    const coach = app.coach
    const step = coach?.step
    const showing = step !== undefined && step !== 'done'
    root.hidden = !showing
    root.dataset.reducedMotion = prefersReducedMotion() ? 'reduce' : 'no-preference'
    if (showing) {
      prompt.textContent = PROMPT_TEXT[step]
      root.dataset.step = step
    }
  }
  // A mid-session preference flip re-renders the attribute; the CSS
  // media query handles the animation itself.
  onReducedMotionChange(refresh)
  refresh()
  return { refresh }
}
