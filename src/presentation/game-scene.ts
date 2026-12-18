import Phaser from 'phaser'
import {
  arcMinusBands,
  jumpBand,
  jumpBands,
  jumpSurfaceRadius,
  ringAtRadius,
  wallArcs,
  wallArcsMinusBands,
  type AngularSpan,
  type MazeModel,
  type RingId,
  type WallModel,
} from '../content/maze'
import type { Tier } from '../content/tiers'
import { TAU, polarPoint } from '../session/geometry'
import { HINTS_PER_ATTEMPT } from '../session/game-session'
import type { RingMazeApp } from '../session/app'
import type { GameSession } from '../session/game-session'
import type { HintReveal, SessionSnapshot } from '../session/snapshot'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../session/stage'
import type { RouteGateWall } from '../content/solver'
import { blockerCheckerboard, isBlocker, spoutTailEnd } from './maze-markings'
import { BallTrail, GateGlow, gateNearBall, type GateRef } from './scene-fx'
import { hexToInt, type EffectiveTheme, type ThemePalette } from './palette'
import { homeBreathedRadius, homeHalosAt } from './home-pulse'
import type { ThemeController } from './theme'
import type { AudioContextState, SoundEngine } from './sound-engine'
import {
  HUD,
  HUD_READOUTS,
  HINT_DIALOG_PADDING,
  HINT_DIALOG_WIDTH,
  MAZE_DRAW_OFFSET_Y,
  MAZE_TITLE_FONT_SIZE,
  MAZE_TITLE_POINT,
  RESULTS,
  RESULTS_CARD,
  RESULT_ROWS,
  RESULT_TEXT,
  SHARE_NOTICE_FONT_SIZE,
  SHARE_NOTICE_POINT,
  SHARE_GLYPH_SCALE,
  TEXT_FONT_FAMILY,
  TEXT_FONT_SIZE,
  centreOf,
  frameOf,
  hintDialogLayout,
  inMaze,
  onStage,
  pointInRect,
  replayRectFor,
  shareGlyphGroupLayout,
  type HintDialogLayout,
  type StagePoint,
  type StageRect,
} from './layout'
import { browserShareDeps, shareDiagnostics, type ShareDeps } from './share'
import { SHARE_GLYPH_BOX, shareGlyphPrimitives, type SharePlatformFamily } from './share-icons'
import { resultBestLine } from './result-lines'

type TextStyle = Phaser.Types.GameObjects.Text.TextStyle

/** The HUD's Hint button and first-use dialog, as drawn (read-only, for
 * the smoke check's debug hook), plus the theme the scene is drawing
 * with and its reduced-motion flag (ticket #13). */
export interface RingMazeDebugUiState {
  hintButton: { label: string; disabled: boolean; visible: boolean }
  /** The first-use Hint dialog as drawn: its labels, and where its parts
   * ended up on the stage. The panel is sized from its text as the
   * browser really renders it, so the smoke check can pin that the body
   * clears the buttons and the buttons the panel. Null while it is closed. */
  hintDialog: {
    visible: boolean
    confirmLabel: string
    cancelLabel: string
    panel: { readonly top: number; readonly bottom: number } | null
    bodyBottom: number | null
    confirm: StageRect | null
    cancel: StageRect | null
  }
  /** The open Maze's name as drawn under the HUD — "Warm-Up 1", its
   * Gallery card's label. Empty at the Gallery. */
  mazeTitle: string
  /** The effective theme the scene draws with ('light' | 'dark'). */
  theme: EffectiveTheme
  /** The accent the scene currently draws the open Maze with: its
   * Tier's accent from the active palette; the theme accent at the
   * Gallery. */
  accent: string
  /** The OS reduced-motion preference, as the scene honours it. */
  reducedMotion: boolean
  /** The completion celebration, as drawn (spec: "a completion
   * celebration after the thirtieth Maze"). */
  celebration: { visible: boolean }
  /** The sound engine's live state (ticket #14): the toggle, the
   * gesture unlock and the underlying context — for the smoke check to
   * pin that audio starts on the first gesture with no autoplay
   * warnings. */
  sound: {
    readonly enabled: boolean
    readonly unlocked: boolean
    readonly contextState: AudioContextState
  }
  /** The day solve's Share (ADR 0025, ticket #81) as drawn: the
   * button's visibility (solved day Results only), its label, the
   * platform family its glyph is drawn for, and the outcome notice
   * ('Link copied…' / the failure line), null while none is showing. */
  share: {
    readonly visible: boolean
    readonly label: string
    readonly family: SharePlatformFamily
    readonly notice: string | null
    /** Whether the last tap had a device sheet to try, and — where a
     * sheet exists but refused — the refusal's own name. Null before
     * the first Share. */
    readonly sheet: boolean | null
    readonly sheetError: string | null
  }
  /** The HUD read-outs and the card's best line, as drawn (ticket #91):
   * whether the frozen Solve and ★ pace read-outs stand (a solved
   * Results hides both — the card is that screen's single source of
   * truth), and the best line's exact text (empty until a solved
   * Results draws it). */
  results: {
    readonly solveTimeVisible: boolean
    readonly starPaceVisible: boolean
    readonly best: string
  }
}

/** The Spout's pulse: period and amplitude of the breathing radius. */
const SPOUT_PULSE_PERIOD_MS = 1100
const SPOUT_PULSE_AMPLITUDE = 3

/** A scratch canvas's 2d context for measuring text off the labels'
 * rendering contexts: the same font string yields the same metrics
 * here as on a label's own canvas, so nothing on the label — canvas,
 * context or style — is touched mid-measure. Built lazily; null only
 * where a 2d context is unavailable (then the measure falls back). */
let labelMeasureContext: CanvasRenderingContext2D | null | undefined
const textMeasureContext = (): CanvasRenderingContext2D | null => {
  labelMeasureContext ??= document.createElement('canvas').getContext('2d')
  return labelMeasureContext
}

/** The results Stars' reveal: one Star appears every so many ms. */
const STAR_REVEAL_MS = 350
/** The completion celebration's star burst: the ring of stars grows from
 * this radius to its full spread over the duration, then holds with a
 * gentle twinkle (one shot, then still — spec: "a completion celebration
 * after the thirtieth Maze"). Reduced motion draws it landed and still
 * (ADR 0011): the flourish is the animation, the banner is the message.
 */
const CELEBRATION_BURST_INNER_RADIUS = 26
const CELEBRATION_BURST_OUTER_RADIUS = 150
const CELEBRATION_BURST_MS = 900
const CELEBRATION_BURST_STARS = 8
/** The pop burst's span and shape (GLOSSARY: Popped; ADR 0024). */
const POP_BURST_MS = 450
const POP_BURST_DROPS = 8
const POP_BURST_REACH = 26
/** Where the celebration banner sits, in the Maze's own coordinates: over
 * the Maze's lower half, above the results card (which keeps its own
 * Stars and Pars). It moves with the Maze. */
const CELEBRATION_TITLE_POINT = { x: STAGE_WIDTH / 2, y: 430 }
const CELEBRATION_BODY_POINT = { x: STAGE_WIDTH / 2, y: 480 }
/** Where the fail banner sits, in the Maze's own coordinates: under the
 * rim, where no results card is drawn (a failed Attempt shows no card). */
const FAIL_POINT = { x: STAGE_WIDTH / 2, y: 640 }

/** The first-use Hint dialog's copy (spec: "asks for confirmation the
 * first time it is used, explaining the cost"). The panel is sized from
 * it as it really renders, so it can say what it needs to. */
const HINT_DIALOG_TITLE = 'Use a Hint?'
const HINT_DIALOG_BODY =
  'A Hint shows the next Gate to pass and which way to turn.\n\nEach costs a Star (three per Attempt, never below one).'

/**
 * How often the scene makes sure Phaser's pointer mapping still matches
 * the canvas, in ms (see the scene's `keepPointerMappingTrue`).
 */
const POINTER_BOUNDS_REFRESH_MS = 100

/** How a button is drawn: an outline, or filled — the one primary action
 * on screen. */
type ButtonLook = 'outline' | 'primary'

/**
 * The game scene: draws the open Attempt's Maze (arc walls with Gates, Paddles,
 * fixed Pockets, Traps, Home and the Spout) and the Ball, reflecting the
 * Session's snapshot. It holds no rules: it forwards pointer events to the
 * Session in the Maze's own coordinates and redraws from the snapshot every
 * frame; the gallery's screens and the results' navigation are the app's —
 * this scene only calls it (back → Gallery, Next → the following Maze).
 *
 * The Maze is drawn lower than its coordinates say (ADR 0013): everything
 * in the Maze's coordinates goes in `#mazeLayer`, which carries the offset,
 * and every Maze gesture is mapped back through `inMaze`. The layout —
 * where the Maze sits, and every rectangle the player taps around it — is
 * `./layout`, headless-tested; the scene only draws from it.
 */
