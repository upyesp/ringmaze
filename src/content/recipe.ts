/**
 * The Maze language's shared recipe (spec: `docs/maze-language.md`):
 * the fixed shapes every Maze wears — wall radii, Pocket lips, Paddle
 * spans, the frame's centre and Spout. Files carry *placement*; this
 * module carries *shape*. The generator builds its Mazes from these
 * same constants, so the authoring path and the file loader cannot
 * drift apart (ADR 0020).
 */
export const RECIPE = {
  centre: { x: 281.25, y: 340 },
  spout: { x: 281.25, y: 96 },
  innermostWall: 70,
  innerOuterWall: 130,
  outerInnerWall: 150,
  rim: 220,
  homeRadius: 20,
  rimPocket: { halfAngle: 0.09, innerRadius: 150, outerRadius: 220 },
  hubPocket: { halfAngle: 0.35, innerRadius: 20, outerRadius: 88 },
  // The Outer Paddle likewise spans the channel's full radial width:
  // its inner end (at radius 152) buries into the Inner Ring's outer
  // wall face, so a Ball pressed against a Blocker's lip by the turning
  // Paddle has nowhere to slip — not under the end, not past the tip
  // (ADR 0024's squeeze needs a Paddle that can actually pin).
  outerPaddle: { innerRadius: 152, outerRadius: 240 },
  // The Inner Paddle reaches across the Moat's full width. The tip end
  // (at radius 144, its body spanning 141–147) stops one unit short of
  // the Outer Ring's inner wall body (148–152) — a Moat Ball rests no
  // deeper than the wall's moat face (148), so its centre never passes
  // 141 and the sweep reaches every Moat rest. The physics body skips
  // the one wall band the face crosses — the Inner Ring's own outer
  // wall (128–132) is cut out of the body as a slot — because a face
  // that reaches into a wall band wedges the Ball in the corner the
  // face and wall form, and the carry's seat breaks (ADR 0023). A Ball
  // resting in a Blocker (against the same wall's channel face, 152) stays
  // beyond the tip's reach: the sweep rescues the Moat, never the
  // Channel.
  innerPaddle: { innerRadius: 74, outerRadius: 144 },
  trap: { innerRadius: 160, outerRadius: 210 },
} as const

/**
 * The Jump's Ramp shape (spec: "Jumps"): the climb's arc length in
 * radians, how far it rises inward, and the channel floor it sits in
 * (the Inner Ring's outer wall face). The Chasm's width is *not* a
 * recipe shape — a file's `jump from A to B` line carries the gap, and
 * the loader derives it from the two degrees. (The generator's tuned
 * default gap is 0.19 rad; the recipe keeps only the Ramp.)
 */
export const JUMP_RAMP_SPAN_RAD = 0.22
export const JUMP_RISE_UNITS = 12
export const JUMP_FLOOR_RADIUS = RECIPE.innerOuterWall
