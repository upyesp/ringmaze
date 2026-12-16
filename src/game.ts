import Phaser from 'phaser'
import { RingMazeApp } from './session/app'
import { dayRegistry, playedMazes } from './content/played-mazes'
import { mountCoach } from './presentation/coach-screen'
import { mountGallery } from './presentation/gallery-screen'
import { mountSettings } from './presentation/settings-screen'
import { createBrowserProgressAdapter } from './presentation/browser-progress'
import { createBrowserVerifyExecutor } from './presentation/browser-verify-executor'
import { copyText } from './presentation/clipboard'
import { createBrowserThemeDom } from './presentation/browser-theme'
import { createWebAudioBackend } from './presentation/browser-audio'
import { ThemeController } from './presentation/theme'
import { SoundEngine } from './presentation/sound-engine'
import { GameScene, type RingMazeDebugUiState } from './presentation/game-scene'
import { mountEditor } from './presentation/editor-screen'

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
  /** The open Attempt's Day Maze's day number, or null when none is open. */
  getOpenDay(): number | null
  /** The HUD's Hint button, first-use dialog, theme and motion flag (read-only). */
  getUiState(): RingMazeDebugUiState
  /** Where Phaser maps pointers through, in page coordinates (read-only). */
  getCanvasBounds(): { x: number; y: number; width: number; height: number }
  /** The editor flow's state and the draft's file text, when the
   * editor is open (read-only; the smoke/e2e check reads the draft's
   * placement — a dragged part's whole degree, a parse-valid file). */
  getEditorState(): { phase: string; customId: string | null; name: string | null; fileText: string | null; selected: { kind: string; index: number } | null }
}

declare global {
  interface Window {
    __ringmazeDebug?: RingMazeDebugHook
  }
}

export function createGame(parent: HTMLElement, galleryRoot: HTMLElement, coachRoot: HTMLElement, editorRoot: HTMLElement): Phaser.Game {
  // The gallery is the home screen (ticket #9): the app owns Maze choice
  // and progression; device progress flows through the browser adapter.
  // Preferences (theme, sound) ride the same adapter under their own
  // versioned key (ADR 0011), and the theme controller applies the
  // palette to the DOM and the scene before anything renders.
  const adapter = createBrowserProgressAdapter()
  // The Custom Mazes' flows (ADR 0022) verify in a Worker: the solver is
  // a synchronous CPU-bound search, so off the main thread is how
  // "Verifying…" stays cancelable with a responsive UI (spec #41).
  // The session layer stays DOM-free — this is its one composition knob.
  const app = new RingMazeApp(playedMazes(), new ProgressStore(adapter), {
    verifyExecutor: createBrowserVerifyExecutor(),
    // The Day registry (ADR 0025): what the Gallery's Puzzle of the Day
    // card opens (ticket #79) and what the gallery section leads with —
    // dated by the device's UTC clock; the shipped app has no date
    // override (tests drive the injected clock).
    days: dayRegistry,
  })
  const preferences = new PreferencesStore(adapter)
  const theme = new ThemeController(preferences, createBrowserThemeDom())
  // The audio engine (ticket #14): presentation-side, driven by the
  // Session's event stream and the Ball's snapshot; the persisted
  // toggle seeds its mute state.
  const audio = new SoundEngine(createWebAudioBackend(), { enabled: preferences.sound })
  const settings = mountSettings(galleryRoot, {
    controller: theme,
    sound: {
      enabled: () => audio.enabled,
      setEnabled: (on) => {
        // Persist (PreferencesStore) and apply (engine) together; the
        // enabling click is itself a user gesture, so the context may
        // start right here when sound was off until now.
        preferences.setSound(on)
        audio.setEnabled(on)
        if (on) {
          audio.unlock()
        }
      },
    },
    resetProgress: () => app.resetProgress(),
  })
  const gallery = mountGallery(galleryRoot, app, { settings, copyText: (text) => copyText(text) })
  const coach = mountCoach(coachRoot, app)
  // The editor screen (ticket #50): the authoring flow's DOM — the
  // Template picker, the board, the save dialog. Its change signal is
  // the flow's own (the gate's verdicts announce through it); the app's
  // onChange keeps driving the gallery and the game scene.
  const editor = mountEditor(editorRoot, app)
  const sync = (): void => {
    const atGallery = app.phase === 'gallery'
    const editorOpen = app.editor.state.phase !== 'closed'
    galleryRoot.hidden = !atGallery || editorOpen
    editorRoot.hidden = !editorOpen
    if (!atGallery) {
      // Leaving the Gallery takes the sheet with it (a modal dialog would
      // otherwise outlive the screen that opened it).
      settings.close()
    }
    // The coach prompts ride the same change signal (ticket #15): a step
    // change (or the flag landing) re-renders the overlay.
    coach.refresh()
    // While the editor is open it is the visible screen: refresh it and
    // skip the hidden gallery's rebuild (a full card re-render per
    // snapped degree-step would be waste). Returning home re-reads
    // bests and unlocks: new Stars may have landed. On the close
    // transition the editor gets one last refresh: emptying its panel
    // and closing its save dialog is the editor's own cleanup, and a
    // modal dialog left open would intercept every click on the gallery
    // (the verified verdict closes the flow while the dialog is up).
    if (editorOpen) {
      editor.refresh()
    } else {
      if (editorWasOpen) {
        editor.refresh()
      }
      gallery.refresh()
    }
    editorWasOpen = editorOpen
  }
  let editorWasOpen = false
  app.onChange = sync
  app.editor.onChange = sync
  sync()
  // Browsers start audio only after a user gesture (spec: "started on
  // the first user gesture"): the capture listener runs synchronously
  // inside the first one, wherever it lands — a gallery card, a canvas
  // drag, the Spout tap whose 'released' event then plays — and
  // removes itself once the unlock has happened. While sound is off
  // the listener stays (the engine defers the unlock; the toggle's
  // click unlocks on its own).
  const unlockOnGesture = (): void => {
    audio.unlock()
    if (audio.unlocked) {
      document.removeEventListener('pointerdown', unlockOnGesture, true)
    }
  }
  document.addEventListener('pointerdown', unlockOnGesture, true)
  const scene = new GameScene(app, theme, audio)
  window.__ringmazeDebug = {
    getSnapshot: () => app.session?.snapshot ?? null,
    getPhase: () => app.phase,
    getOpenIndex: () => app.openIndex,
    getOpenDay: () => app.openDay,
    getUiState: () => scene.uiDebugState(),
    getCanvasBounds: () => {
      const bounds = scene.scale.canvasBounds
      return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    },
    getEditorState: () => {
      const state = app.editor.state
      if (state.phase === 'editing') {
        return {
          phase: state.phase,
          customId: state.customId,
          name: state.draft.file.meta.name ?? null,
          fileText: app.editor.currentFileText(),
          selected: state.selected,
        }
      }
      return { phase: state.phase, customId: null, name: null, fileText: null, selected: null }
    },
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
