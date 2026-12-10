import { describe, expect, it } from 'vitest'
import {
  HOME_BREATHE,
  HOME_HALO_ALPHA,
  HOME_HALO_REACH,
  HOME_PULSE_HALOS,
  HOME_PULSE_PERIOD_MS,
  homeBreathedRadius,
  homeHalosAt,
} from '../src/presentation/home-pulse'

/** The hub radius the maths is sampled at (Warm-Up 4's is 20). */
const R = 20

describe('the Home reward pulse', () => {
  it('ripples HOME_PULSE_HALOS halos, phase-offset around the period', () => {
    const halos = homeHalosAt(R, 0)
    expect(halos).toHaveLength(HOME_PULSE_HALOS)
    // The first starts at the hub at its full strength; the second
    // starts half a period ahead of it — further out and fainter.
    expect(halos[0]!.radius).toBeCloseTo(R, 6)
    expect(halos[0]!.alpha).toBeCloseTo(HOME_HALO_ALPHA, 6)
    expect(halos[1]!.radius).toBeCloseTo(R * (1 + (HOME_HALO_REACH - 1) / 2), 6)
    expect(halos[1]!.alpha).toBeCloseTo(HOME_HALO_ALPHA / 2, 6)
  })

  it('each halo grows to its reach as it fades, then the pulse loops', () => {
    // Three quarters of a period in: the first ripple is most of the
    // way out and nearly gone; its phase-offset partner is a quarter
    // period into its own.
    const halos = homeHalosAt(R, HOME_PULSE_PERIOD_MS * 0.75)
    expect(halos[0]!.radius).toBeCloseTo(R * (1 + (HOME_HALO_REACH - 1) * 0.75), 6)
    expect(halos[0]!.alpha).toBeCloseTo(HOME_HALO_ALPHA * 0.25, 6)
    expect(halos[1]!.radius).toBeCloseTo(R * (1 + (HOME_HALO_REACH - 1) * 0.25), 6)
    expect(halos[1]!.alpha).toBeCloseTo(HOME_HALO_ALPHA * 0.75, 6)
    // One period on, the first ripple is back at the hub at full
    // strength: the pulse loops, restarting every period.
    const wrapped = homeHalosAt(R, HOME_PULSE_PERIOD_MS)
    expect(wrapped[0]!.radius).toBeCloseTo(R, 6)
    expect(wrapped[0]!.alpha).toBeCloseTo(HOME_HALO_ALPHA, 6)
    expect(homeHalosAt(R, HOME_PULSE_PERIOD_MS * 2.5)[0]!.alpha).toBeCloseTo(HOME_HALO_ALPHA / 2, 6)
  })

  it('breathes from rest, fullest half a period in, at rest each period', () => {
    expect(homeBreathedRadius(R, 0)).toBeCloseTo(R, 6)
    expect(homeBreathedRadius(R, HOME_PULSE_PERIOD_MS / 2)).toBeCloseTo(R * (1 + HOME_BREATHE), 6)
    expect(homeBreathedRadius(R, HOME_PULSE_PERIOD_MS)).toBeCloseTo(R, 6)
  })
})
