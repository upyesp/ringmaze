/**
 * Throwaway: measure how far a fresh solve drifts from the checked-in
 * Route and pars on THIS platform (issue #33). Prints one line per Maze
 * that drifted and a summary; asserts nothing so it always reports.
 */
import { describe, it } from 'vitest'
import { playedMazes } from '../src/content/played-mazes'
import { verifySeed } from '../src/content/verify'

describe('drift probe', () => {
  it('reports the worst drift per Maze', { timeout: 600_000 }, () => {
    let worstRotation = 0
    let worstPars = 0
    let worstTime = 0
    let structureMismatches = 0
    for (const played of playedMazes()) {
      const solved = verifySeed(played.curated.seed, played.curated.tier)
      if (solved === null) {
        console.log(`[DRIFT] ${played.curated.tier}:${played.curated.seed} DID NOT SOLVE`)
        continue
      }
      const freshRoute = solved.route
      const checkedIn = played.route
      if (freshRoute.steps.length !== checkedIn.steps.length) {
        structureMismatches += 1
        console.log(
          `[DRIFT] ${played.curated.tier}:${played.curated.seed} STRUCTURE step count ${checkedIn.steps.length} -> ${freshRoute.steps.length}`,
        )
      }
      let rotation = 0
      for (let index = 0; index < Math.min(freshRoute.steps.length, checkedIn.steps.length); index++) {
        const a = freshRoute.steps[index]!
        const b = checkedIn.steps[index]!
        if (a.ring !== b.ring || a.wall !== b.wall || a.gateIndex !== b.gateIndex || a.role !== b.role) {
          structureMismatches += 1
          console.log(
            `[DRIFT] ${played.curated.tier}:${played.curated.seed} STRUCTURE step ${index} ${b.ring}/${b.wall}/${b.gateIndex}/${b.role} -> ${a.ring}/${a.wall}/${a.gateIndex}/${a.role}`,
          )
        }
        rotation = Math.max(rotation, Math.abs(a.rotation - b.rotation))
      }
      const pars = Math.abs(solved.pars.rotationPar - played.curated.pars.rotationPar)
      const time = Math.abs(solved.pars.solveTimeParMs - played.curated.pars.solveTimeParMs)
      worstRotation = Math.max(worstRotation, rotation)
      worstPars = Math.max(worstPars, pars)
      worstTime = Math.max(worstTime, time)
      console.log(
        `[DRIFT] ${played.curated.tier}:${played.curated.seed} rotation ${rotation.toExponential(3)} par ${pars.toExponential(3)} time ${time.toFixed(3)} ms steps ${checkedIn.steps.length}`,
      )
    }
    console.log(`[DRIFT] worstRotation ${worstRotation.toExponential(3)}`)
    console.log(`[DRIFT] worstPar ${worstPars.toExponential(3)}`)
    console.log(`[DRIFT] worstTime ${worstTime.toFixed(3)} ms`)
    console.log(`[DRIFT] structureMismatches ${structureMismatches}`)
  })
})
