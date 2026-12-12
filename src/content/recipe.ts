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
  outerPaddle: { innerRadius: 154, outerRadius: 240 },
  innerPaddle: { innerRadius: 74, outerRadius: 126 },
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
