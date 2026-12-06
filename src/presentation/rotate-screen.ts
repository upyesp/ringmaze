import { classifyViewport } from './viewport'

/**
 * The rotate-to-portrait prompt (ticket #15, spec: "Presentation —
 * Landscape on phones"). A phone held landscape shows this overlay
 * instead of the game; the overlay is opaque, covers everything and
 * swallows touches, so no sliver of game is reachable behind it.
 *
 * The screen holds no rule of its own: every decision comes from
 * {@link classifyViewport} (the one place the phone/desktop boundary
 * lives), fed the real viewport size on load and on every resize —
 * rotation among them, which always fires a resize.
 */
export function mountRotatePrompt(root: HTMLElement): void {
  const sync = (): void => {
    const phoneHeldLandscape = classifyViewport(window.innerWidth, window.innerHeight) === 'rotate'
    root.hidden = !phoneHeldLandscape
  }
  window.addEventListener('resize', sync)
  sync()
}
