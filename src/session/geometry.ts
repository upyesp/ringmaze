/** One full turn, radians: the substrate of every angle in the game. */
export const TAU = Math.PI * 2

/** Wrap an angle to [-π, π), the range atan2 returns. */
export function wrapToPi(angle: number): number {
  let wrapped = angle % TAU
  if (wrapped >= Math.PI) {
    wrapped -= TAU
  }
  if (wrapped < -Math.PI) {
    wrapped += TAU
  }
  return wrapped
}

/** A point at polar (radius, angle) around a centre. */
export function polarPoint(
  centre: { readonly x: number; readonly y: number },
  radius: number,
  angle: number,
): { x: number; y: number } {
  return { x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) }
}
