/**
 * Tier rules (spec: "Content pipeline — Tier rules"): Warm-Up has no Traps
 * or Timer and the fewest Gates and Pockets; Traps adds Traps; Against the
 * Clock adds the Timer; Dense pushes the existing counts harder (more
 * Gates, Transfers, Traps and a fourth Pocket, still no Timer); Ramps adds
 * the first new physics — a Ramp/Chasm pair on each carry side, so every
 * Route's carry crosses a Chasm (ADR 0017); Black Hole replaces gravity
 * with a constant pull toward the Maze's centre (ADR 0018). Gate and
 * Pocket counts rise with Tier within these generator ranges; the
 * generator samples each count uniformly in its Tier's range.
 *
 * These ranges are the contract between difficulty and variety: wider
 * ranges give the generator room to vary Mazes inside a Tier, while the
 * monotonic rise (pinned by tests) keeps Tiers ordered.
 */

/** One of six groups of ten Mazes of increasing difficulty. */
export type Tier = 'warm-up' | 'traps' | 'against-the-clock' | 'dense' | 'ramps' | 'black-hole'

/** The Tiers in progression order. */
export const TIERS: readonly Tier[] = [
  'warm-up',
  'traps',
  'against-the-clock',
  'dense',
  'ramps',
  'black-hole',
]

/** An inclusive integer count range the generator samples in. */
export interface CountRange {
  readonly min: number
  readonly max: number
}

/** How a Tier's gravity pulls the Ball (GLOSSARY: Black Hole). */
export type GravityMode = 'down' | 'radial'

/** The feature counts and mechanics a Tier asks of the generator. */
export interface TierRules {
  /** Display label (Tier names are content, not modelled further). */
  readonly label: string
  /** Whether Mazes of this Tier carry a Timer. */
  readonly timer: boolean
  /** How the Ball is pulled (GLOSSARY: Black Hole — the final Tier's pull). */
  readonly gravity: GravityMode
  /** Ramp/Chasm pairs, one per carry side (GLOSSARY: Ramp, Chasm, Jump). */
  readonly jumps: CountRange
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
    gravity: 'down',
    jumps: { min: 0, max: 0 },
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
    gravity: 'down',
    jumps: { min: 0, max: 0 },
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
    gravity: 'down',
    jumps: { min: 0, max: 0 },
    rimGates: { min: 4, max: 5 },
    moatGates: { min: 4, max: 5 },
    transferGates: { min: 2, max: 3 },
    homeGates: { min: 1, max: 2 },
    pockets: { min: 3, max: 3 },
    traps: { min: 2, max: 3 },
  },
  dense: {
    label: 'Dense',
    timer: false,
    gravity: 'down',
    jumps: { min: 0, max: 0 },
    rimGates: { min: 4, max: 5 },
    moatGates: { min: 4, max: 5 },
    transferGates: { min: 3, max: 3 },
    homeGates: { min: 2, max: 2 },
    pockets: { min: 3, max: 4 },
    traps: { min: 3, max: 3 },
  },
  ramps: {
    label: 'Ramps',
    timer: false,
    gravity: 'down',
    // Exactly one pair per carry side (ADR 0017): whichever direction the
    // solver's carry takes, it crosses a Chasm — the Jump is mandatory.
    jumps: { min: 2, max: 2 },
    rimGates: { min: 4, max: 5 },
    moatGates: { min: 4, max: 5 },
    transferGates: { min: 3, max: 3 },
    // One home Gate, so the chute ending is the only way Home.
    homeGates: { min: 1, max: 1 },
    pockets: { min: 3, max: 3 },
    traps: { min: 3, max: 3 },
  },
  'black-hole': {
    label: 'Black Hole',
    timer: false,
    gravity: 'radial',
    jumps: { min: 0, max: 0 },
    rimGates: { min: 4, max: 5 },
    moatGates: { min: 4, max: 5 },
    // One Transfer passage: with a single aligned drop line, the home
    // Gate's placement can be exact relative to it (see the generator's
    // lag rule) — the Tier's difficulty is the pull, not the counts.
    transferGates: { min: 1, max: 1 },
    // One home Gate, so the chute ending is the only way Home.
    homeGates: { min: 1, max: 1 },
    pockets: { min: 3, max: 3 },
    traps: { min: 3, max: 3 },
  },
}