export class GameScene extends Phaser.Scene {
  readonly #app: RingMazeApp
  /** The Maze's own drawing, in the Maze's coordinates. */
  #mazeGraphics: Phaser.GameObjects.Graphics | undefined
  /** The Maze's layer: its graphics and the texts that belong to the Maze
   * (the fail banner, the celebration), set {@link MAZE_DRAW_OFFSET_Y}
   * lower than their coordinates. */
  #mazeLayer: Phaser.GameObjects.Container | undefined
  /** The stage's chrome, which does not move with the Maze: the HUD's
   * button frames and the results card. */
  #hudGraphics: Phaser.GameObjects.Graphics | undefined
  /** The first-use Hint dialog's dim and panel, above every text object,
   * so it covers all of them. */
  #dialogGraphics: Phaser.GameObjects.Graphics | undefined
  #solveTimeText: Phaser.GameObjects.Text | undefined
  #timerText: Phaser.GameObjects.Text | undefined
  #starPaceText: Phaser.GameObjects.Text | undefined
  #backText: Phaser.GameObjects.Text | undefined
  #mazeTitleText: Phaser.GameObjects.Text | undefined
  #resultStarsText: Phaser.GameObjects.Text | undefined
  #resultTitleText: Phaser.GameObjects.Text | undefined
  #resultDetailText: Phaser.GameObjects.Text | undefined
  #resultBestText: Phaser.GameObjects.Text | undefined
  #nextText: Phaser.GameObjects.Text | undefined
  #replayText: Phaser.GameObjects.Text | undefined
  #galleryText: Phaser.GameObjects.Text | undefined
  #shareText: Phaser.GameObjects.Text | undefined
  #shareNoticeText: Phaser.GameObjects.Text | undefined
  #failText: Phaser.GameObjects.Text | undefined
  #celebrationTitleText: Phaser.GameObjects.Text | undefined
  #celebrationBodyText: Phaser.GameObjects.Text | undefined
  #hintText: Phaser.GameObjects.Text | undefined
  #dialogTitleText: Phaser.GameObjects.Text | undefined
  #dialogBodyText: Phaser.GameObjects.Text | undefined
  #dialogConfirmText: Phaser.GameObjects.Text | undefined
  #dialogCancelText: Phaser.GameObjects.Text | undefined
  /** The theme controller: the palette the scene draws with, the
   * reduced-motion flag, and live re-applications (a theme switch
   * restyles the scene without a reload — the snapshot drawing reads
   * the current palette every frame; the text objects re-colour here). */
  #controller: ThemeController
  #palette: ThemePalette
  /** The audio engine (ticket #14): the scene is the Session's event
   * stream's consumer — it drains once per frame. */
  #sound: SoundEngine
  /** The day solve's Share (ADR 0025, ticket #81): the mechanics and
   * the platform sniff, injected at composition — the browser's real
   * port by default, fakes in any future headless harness. */
  readonly #share: ShareDeps
  /** The Share notice's current semantic, so a theme re-application
   * can re-colour the standing message ('copied' | 'failed' | none). */
  #shareNotice: 'copied' | 'failed' | null = null
  /** True while the first-use Hint dialog is on screen: it owns every
   * gesture until it is answered. */
  #hintDialogOpen = false
  /** The open first-use Hint dialog's layout; null while it is closed. */
  #dialog: HintDialogLayout | null = null
  /** The scene time (ms) the Attempt was seen solving: the Stars
   * animation's start. Null while no solve is on screen. */
  #solvedAtMs: number | null = null
  /** The Attempt this scene last drew: a new one resets the animation
   * clock (Next and Replay open fresh Attempts). */
  #drawnSession: GameSession | null = null
  /** True between a pointer-down on a HUD button and its pointer-up: the
   * events in between are the button's, not the Maze's. */
  #buttonPointerActive = false
  /** When the scene last re-read the canvas's place on the page (scene
   * time, ms). */
  #boundsReadAtMs = Number.NEGATIVE_INFINITY
  /** The Ball's fading trail and the passed Gates' glow (spec story:
   * "Ball trail, Gate glow"): the buffers and their update rules live in
   * scene-fx, headless-tested; the scene only feeds and draws them.
   * Reduced motion (ADR 0011) clears both instead of feeding them. */
  readonly #trail = new BallTrail()
  /** When the current pop burst began (scene time), or null. */
  #popAtMs: number | null = null
  readonly #gateGlow = new GateGlow()

  constructor(app: RingMazeApp, controller: ThemeController, sound: SoundEngine, share: ShareDeps = browserShareDeps()) {
    super('game')
    this.#app = app
    this.#controller = controller
    this.#sound = sound
    this.#share = share
    this.#palette = controller.palette
    controller.onApplied(({ palette }) => {
      this.#palette = palette
      this.#applyTheme()
    })
  }

