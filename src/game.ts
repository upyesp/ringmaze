import Phaser from 'phaser'
import { firstPlayedMaze } from './content/played-mazes'
import { createBrowserProgressAdapter } from './presentation/browser-progress'
import { DebugScene } from './presentation/debug-scene'
import { GameSession } from './session/game-session'
import { mazeStorageKey, ProgressStore } from './session/progress'
import type { SessionSnapshot } from './session/snapshot'
import { STAGE_HEIGHT, STAGE_WIDTH } from './session/stage'

/**
 * Read-only debug hook for the smoke check (not user-facing). The smoke
 * check reads snapshots while driving real pointer events through the
 * running game; it never drives the Session directly.
 */
export interface RingMazeDebugHook {
  getSnapshot(): SessionSnapshot
}

declare global {
  interface Window {
    __ringmazeDebug?: RingMazeDebugHook
  }
}

export function createGame(parent: HTMLElement): Phaser.Game {
  // Real content plays (ticket #8): the first curated Maze, with its
  // checked-in pars, and device progress through the browser adapter.
  // The gallery ticket brings Maze choice; the hand-made Maze stays the
  // physics spike's dev fixture, out of the played set.
  const played = firstPlayedMaze()
  const progress = new ProgressStore(createBrowserProgressAdapter())
  const session = new GameSession(played.maze, {
    pars: played.curated.pars,
    // The Timer, when the Maze's Tier has one: the curated entry's
    // timerMs, derived once by timerFor (one source of truth).
    timerMs: played.curated.timerMs,
    progress,
    mazeKey: mazeStorageKey(played.curated.tier, played.curated.seed),
  })
  window.__ringmazeDebug = { getSnapshot: () => session.snapshot }

  return new Phaser.Game({
    type: Phaser.AUTO,
    width: STAGE_WIDTH,
    height: STAGE_HEIGHT,
    parent,
    backgroundColor: '#0b1317',
    scale: {
      // Uniform scale, centred and letterboxed inside its parent box.
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [new DebugScene(session)],
  })
}
