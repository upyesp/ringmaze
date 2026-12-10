import { TAU } from '../session/geometry'

/**
 * The solved Maze's reward (GLOSSARY: Home): the hub post pulses — soft
 * halos ripple out of it and fade as they grow, and the hub itself
 * breathes, in the theme's Home colour, for as long as the results
 * show. Reduced motion keeps Home still (ADR 0011): the reward is the
 * solve, the Stars are its announcement.
 *
 * This module is the pulse's one maths, shared by the two renderers
 * that show it: the scene draws it on its canvas and the landing demo
 * drives its SVG with the same functions, so the flourish reads the
 * same in both.
 */

/** The pulse's period — the halos' ripple and the hub's breath alike. */
export const HOME_PULSE_PERIOD_MS = 1100
/** How many halos ripple at once (phase-offset around the period). */
export const HOME_PULSE_HALOS = 2
/** How far one halo grows past the hub, as a multiple of its radius. */
export const HOME_HALO_REACH = 2.2
/** How strong a halo starts, fading to nothing as it grows. */
export const HOME_HALO_ALPHA = 0.28
/** How far the hub itself breathes, as a fraction of its radius. */
export const HOME_BREATHE = 0.1

/** One ripple's pose at an instant: its radius and fading strength. */
export interface HomeHalo {
  radius: number
  alpha: number
}

/**
 * The halos rippling `elapsedMs` into the reward: `HOME_PULSE_HALOS`
 * ripples phase-offset around the period, each growing from the hub to
 * its reach while fading to nothing. Pure, so both renderers (and the
 * tests) see the same ripples.
 */
export function homeHalosAt(homeRadius: number, elapsedMs: number): HomeHalo[] {
  const halos: HomeHalo[] = []
  for (let i = 0; i < HOME_PULSE_HALOS; i += 1) {
    const t = (elapsedMs / HOME_PULSE_PERIOD_MS + i / HOME_PULSE_HALOS) % 1
    halos.push({
      radius: homeRadius * (1 + (HOME_HALO_REACH - 1) * t),
      alpha: HOME_HALO_ALPHA * (1 - t),
    })
  }
  return halos
}

/**
 * The hub's breathing radius `elapsedMs` into the reward: at rest at
 * zero, fullest half a period in, back at rest each period. Pure, like
 * {@link homeHalosAt}.
 */
export function homeBreathedRadius(homeRadius: number, elapsedMs: number): number {
  const breathe = 1 + (HOME_BREATHE / 2) * (1 - Math.cos((elapsedMs / HOME_PULSE_PERIOD_MS) * TAU))
  return homeRadius * breathe
}
