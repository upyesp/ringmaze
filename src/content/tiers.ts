/**
 * Tier rules (spec: "Content pipeline — Tier rules"): Warm-Up has no Traps
 * or Timer and the fewest Gates and Pockets; Traps adds Traps; Against the
 * Clock adds the Timer. Gate and Pocket counts rise with Tier within these
 * generator ranges; the generator samples each count uniformly in its
 * Tier's range.
 *
 * These ranges are the contract between difficulty and variety: wider
 * ranges give the generator room to vary Mazes inside a Tier, while the
 * monotonic rise (pinned by tests) keeps Tiers ordered.
 */

/** One of three groups of ten Mazes of increasing difficulty. */
export type Tier = 'warm-up' | 'traps' | 'against-the-clock'

/** The Tiers in progression order. */
export const TIERS: readonly Tier[] = ['warm-up', 'traps', 'against-the-clock']

/** An inclusive integer count range the generator samples in. */
export interface CountRange {
  readonly min: number
  readonly max: number
}

/** The feature counts and mechanics a Tier asks of the generator. */
export interface TierRules {
  /** Display label (Tier names are content, not modelled further). */
  readonly label: string
  /** Whether Mazes of this Tier carry a Timer. */
  readonly timer: boolean
  /** Entry Gates in the rim (the Outer Ring's outer wall). */
  readonly rimGates: CountRange
  /** Gates in the moat's outer wall: Transfer Gates and the return path. */
  readonly moatGates: CountRange
  /** Gates in the moat's inner wall; each coincides with a moat-wall Gate. */
  readonly transferGates: CountRange
  /** Gates in the innermost wall, through which the Ball reaches Home. */
  readonly homeGates: CountRange
  /** Fixed Pockets: the rim Pocket, the hub Pocket, and extras. */
  readonly pockets: CountRange
  /** Traps (all in the Outer Ring; Warm-Up has none). */
  readonly traps: CountRange
}

export const TIER_RULES: Record<Tier, TierRules> = {
  'warm-up': {
    label: 'Warm-Up',
    timer: false,
    rimGates: { min: 2, max: 3 },
    moatGates: { min: 2, max: 3 },
    transferGates: { min: 1, max: 1 },
    homeGates: { min: 1, max: 1 },
    pockets: { min: 2, max: 2 },
    traps: { min: 0, max: 0 },
  },
  traps: {
    label: 'Traps',
    timer: false,
    rimGates: { min: 3, max: 4 },
    moatGates: { min: 3, max: 4 },
    transferGates: { min: 1, max: 2 },
    homeGates: { min: 1, max: 2 },
    pockets: { min: 2, max: 3 },
    traps: { min: 1, max: 2 },
  },
  'against-the-clock': {
    label: 'Against the Clock',
    timer: true,
    rimGates: { min: 4, max: 5 },
    moatGates: { min: 4, max: 4 },
    transferGates: { min: 2, max: 3 },
    homeGates: { min: 1, max: 2 },
    pockets: { min: 3, max: 3 },
    traps: { min: 2, max: 3 },
  },
}
