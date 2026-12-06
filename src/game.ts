import Phaser from 'phaser'
import { RingMazeApp } from './session/app'
import { playedMazes } from './content/played-mazes'
import { mountCoach } from './presentation/coach-screen'
import { mountGallery } from './presentation/gallery-screen'
import { createBrowserProgressAdapter } from './presentation/browser-progress'
import { DebugScene, type RingMazeDebugUiState } from './presentation/debug-scene'

export type { RingMazeDebugUiState }
import { ProgressStore } from './session/progress'
import type { SessionSnapshot } from './session/snapshot'
import { STAGE_HEIGHT, STAGE_WIDTH } from './session/stage'

/**
 * Read-only debug hook for the smoke check (not user-facing). The smoke
 * check reads snapshots while driving real pointer events through the
 * running game; it never drives the app directly.
 */
export interface RingMazeDebugHook {
  /** The open Attempt's snapshot, or null while the Gallery is showing. */
  getSnapshot(): SessionSnapshot | null
  /** 'gallery' at the home screen; the open Attempt's phase otherwise. */
  getPhase(): SessionSnapshot['phase']
  /** The open Maze's position in the played set, or null at the Gallery. */
  getOpenIndex(): number | null
  /** The HUD's Hint button and first-use dialog, as drawn (read-only). */
  getUiState(): RingMazeDebugUiState
}

declare global {
  interface Window {
    __ringmazeDebug?: RingMazeDebugHook
  }
}

export function createGame(parent: HTMLElement, galleryRoot: HTMLElement, coachRoot: HTMLElement): Phaser.Game {
  // The gallery is the home screen (ticket #9): the app owns Maze choice
  // and progression; device progress flows through the browser adapter.
  const app = new RingMazeApp(playedMazes(), new ProgressStore(createBrowserProgressAdapter()))
  const gallery = mountGallery(galleryRoot, app)
  const coach = mountCoach(coachRoot, app)
  const sync = (): void => {
    galleryRoot.hidden = app.phase !== 'gallery'
    // The coach prompts ride the same change signal (ticket #15): a step
    // change (or the flag landing) re-renders the overlay.
    coach.refresh()
    // Returning home re-reads bests and unlocks: new Stars may have landed.
    gallery.refresh()
  }
  app.onChange = sync
  sync()
  const scene = new DebugScene(app)
  window.__ringmazeDebug = {
    getSnapshot: () => app.session?.snapshot ?? null,
    getPhase: () => app.phase,
    getOpenIndex: () => app.openIndex,
    getUiState: () => scene.uiDebugState(),
  }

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
    scene: [scene],
  })
}
