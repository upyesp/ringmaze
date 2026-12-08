import type { MazeModel, Vec2 } from '../content/maze'
import { polarPoint, wrapToPi } from '../session/geometry'

/**
 * How the Maze's fixed parts are marked, shared by the play scene and
 * the Gallery's previews: the Spout's tail.
 *
 * Pure geometry — no Phaser, no DOM — so what the player reads from it
 * is pinned headlessly in tests/maze-markings.test.ts and the two
 * renderers only draw what this module works out: the Spout's tail
 * points where the Ball goes, not straight down.
 */

/**
 * Where the Spout's tail ends: on the Rim, at the rim Pocket the entry
 * drop comes to rest at.
 *
 * The Spout's cup launches the Ball toward increasing angle (clockwise on
 * screen), and the first fixed thing that way round is the rim Pocket's
 * counter-clockwise lip, which catches the Ball and holds it there — so
 * that is the Pocket the tail points at. A rim Pocket on the
 * counter-clockwise side, which some Tiers add as an alternate drop point
 * the entry drop never reaches, is passed over. With no rim Pocket
 * clockwise of the Spout the tail hangs straight down from it, as it
 * always did.
 */
export function spoutTailEnd(maze: MazeModel): Vec2 {
  const { centre, spout } = maze
  const spoutPolar = Math.atan2(spout.y - centre.y, spout.x - centre.x)
  const rim = maze.outer.outerWall.radius
  let clockwise = Infinity
  for (const pocket of maze.pockets) {
    // A rim Pocket reaches the Rim; the hub Pocket's chute does not.
    if (pocket.outerRadius < rim) {
      continue
    }
    const turn = wrapToPi(pocket.angle - spoutPolar)
    if (turn > 0 && turn < clockwise) {
      clockwise = turn
    }
  }
  return polarPoint(centre, rim, spoutPolar + (Number.isFinite(clockwise) ? clockwise : 0))
}
