import Phaser from 'phaser'
import { RingMazeApp } from './session/app'
import { playedMazes } from './content/played-mazes'
import { mountCoach } from './presentation/coach-screen'
import { mountGallery } from './presentation/gallery-screen'
import { mountSettings } from './presentation/settings-screen'
import { createBrowserProgressAdapter } from './presentation/browser-progress'
import { createBrowserThemeDom } from './presentation/browser-theme'
import { ThemeController } from './presentation/theme'
import { DebugScene, type RingMazeDebugUiState } from './presentation/debug-scene'

export type { RingMazeDebugUiState }
import { PreferencesStore } from './session/preferences'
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
  /** The HUD's Hint button, first-use dialog, theme and motion flag (read-only). */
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
  // Preferences (theme, sound) ride the same adapter under their own
  // versioned key (ADR 0010), and the theme controller applies the
  // palette to the DOM and the scene before anything renders.
  const adapter = createBrowserProgressAdapter()
  const app = new RingMazeApp(playedMazes(), new ProgressStore(adapter))
  const theme = new ThemeController(new PreferencesStore(adapter), createBrowserThemeDom())
  const settings = mountSettings(galleryRoot, {
    controller: theme,
    resetProgress: () => app.resetProgress(),
  })
  const gallery = mountGallery(galleryRoot, app, { settings })
  const coach = mountCoach(coachRoot, app)
  const sync = (): void => {
    const atGallery = app.phase === 'gallery'
    galleryRoot.hidden = !atGallery
    if (!atGallery) {
      // Leaving the Gallery takes the sheet with it (a modal dialog would
      // otherwise outlive the screen that opened it).
      settings.close()
    }
    // The coach prompts ride the same change signal (ticket #15): a step
    // change (or the flag landing) re-renders the overlay.
    coach.refresh()
    // Returning home re-reads bests and unlocks: new Stars may have landed.
    gallery.refresh()
  }
  app.onChange = sync
  sync()
  const scene = new DebugScene(app, theme)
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
    // The scene paints its camera with the active palette's background;
    // this boot value only shows before the scene's first frame.
    backgroundColor: theme.palette.bg,
    scale: {
      // Uniform scale, centred and letterboxed inside its parent box.
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [scene],
  })
}