  /** The accent the open Maze draws with: its Tier's accent (spec: each
   * Tier contributes an accent palette applied on top of the theme),
   * falling back to the theme's own accent when nothing is open. */
  #accent(openTier?: Tier): string {
    return openTier === undefined ? this.#palette.accent : this.#palette.tiers[openTier]
  }

  /** The open Attempt's Tier, or null at the Gallery. */
  #openTier(): Tier | undefined {
    return this.#app.openTier ?? undefined
  }

  /** Re-colour the text objects and the camera: everything that is not
   * redrawn from scratch every frame. */
  #applyTheme(): void {
    const palette = this.#palette
    const accent = this.#accent(this.#openTier())
    this.cameras.main.setBackgroundColor(palette.bg)
    this.#solveTimeText?.setColor(accent)
    this.#timerText?.setColor(palette.fail)
    this.#starPaceText?.setColor(palette.star)
    this.#backText?.setColor(palette.muted)
    this.#mazeTitleText?.setColor(palette.muted)
    this.#resultStarsText?.setColor(palette.star)
    this.#resultTitleText?.setColor(accent)
    this.#resultDetailText?.setColor(palette.muted)
    this.#resultBestText?.setColor(accent)
    // Next is the one filled button, so its label takes the body colour
    // the filled surface is measured against.
    this.#nextText?.setColor(palette.text)
    this.#replayText?.setColor(palette.muted)
    this.#galleryText?.setColor(palette.muted)
    this.#shareText?.setColor(palette.muted)
    this.#shareNoticeText?.setColor(this.#shareNotice === 'failed' ? palette.fail : palette.accent)
    this.#failText?.setColor(palette.fail)
    this.#hintText?.setColor(palette.muted)
    this.#dialogTitleText?.setColor(accent)
    this.#dialogBodyText?.setColor(palette.muted)
    this.#dialogConfirmText?.setColor(palette.muted)
    this.#dialogCancelText?.setColor(palette.muted)
    this.#celebrationTitleText?.setColor(palette.star)
    this.#celebrationBodyText?.setColor(palette.muted)
  }

  create(): void {
    // Three drawing layers, in display-list order. The Maze's layer draws
    // in the Maze's own coordinates, inside a container that sets it
    // MAZE_DRAW_OFFSET_Y lower: what belongs to the Maze moves with it,
    // the fail banner and the celebration included. The stage's chrome —
    // the HUD's button frames, the results card — does not move. The
    // first-use Hint dialog's panel is a layer of its own, created after
    // every other text so its dim covers all of them.
    this.#mazeGraphics = this.add.graphics()
    this.#mazeLayer = this.add.container(0, MAZE_DRAW_OFFSET_Y, [this.#mazeGraphics])
    this.#hudGraphics = this.add.graphics()
    const palette = this.#palette
    const fontFamily = TEXT_FONT_FAMILY
    const textStyle: TextStyle = { fontFamily, fontSize: `${TEXT_FONT_SIZE}px`, color: palette.muted }
    const text = (x: number, y: number, content: string, style: TextStyle, origin: [number, number] = [0, 0]): Phaser.GameObjects.Text =>
      this.add.text(x, y, content, style).setOrigin(origin[0], origin[1])
    /** A button's label, centred in the frame drawn inside its hit area. */
    const buttonLabel = (hit: StageRect, content: string, style: TextStyle = textStyle): Phaser.GameObjects.Text => {
      const centre = centreOf(frameOf(hit))
      return text(centre.x, centre.y, content, style, [0.5, 0.5])
    }
    /** A results row, centred, its top at `top`. */
    const row = (top: number, style: TextStyle): Phaser.GameObjects.Text => text(STAGE_WIDTH / 2, top, '', style, [0.5, 0])

    const accent = this.#accent(this.#openTier())
    // The HUD's read-outs (spec: "HUD — Solve Time, live star-pace, Timer
    // countdown"), one calm header with Back (ticket C3): the placement
    // is the layout's HUD_READOUTS — right-aligned to the results card's
    // right edge, the first line on the Back row's line, one pitch per
    // read-out — the same values the pixels e2e derives its strips and
    // marks from.
    this.#solveTimeText = text(HUD_READOUTS.rightEdge, HUD_READOUTS.lineYs[0], '', { ...textStyle, color: accent }, [1, 0.5])
    this.#starPaceText = text(HUD_READOUTS.rightEdge, HUD_READOUTS.lineYs[1], '', { ...textStyle, color: palette.star }, [1, 0.5])
    this.#timerText = text(HUD_READOUTS.rightEdge, HUD_READOUTS.lineYs[2], '', { ...textStyle, color: palette.fail }, [1, 0.5])
    this.#backText = buttonLabel(HUD.back, '← Back')
    this.#hintText = buttonLabel(HUD.hint, '')
    // The open Maze's name, under the HUD: which Maze this is, without
    // going back to the Gallery to look.
    this.#mazeTitleText = text(MAZE_TITLE_POINT.x, MAZE_TITLE_POINT.y, '', {
      ...textStyle,
      fontSize: `${MAZE_TITLE_FONT_SIZE}px`,
    })

    // The results, a row each (spec: "Results — animated Stars, Solve
    // Time and Rotation against Pars, Hints used, best markers").
    this.#resultStarsText = row(RESULT_ROWS.stars, { fontFamily, fontSize: `${RESULT_TEXT.stars}px`, color: palette.star })
    this.#resultTitleText = row(RESULT_ROWS.title, {
      fontFamily,
      fontSize: `${RESULT_TEXT.title}px`,
      fontStyle: 'bold',
      color: accent,
    })
    this.#resultDetailText = row(RESULT_ROWS.detail, { ...textStyle, fontSize: `${RESULT_TEXT.detail}px` })
    this.#resultBestText = row(RESULT_ROWS.best, { ...textStyle, fontSize: `${RESULT_TEXT.best}px`, color: accent })
    this.#nextText = buttonLabel(RESULTS.next, 'Next', { ...textStyle, fontStyle: 'bold', color: palette.text })
    this.#replayText = buttonLabel(RESULTS.replay, 'Replay')
    this.#galleryText = buttonLabel(RESULTS.gallery, 'Gallery')
    this.#shareText = buttonLabel(RESULTS.share, 'Share')
    // The Share's outcome notice (ticket #81): a stage-level line under
    // the Maze — the band the fail banner speaks from, which a solved
    // Attempt never uses — shown until the Attempt changes.
    this.#shareNoticeText = text(SHARE_NOTICE_POINT.x, SHARE_NOTICE_POINT.y, '', {
      fontFamily,
      fontSize: `${SHARE_NOTICE_FONT_SIZE}px`,
      color: accent,
    }, [0.5, 0])
    this.#shareNoticeText.setVisible(false)

    // What belongs to the Maze: the fail banner and the celebration, in
    // the Maze's coordinates, moving with it.
    this.#failText = text(FAIL_POINT.x, FAIL_POINT.y, '', { fontFamily, fontSize: '44px', color: palette.fail }, [0.5, 0.5])
    this.#celebrationTitleText = text(
      CELEBRATION_TITLE_POINT.x,
      CELEBRATION_TITLE_POINT.y,
      '',
      { fontFamily, fontSize: '56px', color: palette.star },
      [0.5, 0.5],
    )
    this.#celebrationBodyText = text(CELEBRATION_BODY_POINT.x, CELEBRATION_BODY_POINT.y, '', textStyle, [0.5, 0.5])
    this.#mazeLayer.add([this.#failText, this.#celebrationTitleText, this.#celebrationBodyText])

    // The first-use Hint dialog's panel and its texts; placed when it opens.
    this.#dialogGraphics = this.add.graphics()
    this.#dialogTitleText = text(0, 0, '', { fontFamily, fontSize: '34px', color: accent }, [0.5, 0])
    this.#dialogBodyText = text(0, 0, '', { ...textStyle, align: 'center', wordWrap: { width: HINT_DIALOG_WIDTH - 2 * HINT_DIALOG_PADDING } }, [0.5, 0])
    this.#dialogConfirmText = text(0, 0, 'Use Hint', textStyle, [0.5, 0.5])
    this.#dialogCancelText = text(0, 0, 'Not now', textStyle, [0.5, 0.5])
    this.#setDialogVisible(false)
    // The camera background and the text colours: one path, so a theme
    // application that lands after boot restyles the scene too.
    this.#applyTheme()

    this.input.on(
      Phaser.Input.Events.POINTER_DOWN,
      (pointer: Phaser.Input.Pointer) => {
        const session = this.#app.session
        if (session === null) {
          return
        }
        // The HUD is drawn on the stage, so its hit tests read the stage
        // point; the Maze's gestures are converted below.
        const stage = { x: pointer.x, y: pointer.y }
        if (this.#hintDialogOpen) {
          // The dialog owns every gesture while it is open: nothing
          // behind it turns a Ring or releases the Ball.
          const dialogButton = this.#dialogButtonAt(stage)
          if (dialogButton === 'confirm-hint') {
            this.#closeHintDialog()
            session.confirmHintCost()
            session.useHint()
          } else if (dialogButton === 'cancel-hint') {
            this.#closeHintDialog()
          }
          return
        }
        const button = this.#buttonAt(stage)
        if (button !== null) {
          // The HUD button owns this gesture: navigate (or replay) on the
          // press and keep the Maze from reading the drag.
          this.#buttonPointerActive = true
          if (button === 'back' || button === 'gallery') {
            this.#app.toGallery()
          } else if (button === 'next') {
            this.#app.next()
          } else if (button === 'share') {
            this.#shareSolve()
          } else if (button === 'hint') {
            this.#requestHint(session)
          } else {
            session.restart()
          }
          return
        }
        const sample = this.#sample(pointer)
        session.pointerDown(sample)
        // The first-run coach watches the same gestures the Session gets
        // (ticket #15): its steps complete through real interaction.
        this.#app.coach?.pointerDown(sample)
      },
    )
    this.input.on(
      Phaser.Input.Events.POINTER_MOVE,
      (pointer: Phaser.Input.Pointer) => {
        if (this.#buttonPointerActive || this.#app.session === null) {
          return
        }
        this.#app.session!.pointerMove(this.#sample(pointer))
      },
    )
    /**
     * The end of a gesture, wherever the pointer was lifted: over the
     * canvas (POINTER_UP) or off it (POINTER_UP_OUTSIDE — a mouse released
     * over the Gallery the Back press just opened, or past the canvas's
     * edge). Either way a HUD button's gesture is over: a press flag left
     * set would swallow the next gesture, and the Maze's own gestures must
     * end too, or a Ring would keep following a mouse that is no longer
     * held down.
     */
    const endGesture = (pointer: Phaser.Input.Pointer): void => {
      const wasButton = this.#buttonPointerActive
      this.#buttonPointerActive = false
      const session = this.#app.session
      if (wasButton || session === null) {
        return
      }
      const sample = this.#sample(pointer)
      session.pointerUp(sample)
      // The coach classifies the completed gesture alongside the
      // Session, with the same tap-versus-drag rule.
      this.#app.coach?.pointerUp(sample)
    }
    this.input.on(Phaser.Input.Events.POINTER_UP, endGesture)
    this.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, endGesture)
    // The pointer leaving the canvas altogether ends any button press
    // just the same: nothing is being pressed on the game any more.
    this.input.on(Phaser.Input.Events.GAME_OUT, () => {
      this.#buttonPointerActive = false
    })
  }

  /** A live button at the stage point, if any: 'back', 'hint', or one of the results' four. */
  #buttonAt(stage: StagePoint): 'back' | 'hint' | 'next' | 'replay' | 'gallery' | 'share' | null {
    if (pointInRect(stage, HUD.back)) {
      return 'back'
    }
    if (pointInRect(stage, HUD.hint)) {
      return 'hint'
    }
    const snapshot = this.#app.session?.snapshot
    if (snapshot?.phase !== 'results' || snapshot.result !== 'solved') {
      return null
    }
    // The Share first: it takes the slot Next would sit in (the day
    // Maze has no Next), so on day Results this is the first hit.
    if (pointInRect(stage, RESULTS.share) && this.#app.openDay !== null) {
      return 'share'
    }
    if (pointInRect(stage, RESULTS.next) && this.#app.nextIndex() !== null) {
      return 'next'
    }
    if (pointInRect(stage, replayRectFor(this.#app.openDay))) {
      return 'replay'
    }
    if (pointInRect(stage, RESULTS.gallery) && this.#app.openDay === null) {
      return 'gallery'
    }
    return null
  }

  /** 'confirm-hint' or 'cancel-hint' when the stage point sits in the
   * open dialog's buttons. */
  #dialogButtonAt(stage: StagePoint): 'confirm-hint' | 'cancel-hint' | null {
    const layout = this.#dialog
    if (layout === null) {
      return null
    }
    if (pointInRect(stage, layout.confirm)) {
      return 'confirm-hint'
    }
    if (pointInRect(stage, layout.cancel)) {
      return 'cancel-hint'
    }
    return null
  }

  /**
   * A press on the HUD Hint button: three per Attempt, disabled at zero.
   * The first use on a device asks for the cost confirmation first (spec:
   * "asks for confirmation the first time it is used, explaining the
   * cost"); the Session's snapshot says whether the device is still owed
   * that question, and confirming spends the Hint in the same gesture.
   */
  #requestHint(session: GameSession): void {
    const snapshot = session.snapshot
    if (snapshot.phase === 'results' || snapshot.hintsRemaining <= 0) {
      return
    }
    if (snapshot.hintConfirmationNeeded) {
      this.#openHintDialog(snapshot)
      return
    }
    session.useHint()
  }

  /**
   * Open the first-use Hint dialog over the drawn Maze: its texts are set
   * first, then the panel is laid out from the heights they really
   * render at — so the body can never run over the buttons, nor the
   * buttons out of the panel, whatever the device's font.
   */
  #openHintDialog(snapshot: SessionSnapshot): void {
    const title = this.#dialogTitleText
    const body = this.#dialogBodyText
    if (title === undefined || body === undefined) {
      return
    }
    this.#hintDialogOpen = true
    title.setText(HINT_DIALOG_TITLE)
    body.setText(HINT_DIALOG_BODY)
    const layout = hintDialogLayout({ titleHeight: title.height, bodyHeight: body.height }, onStage(snapshot.maze.centre))
    this.#dialog = layout
    title.setPosition(layout.title.x, layout.title.y)
    body.setPosition(layout.body.x, layout.body.y)
    this.#placeDialogButton(this.#dialogConfirmText, layout.confirm)
    this.#placeDialogButton(this.#dialogCancelText, layout.cancel)
    this.#setDialogVisible(true)
  }

  #closeHintDialog(): void {
    this.#hintDialogOpen = false
    this.#dialog = null
    this.#setDialogVisible(false)
  }

  /** A dialog button's label, centred in the frame drawn inside its hit area. */
  #placeDialogButton(label: Phaser.GameObjects.Text | undefined, hit: StageRect): void {
    const centre = centreOf(frameOf(hit))
    label?.setPosition(centre.x, centre.y)
  }

  /** The dialog's four texts. */
  #setDialogVisible(visible: boolean): void {
    this.#dialogTitleText?.setVisible(visible)
    this.#dialogBodyText?.setVisible(visible)
    this.#dialogConfirmText?.setVisible(visible)
    this.#dialogCancelText?.setVisible(visible)
  }

  override update(time: number, deltaMs: number): void {
    this.#keepPointerMappingTrue(time)
    const session = this.#app.session
    if (session !== this.#drawnSession) {
      // A fresh Attempt (opened, Next-ed or replayed): its solve, if any,
      // animates from zero, and no flourish of the last one survives.
      this.#drawnSession = session
      this.#solvedAtMs = null
      this.#trail.clear()
      this.#gateGlow.clear()
      // Its Share notice belonged to the last Attempt's Results.
      this.#setShareNotice(null)
      // Its name goes under the HUD; none at the Gallery.
      this.#mazeTitleText?.setText(this.#app.openLabel ?? '')
    }
    if (session === null) {
      // The Gallery is showing (the DOM screen covers the canvas): no
      // Ball exists.
      this.#clearLayers()
      return
    }
    session.tick(deltaMs)
    const snapshot = session.snapshot
    // The drained events drive sound and the Gate glow; the Ball
    // snapshot drives the trail. Reduced motion feeds neither flourish
    // (ADR 0011): it clears them, so nothing draws.
    const events = session.takeEvents()
    this.#sound.handleEvents(events)
    if (this.#controller.reducedMotion) {
      this.#trail.clear()
      this.#gateGlow.clear()
    } else {
      for (const event of events) {
        if (event.type === 'gatePassed' || event.type === 'transferPassed') {
          const gate = gateNearBall(snapshot.maze, snapshot.rings, snapshot.ball)
          if (gate !== null) {
            this.#gateGlow.flash(gate, time)
          }
        }
      }
      const ball = snapshot.ball
      const speed = Math.hypot(ball.vx, ball.vy)
      this.#trail.record(ball.x, ball.y, speed, time)
    }
    this.#trail.update(time)
    this.#gateGlow.update(time)
    // The Stars animation starts the moment a solve appears on screen.
    if (snapshot.phase === 'results' && snapshot.result === 'solved') {
      this.#solvedAtMs ??= time
    } else {
      this.#solvedAtMs = null
    }
    // An Attempt that ended under an open dialog takes the dialog with
    // it: there is no Hint left to confirm.
    if (snapshot.phase === 'results' && this.#hintDialogOpen) {
      this.#closeHintDialog()
    }
    this.#draw(snapshot, time)
  }

  /**
   * Keep Phaser's pointer mapping true to where the canvas really is.
   * Phaser caches the canvas's place on the page and the scale to map a
   * page point onto the stage, and only redoes both on a window resize
   * and when its half-secondly check finds the parent box changed size.
   * A canvas moved or resized any other way — a transition the page or a
   * browser extension animates, which Phaser measures before it has
   * run — takes every gesture where the canvas was, until the game itself
   * notices. This notices: the place is re-read this often, and a canvas
   * that is no longer the size Phaser last made it is made again, which
   * recomputes the scale with it.
   */
  #keepPointerMappingTrue(time: number): void {
    if (time - this.#boundsReadAtMs < POINTER_BOUNDS_REFRESH_MS) {
      return
    }
    this.#boundsReadAtMs = time
    const canvas = this.scale.canvas
    if (canvas === null) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const bounds = this.scale.canvasBounds
    if (rect.width !== bounds.width || rect.height !== bounds.height) {
      this.scale.refresh()
    } else {
      this.scale.updateBounds()
    }
  }

  /**
   * A pointer as the Session, the coach and the Maze's hit tests expect
   * it: in the Maze's own coordinates. Phaser's input coordinates are
   * stage coordinates, and the Maze is drawn {@link MAZE_DRAW_OFFSET_Y}
   * lower than its own coordinates, so a Maze gesture arrives shifted
   * back by as much.
   */
  #sample(pointer: Phaser.Input.Pointer): { x: number; y: number; timestampMs: number } {
    const event = pointer.event as PointerEvent | undefined
    const mazePoint = inMaze(pointer)
    return { x: mazePoint.x, y: mazePoint.y, timestampMs: event?.timeStamp ?? 0 }
  }

  #clearLayers(): void {
    this.#mazeGraphics?.clear()
    this.#hudGraphics?.clear()
    this.#dialogGraphics?.clear()
  }

  #draw(snapshot: SessionSnapshot, timeMs: number): void {
    const g = this.#mazeGraphics
    if (g === undefined || this.#hudGraphics === undefined || this.#dialogGraphics === undefined) {
      return
    }
    const maze = snapshot.maze
    this.#clearLayers()

    // The Maze, in its own coordinates (the layer carries the offset).
    this.#drawBackdrop(snapshot)
    this.#drawChannels(maze)
    this.#drawTraps(snapshot)
    this.#drawPockets(maze)
    this.#drawRing(maze, 'outer', snapshot.rings.outer.angle, snapshot.activeRing)
    this.#drawRing(maze, 'inner', snapshot.rings.inner.angle, snapshot.activeRing)
    this.#drawGateGlow(snapshot)
    this.#drawJumps(snapshot)
    // Home at the centre: the fixed hub post the Ball rests on.
    this.#drawHome(snapshot, timeMs)
    this.#drawSpout(snapshot, timeMs)
    this.#drawTrail(snapshot)
    this.#drawBall(snapshot)
    this.#drawPopBurst(snapshot, timeMs)

    // The stage's chrome around it, then what overlays the Maze.
    this.#drawHud(snapshot, timeMs)
    this.#drawHintReveal(snapshot)
    this.#drawCelebration(snapshot, timeMs)
    this.#drawTierUnlock(snapshot, timeMs)
  }

  /**
   * A Black Hole Maze's deep-space backdrop (GLOSSARY: Black Hole; ADR
   * 0018): the tier-accent-tinted disc behind the Maze and a sparse,
   * deterministic starfield — the same closed-form scatter the preview
   * draws. A still backdrop is not motion, so reduced motion keeps it.
   */
  #drawBackdrop(snapshot: SessionSnapshot): void {
    const g = this.#mazeGraphics
    if (g === undefined || snapshot.maze.gravityMode !== 'radial') {
      return
    }
    const maze = snapshot.maze
    const { x: cx, y: cy } = maze.centre
    g.fillStyle(hexToInt(this.#accent(this.#openTier())), 0.16)
    g.fillCircle(cx, cy, maze.outer.outerWall.radius + 12)
    const reach = Math.max(maze.outer.outerWall.radius, Math.hypot(maze.spout.x - cx, maze.spout.y - cy)) + 14
    const star = hexToInt(this.#palette.text)
    for (let i = 0; i < 34; i++) {
      const angle = i * 2.39996
      const radius = reach * (0.16 + 0.78 * ((i * 0.61803398875) % 1))
      g.fillStyle(star, i % 5 === 0 ? 0.6 : 0.4)
      g.fillCircle(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle), i % 5 === 0 ? 1.6 : 1)
    }
  }

  /**
   * The Jumps' fixed furniture (GLOSSARY: Jump; ADR 0017): the fixed
   * floor across each pair's band (wall colour — it is floor), the
   * Chasm's dashed edge (the hole in the floor, in the Trap's colour,
   * as clearly drawn as the one other hazard), and the Ramp's rising
   * surface (the Paddle's colour — launch structure). All at absolute
   * angles, never turning; the same rule the physics builds and the
   * previews draw.
   */
  #drawJumps(snapshot: SessionSnapshot): void {
    const g = this.#mazeGraphics
    const maze = snapshot.maze
    if (g === undefined || (maze.jumps?.length ?? 0) === 0) {
      return
    }
    const { x: cx, y: cy } = maze.centre
    for (const jump of maze.jumps!) {
      const band = jumpBand(jump)
      const chasm: AngularSpan = {
        start: Math.min(jump.rampEnd, jump.chasmEnd),
        end: Math.max(jump.rampEnd, jump.chasmEnd),
      }
      g.lineStyle(5, this.#ringWallColor(ringAtRadius(maze, jump.floorRadius) ?? 'outer'), 1)
      for (const { start, end } of arcMinusBands(band.start, band.end - band.start, [chasm])) {
        g.beginPath()
        g.arc(cx, cy, jump.floorRadius, start, end)
        g.strokePath()
      }
      g.lineStyle(2, hexToInt(this.#palette.trap), 0.9)
      g.beginPath()
      g.arc(cx, cy, jump.floorRadius, chasm.start, chasm.end)
      g.strokePath()
      g.lineStyle(4, hexToInt(this.#palette.paddle), 0.9)
      g.beginPath()
      const start0 = polarPoint(maze.centre, jumpSurfaceRadius(jump, jump.rampStart), jump.rampStart)
      g.moveTo(start0.x, start0.y)
      const steps = 8
      for (let k = 1; k <= steps; k++) {
        const angle = jump.rampStart + (jump.rampEnd - jump.rampStart) * (k / steps)
        const p = polarPoint(maze.centre, jumpSurfaceRadius(jump, angle), angle)
        g.lineTo(p.x, p.y)
      }
      g.strokePath()
    }
  }

  /**
   * The Tier Unlock (GLOSSARY: Tier Unlock; ADR 0017): the celebration
   * banner carries the unlock's names, once per boundary — the moment a
   * Tier's tenth Maze earns its first Star and the next Tier clears.
   * The state is the snapshot's; the scene owns only the animation, and
   * reduced motion draws the burst landed and still, as the completion
   * celebration does.
   */
  #drawTierUnlock(snapshot: SessionSnapshot, timeMs: number): void {
    const unlock = snapshot.tierUnlock
    this.#celebrationTitleText?.setVisible(unlock !== null)
    this.#celebrationBodyText?.setVisible(unlock !== null)
    if (unlock === null) {
      return
    }
    this.#celebrationTitleText?.setText(`${unlock.cleared} cleared!`)
    this.#celebrationBodyText?.setText(`${unlock.next} unlocked`)
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const elapsed =
      this.#controller.reducedMotion || this.#solvedAtMs === null
        ? CELEBRATION_BURST_MS
        : timeMs - this.#solvedAtMs
    const grow = Math.min(1, elapsed / CELEBRATION_BURST_MS)
    const radius = CELEBRATION_BURST_INNER_RADIUS + (CELEBRATION_BURST_OUTER_RADIUS - CELEBRATION_BURST_INNER_RADIUS) * grow
    const alpha =
      this.#controller.reducedMotion
        ? 0.85
        : grow < 1
          ? 0.3 + 0.7 * grow
          : 0.75 + 0.25 * Math.sin((timeMs / 500) * TAU)
    const centre = { x: CELEBRATION_TITLE_POINT.x, y: CELEBRATION_TITLE_POINT.y + 10 }
    const star = hexToInt(this.#palette.star)
    for (let i = 0; i < CELEBRATION_BURST_STARS; i++) {
      const angle = (i / CELEBRATION_BURST_STARS) * TAU + Math.PI / CELEBRATION_BURST_STARS
      g.fillStyle(star, alpha)
      g.fillCircle(centre.x + radius * Math.cos(angle), centre.y + radius * Math.sin(angle), 6)
    }
    g.lineStyle(2, star, alpha * 0.5)
    g.strokeCircle(centre.x, centre.y, radius)
  }

  /**
   * The HUD and the results (spec: "HUD — Solve Time, live star-pace,
   * back button", "Results — animated Stars, Solve Time and Rotation
   * against Pars, Hints used, best markers, Replay"), read from the
   * snapshot — with one presentation rule, ticket #91's: on a solved
   * Results the card is the single source of truth, so the frozen
   * Solve and ★ pace read-outs leave the screen. The fail animation is
   * the red pulse; the restart itself is the Session's, one simulated
   * second after the Trap.
   */
  #drawHud(snapshot: SessionSnapshot, timeMs: number): void {
    const hud = this.#hudGraphics
    if (hud === undefined) {
      return
    }
    this.#drawButton(hud, this.#backText, HUD.back)
    this.#drawHintButton(snapshot)
    const solved = snapshot.phase === 'results' && snapshot.result === 'solved'
    const failed = snapshot.phase === 'results' && snapshot.result === 'failed'
    // The frozen solve time (ticket #91): a solved Results' card owns
    // the time — its detail line reads it against the par — so the
    // read-out leaves the screen there. Back and the Timer keep their
    // own rules.
    const solveTimeVisible = !solved
    this.#solveTimeText?.setVisible(solveTimeVisible)
    if (solveTimeVisible) {
      this.#solveTimeText?.setText(`Solve ${(snapshot.solveTimeMs / 1000).toFixed(1)} s`)
    }
    // The Timer countdown, only for Mazes whose Maze data hasTimer
    // (snapshot.timerRemainingMs is null otherwise, so the text stays
    // hidden for Warm-Up and Traps). It shows the full duration before
    // the release — time before release is uncounted — then counts down
    // with the Attempt's fixed ticks; the scene reads the snapshot, the
    // Session owns the clock (spec: "HUD — Timer countdown when the Maze
    // has one").
    const timerRemainingMs = snapshot.timerRemainingMs
    this.#timerText?.setVisible(timerRemainingMs !== null)
    if (timerRemainingMs !== null) {
      this.#timerText?.setText(`Timer ${(Math.max(0, timerRemainingMs) / 1000).toFixed(1)} s`)
    }
    // The live star-pace: what the Attempt would earn right now. Hidden
    // once a failed Attempt has ended (nothing left to earn — the pace
    // itself is null there) and while a solved Results shows (ticket
    // #91): the card's Stars row is the count's one rendering.
    const paceVisible = snapshot.starPace !== null && !solved
    this.#starPaceText?.setVisible(paceVisible)
    if (paceVisible) {
      this.#starPaceText?.setText(`★ pace ${snapshot.starPace}`)
    }

    this.#resultStarsText?.setVisible(solved)
    this.#resultTitleText?.setVisible(solved)
    this.#resultDetailText?.setVisible(solved)
    this.#resultBestText?.setVisible(solved)
    this.#replayText?.setVisible(solved)
    // The Gallery button belongs to the story and Custom rows (owner's
    // call, 2026-12-16): a day solve goes home by Back, so its row is
    // Share and Replay only.
    const galleryVisible = solved && this.#app.openDay === null
    this.#galleryText?.setVisible(galleryVisible)
    this.#nextText?.setVisible(solved && this.#app.nextIndex() !== null)
    // The day Maze's Share (ADR 0025, ticket #81): solved day Results
    // only — never on a story or Custom solve, never on a fail. The day
    // Maze hides Next already (no Tier, no next); its slot is Share's.
    const shareVisible = solved && this.#app.openDay !== null
    this.#shareText?.setVisible(shareVisible)
    if (!shareVisible) {
      // A stale notice belongs to the Attempt that earned it; a Results
      // without the Share button has none.
      this.#setShareNotice(null)
    }
    this.#failText?.setVisible(failed)
    if (solved) {
      this.#drawResultsCard()
      // The Share's frame and glyph sit INSIDE the card's rect, so they
      // draw after the card's surface fill — anything painted before it
      // is painted over (both were, invisibly, since ticket #81; only
      // the pixels-only e2e catches it, the hook reads the same).
      if (shareVisible) {
        this.#drawButton(hud, this.#shareText, RESULTS.share)
        this.#drawShareGlyph(hud, this.#shareText)
      }
      // The day row mirrors the card (ticket #92): Replay right-aligns
      // to Share's far side, so the row spans the card — the story and
      // Custom Replay keep the middle slot (ADR 0025 amendment,
      // 2026-12-16). The slot follows the open day through the same
      // replayRectFor the hit test reads (the rule's one home).
      this.#drawButton(hud, this.#replayText, replayRectFor(this.#app.openDay))
      if (galleryVisible) {
        this.#drawButton(hud, this.#galleryText, RESULTS.gallery)
      }
      if (this.#app.nextIndex() !== null) {
        // The common path after a solve is the one filled button.
        this.#drawButton(hud, this.#nextText, RESULTS.next, 'primary')
      }
      // The Stars, revealed one by one (a replay of the reveal resets the
      // animation clock, so a fresh solve always animates from zero).
      // Reduced motion shows all three at once: the count is the message,
      // the stagger is the decoration (spec: reduced motion suppresses
      // non-essential animation).
      const stars = snapshot.stars ?? 0
      const shown = this.#controller.reducedMotion
        ? stars
        : this.#solvedAtMs === null
          ? 0
          : Math.min(stars, Math.floor((timeMs - this.#solvedAtMs) / STAR_REVEAL_MS) + 1)
      this.#resultStarsText?.setText('★'.repeat(shown) + '☆'.repeat(Math.max(0, 3 - shown)))
      this.#resultTitleText?.setText('Solved!')
      // This Attempt against the Maze's Pars, on one line each.
      const seconds = (snapshot.solveTimeMs / 1000).toFixed(1)
      const degrees = Math.round((snapshot.rotation * 180) / Math.PI)
      const pars = snapshot.pars
      const parSeconds = pars === null ? '—' : (pars.solveTimeParMs / 1000).toFixed(1)
      const parDegrees = pars === null ? '—' : Math.round((pars.rotationPar * 180) / Math.PI)
      this.#resultDetailText?.setText(`${seconds} s (par ${parSeconds} s) · ${degrees}° (par ${parDegrees}°)`)
      // Hints used, and the best markers from the snapshot's
      // never-regressing bests, in the card's pictorial notation
      // (ticket #91 — resultBestLine owns the copy, the unit suite pins it).
      const hintsUsed = HINTS_PER_ATTEMPT - snapshot.hintsRemaining
      const hints = `${hintsUsed} ${hintsUsed === 1 ? 'Hint' : 'Hints'}`
      this.#resultBestText?.setText(`${hints} · ${resultBestLine(snapshot.bestStars, snapshot.bestSolveTimeMs)}`)
    }
    if (failed) {
      // The fail animation: a red pulse for the second the Session gives
      // before the same Maze restarts from the Spout. Reduced motion
      // keeps the banner steady — the red text itself is the feedback,
      // its oscillation is the non-essential part (ADR 0011). The banner
      // names what happened where the snapshot can tell: a Lost Ball
      // (ADR 0014) slipped out of the Maze; a popped Ball (ADR 0024)
      // burst under a squeeze; the Trap (and, today, an expired Timer,
      // which leaves the Ball free) swallowed it.
      const pulse = this.#controller.reducedMotion ? 1 : 0.55 + 0.45 * Math.sin((timeMs / 160) * TAU)
      const word = snapshot.ball.state === 'lost' ? 'Lost!' : snapshot.ball.state === 'popped' ? 'Popped!' : 'Swallowed!'
      this.#failText?.setText(word).setAlpha(pulse)
    }
    this.#drawHintDialog()
  }

  /**
   * The day solve's Share action (ADR 0025, ticket #81): hand the
   * app's Share text and the game's root address to the injected
   * mechanics — the device sheet, falling back to the clipboard — and
   * speak the outcome in the notice. A sheet the player dismissed or
   * one that opened at all is its own feedback: only the copy and the
   * failure leave a message. A solved Attempt can move on while the
   * sheet is open (Restart, Back) — the notice belongs to a solved
   * day's Results or nowhere.
   */
  #shareSolve(): void {
    const payload = { text: this.#app.dayShareText(), url: this.#share.url() }
    void this.#share.share(payload).then((outcome) => {
      const snapshot = this.#app.session?.snapshot
      const stillSolvedDay = this.#app.openDay !== null && snapshot?.phase === 'results' && snapshot.result === 'solved'
      if (outcome === 'copied' && stillSolvedDay) {
        this.#setShareNotice('copied')
      } else if (outcome === 'failed' && stillSolvedDay) {
        this.#setShareNotice('failed')
      } else {
        this.#setShareNotice(null)
      }
    })
  }

  /** The Share notice's two lines (ADR 0022's "Link copied" style): the
   * copy says where the share landed; the failure says so and asks
   * again — never a silent ending. */
  #setShareNotice(kind: 'copied' | 'failed' | null): void {
    this.#shareNotice = kind
    const text = kind === 'copied' ? 'Link copied to the clipboard.' : kind === 'failed' ? 'Sharing failed — try again.' : ''
    this.#shareNoticeText?.setText(text)
    this.#shareNoticeText?.setVisible(kind !== null)
    this.#shareNoticeText?.setColor(kind === 'failed' ? this.#palette.fail : this.#palette.accent)
  }

  /**
   * The Share button's glyph + label group (ADR 0025, tickets #81 and
   * #94): the platform family's icon drawn from
   * {@link shareGlyphPrimitives} beside its label, laid out by
   * {@link shareGlyphGroupLayout} as one centred group in the button
   * frame — the label re-centred to make room — and rendered larger
   * than its 24-unit box about the box's centre, anchored at the
   * label's cap-height centre so the icon sits on the word's own line.
   * The same primitives the inline SVG string describes, so the two
   * renderings cannot disagree in shape; the scene owns the size and
   * the placement.
   */
  #drawShareGlyph(g: Phaser.GameObjects.Graphics, label: Phaser.GameObjects.Text | undefined): void {
    const centre = centreOf(frameOf(RESULTS.share))
    const group = shareGlyphGroupLayout(centre.x, label?.width ?? 0)
    label?.setX(group.labelCentreX)
    const glyphX = group.glyphCentreX
    const glyphY = label === undefined ? centre.y : this.#capCentreY(label)
    const scale = SHARE_GLYPH_SCALE
    const half = SHARE_GLYPH_BOX / 2
    const color = hexToInt(this.#palette.muted)
    // The box renders scaled about its own centre: a box point p lands
    // at (glyphX, glyphY) + (p − half) · scale.
    for (const primitive of shareGlyphPrimitives(this.#share.family())) {
      if (primitive.kind === 'dot') {
        g.fillStyle(color, 1)
        g.fillCircle(glyphX + (primitive.cx - half) * scale, glyphY + (primitive.cy - half) * scale, primitive.r * scale)
        continue
      }
      g.lineStyle(2 * scale, color, 1)
      g.beginPath()
      for (const command of primitive.commands) {
        if (command.c === 'M') {
          g.moveTo(glyphX + (command.x - half) * scale, glyphY + (command.y - half) * scale)
        } else if (command.c === 'L') {
          g.lineTo(glyphX + (command.x - half) * scale, glyphY + (command.y - half) * scale)
        } else {
          // Centre-form arcs, in the canvas's own angle convention
          // (clockwise degrees from +x, y down): decreasing to draws
          // counter-clockwise, the rounded corners' direction.
          g.arc(glyphX + (command.cx - half) * scale, glyphY + (command.cy - half) * scale, command.r * scale, Phaser.Math.DegToRad(command.from), Phaser.Math.DegToRad(command.to), command.to < command.from, 0)
        }
      }
      g.strokePath()
    }
  }

  /** A label's cap-height centre y: the band from the baseline to the
   * capitals' top, measured with the same font string the label renders
   * at — the drawn word's ink ascent over its descent inside the font's
   * line box — so the glyph hangs on the word's own line whatever font
   * the platform serves. The measure runs on a scratch canvas built
   * here: the label's own canvas, context and style are never touched
   * mid-measure, and the font string is the exact one Phaser syncs into
   * a rendering context (TextStyle's own `[fontStyle, fontSize,
   * fontFamily].join(' ').trim()`), so the metrics are identical.
   * Falls back to the label's centre where the ink metrics are
   * unavailable (for the common system fonts it sits within a unit of
   * the cap band's centre anyway). */
  #capCentreY(label: Phaser.GameObjects.Text): number {
    const context = textMeasureContext()
    if (context === null) {
      return label.y
    }
    context.font = [label.style.fontStyle, label.style.fontSize, label.style.fontFamily].join(' ').trim()
    const ink = context.measureText(label.text)
    if (ink.fontBoundingBoxAscent === undefined || ink.actualBoundingBoxAscent === undefined) {
      return label.y
    }
    const baseline = label.y + (ink.fontBoundingBoxAscent - ink.fontBoundingBoxDescent) / 2
    return baseline - (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2
  }

  /** The results card: a panel of its own under the Maze, so the results
   * never sit on the rim. */
  #drawResultsCard(): void {
    const hud = this.#hudGraphics
    if (hud === undefined) {
      return
    }
    hud.fillStyle(hexToInt(this.#palette.surface), 1)
    hud.fillRect(RESULTS_CARD.x, RESULTS_CARD.y, RESULTS_CARD.width, RESULTS_CARD.height)
    hud.lineStyle(2, hexToInt(this.#palette.border), 1)
    hud.strokeRect(RESULTS_CARD.x, RESULTS_CARD.y, RESULTS_CARD.width, RESULTS_CARD.height)
  }

  /** The completion celebration (spec: "A completion celebration after
   * the thirtieth Maze"): a banner over the Maze and a one-shot ring of
   * stars, drawn only while the snapshot says this Attempt is a solved
   * one on the played set's last Maze. The state is the snapshot's; the
   * scene owns only the animation, like the Spout's pulse. Drawn in the
   * Maze's coordinates: it moves with the Maze. */
  #drawCelebration(snapshot: SessionSnapshot, timeMs: number): void {
    const celebrating = snapshot.celebratesCompletion
    this.#celebrationTitleText?.setVisible(celebrating)
    this.#celebrationBodyText?.setVisible(celebrating)
    if (!celebrating) {
      return
    }
    this.#celebrationTitleText?.setText('Game Complete!')
    this.#celebrationBodyText?.setText('Every Maze solved')
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    // Reduced motion draws the burst landed and still (ADR 0011): the
    // banner carries the message, the grow-and-twinkle is the flourish.
    const elapsed =
      this.#controller.reducedMotion || this.#solvedAtMs === null
        ? CELEBRATION_BURST_MS
        : timeMs - this.#solvedAtMs
    const grow = Math.min(1, elapsed / CELEBRATION_BURST_MS)
    const radius = CELEBRATION_BURST_INNER_RADIUS + (CELEBRATION_BURST_OUTER_RADIUS - CELEBRATION_BURST_INNER_RADIUS) * grow
    // Before the burst lands it fades in; after, a gentle twinkle.
    const alpha =
      this.#controller.reducedMotion
        ? 0.85
        : grow < 1
          ? 0.3 + 0.7 * grow
          : 0.75 + 0.25 * Math.sin((timeMs / 500) * TAU)
    const centre = { x: CELEBRATION_TITLE_POINT.x, y: CELEBRATION_TITLE_POINT.y + 10 }
    const star = hexToInt(this.#palette.star)
    for (let i = 0; i < CELEBRATION_BURST_STARS; i++) {
      const angle = (i / CELEBRATION_BURST_STARS) * TAU + Math.PI / CELEBRATION_BURST_STARS
      const x = centre.x + radius * Math.cos(angle)
      const y = centre.y + radius * Math.sin(angle)
      g.fillStyle(star, alpha)
      g.fillCircle(x, y, 6)
    }
    g.lineStyle(2, star, alpha * 0.5)
    g.strokeCircle(centre.x, centre.y, radius)
  }

  /** A button: the outline of the frame drawn inside its hit area (or a
   * filled frame for the primary action), plus its label. */
  #drawButton(g: Phaser.GameObjects.Graphics, label: Phaser.GameObjects.Text | undefined, hit: StageRect, look: ButtonLook = 'outline'): void {
    const frame = frameOf(hit)
    // The label follows its frame: a button whose hit area moves between
    // draws (the day row's mirrored Replay, ticket #92) keeps its label
    // centred, so what is drawn and what is labelled cannot drift apart.
    label?.setPosition(centreOf(frame).x, centreOf(frame).y)
    const accent = hexToInt(this.#accent(this.#openTier()))
    if (look === 'primary') {
      // A wash of the accent, so the one primary action reads as filled
      // against the card's own surface in either theme (the surface alone
      // is the card's colour — no fill at all — and the thicker outline
      // alone was too quiet at this size).
      g.fillStyle(accent, 0.18)
      g.fillRect(frame.x, frame.y, frame.width, frame.height)
      g.lineStyle(3, accent, 0.95)
      g.strokeRect(frame.x + 1.5, frame.y + 1.5, frame.width - 3, frame.height - 3)
    } else {
      g.lineStyle(2, accent, 0.7)
      g.strokeRect(frame.x, frame.y, frame.width, frame.height)
    }
    label?.setAlpha(1)
  }

  /**
   * The HUD Hint button: the remaining count is the label (spec: "a
   * Hint counter on the HUD"), grey with no frame at zero — disabled.
   * Hidden with the rest of the Attempt's controls on the results.
   */
  #drawHintButton(snapshot: SessionSnapshot): void {
    const visible = snapshot.phase !== 'results'
    this.#hintText?.setVisible(visible)
    if (!visible) {
      return
    }
    const disabled = snapshot.hintsRemaining <= 0
    this.#hintText?.setText(`Hint ${snapshot.hintsRemaining}`)
    this.#hintText?.setAlpha(disabled ? 0.4 : 1)
    if (!disabled && this.#hudGraphics !== undefined) {
      this.#drawButton(this.#hudGraphics, this.#hintText, HUD.hint)
    }
  }

  /** The first-use Hint dialog: a dim backdrop, the panel laid out from
   * its text, two buttons. Its layer is above every text, so the dim
   * covers the HUD too: nothing behind the dialog looks pressable. */
  #drawHintDialog(): void {
    const g = this.#dialogGraphics
    const layout = this.#dialog
    if (g === undefined || layout === null || !this.#hintDialogOpen) {
      return
    }
    const { panel } = layout
    g.fillStyle(0x000000, 0.55)
    g.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT)
    g.fillStyle(hexToInt(this.#palette.bg), 1)
    g.fillRect(panel.x, panel.y, panel.width, panel.height)
    g.lineStyle(2, hexToInt(this.#accent(this.#openTier())), 0.9)
    g.strokeRect(panel.x, panel.y, panel.width, panel.height)
    this.#drawButton(g, this.#dialogConfirmText, layout.confirm)
    this.#drawButton(g, this.#dialogCancelText, layout.cancel)
  }

  /**
   * The active Hint's reveal (spec: "the Gate highlighted on its Ring,
   * following it as the Ring turns, plus the direction to turn"): a
   * thick arc over the Gate's span at its wall's radius — the Gate's
   * ring-relative angle plus the Ring's snapshot angle, so it follows
   * the Ring's rotation — a direction arrow beside it, and for a carry
   * step the Paddle highlighted with its sweep direction. Drawn from
   * the snapshot alone; no rules here.
   */
  #drawHintReveal(snapshot: SessionSnapshot): void {
    const g = this.#mazeGraphics
    const hint = snapshot.hint
    if (g === undefined || hint === null) {
      return
    }
    const maze = snapshot.maze
    const ringAngle = snapshot.rings[hint.ring].angle
    if (hint.role === 'carry') {
      // The Paddle's push: highlight the Paddle, show the sweep.
      const paddle = maze[hint.ring].paddles[0]
      if (paddle === undefined) {
        return
      }
      const angle = paddle.angle + ringAngle
      g.lineStyle(9, hexToInt(this.#palette.hint), 0.95)
      const inner = polarPoint(maze.centre, paddle.innerRadius, angle)
      const outer = polarPoint(maze.centre, paddle.outerRadius, angle)
      g.beginPath()
      g.moveTo(inner.x, inner.y)
      g.lineTo(outer.x, outer.y)
      g.strokePath()
      this.#drawTurnArrow(maze.centre, paddle.outerRadius + 16, angle, hint.turnDirection)
      return
    }
    const wall = this.#wallOf(maze, hint.wall)
    const start = hint.gateAngle - hint.gateHalfAngle + ringAngle
    const end = hint.gateAngle + hint.gateHalfAngle + ringAngle
    g.lineStyle(9, hexToInt(this.#palette.hint), 0.95)
    g.beginPath()
    g.arc(maze.centre.x, maze.centre.y, wall.radius, start, end)
    g.strokePath()
    // Radial ticks at the Gate's ends, so its span reads clearly.
    for (const edge of [start, end]) {
      const inner = polarPoint(maze.centre, wall.radius - 9, edge)
      const outer = polarPoint(maze.centre, wall.radius + 9, edge)
      g.beginPath()
      g.moveTo(inner.x, inner.y)
      g.lineTo(outer.x, outer.y)
      g.strokePath()
    }
    this.#drawTurnArrow(maze.centre, wall.radius + 26, hint.gateAngle + ringAngle, hint.turnDirection)
  }

  /** The wall a revealed Gate sits in (the reveal names it, the Maze sizes it). */
  #wallOf(maze: MazeModel, wall: RouteGateWall): { radius: number } {
    switch (wall) {
      case 'entry':
        return maze.outer.outerWall
      case 'moat':
        return maze.outer.innerWall
      case 'transfer':
        return maze.inner.outerWall
      case 'home':
        return maze.inner.innerWall
    }
  }

  /** A tangent arrow at polar (radius, angle): the way the Ring should turn. */
  #drawTurnArrow(
    centre: { readonly x: number; readonly y: number },
    radius: number,
    angle: number,
    direction: HintReveal['turnDirection'],
  ): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const fromX = centre.x + radius * Math.cos(angle)
    const fromY = centre.y + radius * Math.sin(angle)
    // The tangent of increasing angle is (−sin, cos); +1 turns that way
    // (clockwise on screen, the Ring's own convention).
    const tangentX = -Math.sin(angle) * direction
    const tangentY = Math.cos(angle) * direction
    const length = 30
    const toX = fromX + tangentX * length
    const toY = fromY + tangentY * length
    g.lineStyle(4, hexToInt(this.#palette.hint), 0.95)
    g.beginPath()
    g.moveTo(fromX, fromY)
    g.lineTo(toX, toY)
    g.strokePath()
    const headAngle = Math.atan2(tangentY, tangentX)
    for (const side of [-1, 1] as const) {
      const a = headAngle + Math.PI + side * 0.45
      g.beginPath()
      g.moveTo(toX, toY)
      g.lineTo(toX + 10 * Math.cos(a), toY + 10 * Math.sin(a))
      g.strokePath()
    }
  }

  /** The HUD's Hint UI as drawn, for the smoke check's debug hook, with
   * the theme the scene draws with and its reduced-motion flag. */
  uiDebugState(): RingMazeDebugUiState {
    const snapshot = this.#app.session?.snapshot
    const layout = this.#dialog
    return {
      hintButton: {
        label: this.#hintText?.text ?? '',
        disabled: (snapshot?.hintsRemaining ?? 0) <= 0,
        visible: snapshot !== undefined && snapshot.phase !== 'results',
      },
      hintDialog: {
        visible: this.#hintDialogOpen,
        confirmLabel: this.#dialogConfirmText?.text ?? '',
        cancelLabel: this.#dialogCancelText?.text ?? '',
        panel: layout === null ? null : { top: layout.panel.y, bottom: layout.panel.y + layout.panel.height },
        bodyBottom: layout === null ? null : layout.body.y + (this.#dialogBodyText?.height ?? 0),
        confirm: layout === null ? null : layout.confirm,
        cancel: layout === null ? null : layout.cancel,
      },
      mazeTitle: this.#mazeTitleText?.text ?? '',
      theme: this.#palette.name,
      accent: this.#accent(this.#openTier()),
      reducedMotion: this.#controller.reducedMotion,
      celebration: { visible: snapshot?.celebratesCompletion === true },
      sound: {
        enabled: this.#sound.enabled,
        unlocked: this.#sound.unlocked,
        contextState: this.#sound.contextState(),
      },
      share: {
        visible: snapshot?.phase === 'results' && snapshot.result === 'solved' && this.#app.openDay !== null,
        label: this.#shareText?.text ?? '',
        family: this.#share.family(),
        notice: this.#shareNotice === null ? null : this.#shareNoticeText?.text ?? null,
        sheet: shareDiagnostics.last?.sheetAvailable ?? null,
        sheetError: shareDiagnostics.last?.sheetError ?? null,
      },
      results: {
        solveTimeVisible: this.#solveTimeText?.visible ?? false,
        starPaceVisible: this.#starPaceText?.visible ?? false,
        best: this.#resultBestText?.text ?? '',
      },
    }
  }

  /** Pockets are fixed: two radial lips at absolute angles, outside any Ring.
   * A Blocker — a Pocket whose lips reach the Rim — is checked between its
   * lips, in the lips' own colour. The lips go over the checker, and the
   * Rings' walls, drawn next, over the checker's root and tip edges. */
  #drawPockets(maze: MazeModel): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    for (const pocket of maze.pockets) {
      if (isBlocker(maze, pocket)) {
        g.fillStyle(hexToInt(this.#palette.pocket), 1)
        for (const cell of blockerCheckerboard(maze.centre, pocket)) {
          const [first, ...rest] = cell
          g.beginPath()
          g.moveTo(first.x, first.y)
          for (const point of rest) {
            g.lineTo(point.x, point.y)
          }
          g.closePath()
          g.fillPath()
        }
      }
      g.lineStyle(4, hexToInt(this.#palette.pocket), 1)
      for (const side of [-1, 1] as const) {
        const angle = pocket.angle + side * pocket.halfAngle
        const inner = polarPoint(maze.centre, pocket.innerRadius, angle)
        const outer = polarPoint(maze.centre, pocket.outerRadius, angle)
        g.beginPath()
        g.moveTo(inner.x, inner.y)
        g.lineTo(outer.x, outer.y)
        g.strokePath()
      }
    }
  }

  /** Traps are annular sectors fixed to a Ring: they turn with it. The
   * one hazard on the board is drawn clearly — a half-strength fill and
   * a bold mid-line — so it never reads as floor. */
  #drawTraps(snapshot: SessionSnapshot): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const maze = snapshot.maze
    for (const ring of ['outer', 'inner'] as const) {
      const ringAngle = snapshot.rings[ring].angle
      for (const trap of maze[ring].traps) {
        const start = trap.angle - trap.halfAngle + ringAngle
        const end = trap.angle + trap.halfAngle + ringAngle
        g.fillStyle(hexToInt(this.#palette.trap), 0.5)
        g.beginPath()
        g.arc(maze.centre.x, maze.centre.y, trap.outerRadius, start, end)
        g.arc(maze.centre.x, maze.centre.y, trap.innerRadius, end, start, true)
        g.closePath()
        g.fillPath()
        g.lineStyle(3, hexToInt(this.#palette.trap), 0.9)
        g.beginPath()
        g.arc(maze.centre.x, maze.centre.y, (trap.innerRadius + trap.outerRadius) / 2, start, end)
        g.strokePath()
      }
    }
  }

  /** The Ball's fading trail (spec story 64), drawn under the Ball
   * itself. Fresh samples sit close behind the Ball at nearly full
   * strength; each fades toward nothing over its life. Reduced motion
   * has already emptied the buffer, so it draws nothing there. */
  #drawTrail(snapshot: SessionSnapshot): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const color = hexToInt(this.#palette.ball)
    for (const point of this.#trail.points) {
      g.fillStyle(color, 0.55 * point.strength)
      g.fillCircle(point.x, point.y, snapshot.ball.radius * (0.3 + 0.5 * point.strength))
    }
  }

  /** The passed Gates' brief glow (spec story 64), over their arcs, in
   * the open Maze's Tier accent (the scene's own accent, ADR 0011). */
  #drawGateGlow(snapshot: SessionSnapshot): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const color = hexToInt(this.#accent(this.#openTier()))
    for (const glow of this.#gateGlow.glows) {
      const wall = this.#glowWall(snapshot.maze, glow.ref)
      const gate = wall?.gates[glow.ref.gateIndex]
      if (wall === undefined || gate === undefined) {
        continue
      }
      const world = gate.angle + snapshot.rings[glow.ref.ring].angle
      g.lineStyle(5, color, 0.9 * glow.strength)
      g.beginPath()
      g.arc(snapshot.maze.centre.x, snapshot.maze.centre.y, wall.radius, world - gate.halfAngle, world + gate.halfAngle)
      g.strokePath()
    }
  }

  /** The wall a glow's GateRef names (the route-style wall naming). */
  #glowWall(maze: MazeModel, ref: GateRef): WallModel | undefined {
    switch (ref.wall) {
      case 'entry':
        return maze.outer.outerWall
      case 'moat':
        return maze.outer.innerWall
      case 'transfer':
        return maze.inner.outerWall
      case 'home':
        return maze.inner.innerWall
    }
  }

  /** The Ball, coloured by its state, drawn last so it sits on top — over
   * a soft halo: on a phone the Ball is 8–9 CSS px across, and the halo
   * is what the eye follows. A Ball a Trap swallowed or that is Lost is a
   * ghost of itself, in the fail colour: still where it was left, below
   * the board, where the Enclosure holds it in view (ADR 0021). */
  #drawBall(snapshot: SessionSnapshot): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const ball = snapshot.ball
    if (ball.state === 'popped') {
      // A popped Ball is gone (GLOSSARY: Popped; ADR 0024) — the burst
      // marks the spot; nothing of the Ball remains.
      return
    }
    const palette = this.#palette
    const gone = ball.state === 'trapped' || ball.state === 'lost'
    const color = ball.state === 'home' ? hexToInt(palette.home) : gone ? hexToInt(palette.trap) : hexToInt(palette.ball)
    g.fillStyle(color, gone ? 0.12 : 0.22)
    g.fillCircle(ball.x, ball.y, ball.radius + 6)
    g.fillStyle(color, gone ? 0.4 : 1)
    g.fillCircle(ball.x, ball.y, ball.radius)
    g.lineStyle(1.5, hexToInt(palette.ballStroke), 0.9)
    g.strokeCircle(ball.x, ball.y, ball.radius)
  }

  /**
   * The pop's burst (GLOSSARY: Popped; ADR 0024): an expanding ring and
   * a ring of droplets at the Ball's last position — where it stood —
   * during the fail window, in the Ball's own colours. Decorative and
   * redundant (the pop sound and the "Popped!" banner carry the
   * meaning), so reduced motion draws the settled final frame instead
   * of the expansion (ADR 0011).
   */
  #drawPopBurst(snapshot: SessionSnapshot, timeMs: number): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    if (snapshot.ball.state !== 'popped') {
      this.#popAtMs = null
      return
    }
    if (this.#popAtMs === null) {
      this.#popAtMs = timeMs
    }
    const elapsed = this.#controller.reducedMotion ? POP_BURST_MS : Math.min(POP_BURST_MS, timeMs - this.#popAtMs)
    const progress = elapsed / POP_BURST_MS
    const alpha = 1 - progress
    const radius = 4 + progress * POP_BURST_REACH
    const { x, y } = snapshot.ball
    const color = hexToInt(this.#palette.ball)
    for (let i = 0; i < POP_BURST_DROPS; i++) {
      const angle = (i / POP_BURST_DROPS) * TAU + Math.PI / POP_BURST_DROPS
      const reach = radius + 5
      g.fillStyle(color, alpha)
      g.fillCircle(x + reach * Math.cos(angle), y + reach * Math.sin(angle), 2.2)
    }
    g.lineStyle(2, hexToInt(this.#palette.fail), alpha)
    g.strokeCircle(x, y, radius * 0.8)
  }

  /**
   * A Ring's own wall colour (ADR 0019): the Outer Ring's Walls wear one
   * colour and the Inner Ring's another, and the Ring's Channel fills
   * with the same hue at half alpha — the player can tell which two
   * Walls belong to which Ring.
   */
  #ringWallColor(ring: RingId): number {
    return hexToInt(ring === 'outer' ? this.#palette.wallOuter : this.#palette.wallInner)
  }

  /**
   * Both Rings' Channel fills (GLOSSARY: Channel; ADR 0019): each Ring's
   * rolling space, the gap between its two Walls, fills with that Ring's
   * wall colour at half alpha, so the Ring reads as a banded floor as
   * well as a pair of walls. Drawn under the Traps, the Pockets and the
   * walls — floor under its furniture. The Moat belongs to no Ring and
   * stays unfilled, as do the Hub disc and everything beyond the Rim.
   */
  #drawChannels(maze: MazeModel): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    for (const ring of ['outer', 'inner'] as const) {
      const ringModel = maze[ring]
      g.fillStyle(this.#ringWallColor(ring), 0.5)
      g.beginPath()
      g.arc(maze.centre.x, maze.centre.y, ringModel.outerWall.radius, 0, TAU)
      g.arc(maze.centre.x, maze.centre.y, ringModel.innerWall.radius, 0, TAU, true)
      g.closePath()
      g.fillPath()
    }
  }

  #drawRing(maze: MazeModel, ring: RingId, angle: number, activeRing: RingId | null): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const ringModel = maze[ring]
    const color = activeRing === ring ? hexToInt(this.#accent(this.#openTier())) : this.#ringWallColor(ring)
    this.#drawWall(maze.centre, ringModel.outerWall, angle, 5, color, jumpBands(maze.jumps, ringModel.outerWall.radius))
    this.#drawWall(maze.centre, ringModel.innerWall, angle, 5, color)
    for (const paddle of ringModel.paddles) {
      const inner = polarPoint(maze.centre, paddle.innerRadius, paddle.angle + angle)
      const outer = polarPoint(maze.centre, paddle.outerRadius, paddle.angle + angle)
      g.lineStyle(5, hexToInt(this.#palette.paddle), 0.9)
      g.beginPath()
      g.moveTo(inner.x, inner.y)
      g.lineTo(outer.x, outer.y)
      g.strokePath()
    }
  }

  /**
   * A wall is its arc pieces with its Gates cut out as openings — the one
   * rule `wallArcs` works out (ADR 0015), shared with the gallery previews
   * and the physics world, so what a player sees is what the Ball collides
   * with. Adjacent overlapping Gates leave no arc between them: one
   * continuous opening, never a near-full-circle wall painted over the
   * other Gates (the hairline crack Traps 6 used to show).
   */
  #drawWall(
    centre: { x: number; y: number },
    wall: { radius: number; gates: readonly { angle: number; halfAngle: number }[] },
    ringAngle: number,
    lineWidth: number,
    color: number,
    bands: readonly AngularSpan[] = [],
  ): void {
    const g = this.#mazeGraphics
    if (g === undefined || (wall.gates.length === 0 && bands.length === 0)) {
      return
    }
    g.lineStyle(lineWidth, color, 1)
    const spans: readonly AngularSpan[] =
      bands.length === 0
        ? wallArcs(wall.gates).map(({ start, span }) => ({ start, end: start + span }))
        : wallArcsMinusBands(wall.gates, bands)
    for (const { start, end } of spans) {
      g.beginPath()
      g.arc(centre.x, centre.y, wall.radius, start + ringAngle, end + ringAngle)
      g.strokePath()
    }
  }

  /**
   * The Spout, breathing while it is ready: the Ball is waiting and an
   * Entry Gate sits beneath it (snapshot.spoutReady), so a tap will
   * release. Readiness and phase come from the snapshot; the scene owns
   * only the animation (spec: "Spout ready signal"). A ready-looking but
   * steady Spout is drawn once the Ball is running or the gate is away.
   * The tail under the cup takes the bearing of the Blocker the entry drop
   * comes to rest at (./maze-markings), not straight down: the Ball
   * leaves the cup clockwise of the Spout, and a vertical tail said
   * otherwise. Its length stays what it was.
   * Reduced motion holds the ready Spout steady at its full radius —
   * readiness still reads (bright, ringed), it just does not breathe.
   */
  /**
   * Home, the fixed hub post the Ball rests on. A solved Attempt
   * rewards the player with a pulse (home-pulse.ts: the pulse's one
   * maths — the landing demo's SVG drives the same functions): soft
   * halos ripple out of the hub and fade as they grow, and the hub
   * itself breathes from rest, in the theme's Home colour. Reduced
   * motion keeps Home still (ADR 0011): the reward is the solve, the
   * Stars are its announcement.
   */
  #drawHome(snapshot: SessionSnapshot, timeMs: number): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const maze = snapshot.maze
    if (maze.gravityMode === 'radial') {
      // A Black Hole Maze's hub draws as the black hole: the dark core
      // ringed by a slowly turning accretion ring in the Tier's accent
      // (GLOSSARY: Black Hole). Reduced motion holds the ring still —
      // the core reads either way (ADR 0011).
      const { x: cx, y: cy } = maze.centre
      g.fillStyle(hexToInt(this.#palette.bg), 1)
      g.fillCircle(cx, cy, maze.homeRadius)
      g.lineStyle(1.5, hexToInt(this.#palette.text), 0.9)
      g.strokeCircle(cx, cy, maze.homeRadius)
      const spin = this.#controller.reducedMotion ? 0 : (timeMs / 2400) * TAU
      g.lineStyle(3, hexToInt(this.#accent(this.#openTier())), 0.9)
      for (let k = 0; k < 3; k++) {
        const start = spin + (k / 3) * TAU
        g.beginPath()
        g.arc(cx, cy, maze.homeRadius + 9, start, start + 1.35)
        g.strokePath()
      }
      return
    }
    const solvedAtMs = this.#solvedAtMs
    if (solvedAtMs === null || this.#controller.reducedMotion) {
      g.fillStyle(hexToInt(this.#palette.home), 1)
      g.fillCircle(maze.centre.x, maze.centre.y, maze.homeRadius)
      return
    }
    const elapsed = timeMs - solvedAtMs
    for (const { radius, alpha } of homeHalosAt(maze.homeRadius, elapsed)) {
      g.fillStyle(hexToInt(this.#palette.home), alpha)
      g.fillCircle(maze.centre.x, maze.centre.y, radius)
    }
    g.fillStyle(hexToInt(this.#palette.home), 1)
    g.fillCircle(maze.centre.x, maze.centre.y, homeBreathedRadius(maze.homeRadius, elapsed))
  }

  #drawSpout(snapshot: SessionSnapshot, timeMs: number): void {
    const g = this.#mazeGraphics
    if (g === undefined) {
      return
    }
    const { spout } = snapshot.maze
    const accent = hexToInt(this.#accent(this.#openTier()))
    const pulsing = snapshot.phase === 'ready' && snapshot.spoutReady
    const breathing = pulsing && !this.#controller.reducedMotion
      ? Math.sin((timeMs / SPOUT_PULSE_PERIOD_MS) * TAU)
      : 0
    const radius = 12 + (pulsing ? SPOUT_PULSE_AMPLITUDE * (breathing + 1) * 0.5 : 0)
    g.lineStyle(4, accent, 1)
    g.beginPath()
    g.moveTo(spout.x, spout.y)
    const tail = spoutTailEnd(snapshot.maze)
    g.lineTo(tail.x, tail.y)
    g.strokePath()
    g.fillStyle(accent, pulsing ? 0.75 + 0.25 * breathing : 0.85)
    g.fillCircle(spout.x, spout.y, radius)
    g.lineStyle(1.5, accent, 0.9)
    g.strokeCircle(spout.x, spout.y, radius)
  }
}
