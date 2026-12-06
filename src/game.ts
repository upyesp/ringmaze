import Phaser from 'phaser'
import { createHandmadeMaze } from './content/maze'
import { DebugScene } from './presentation/debug-scene'
import { GameSession } from './session/game-session'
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
  const session = new GameSession(createHandmadeMaze())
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
