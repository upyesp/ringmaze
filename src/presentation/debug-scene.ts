import Phaser from 'phaser'
import type { MazeModel, RingId, WallModel } from '../content/maze'
import type { Tier } from '../content/tiers'
import { polarPoint } from '../session/geometry'
import { HINTS_PER_ATTEMPT, SPOUT_HIT_RADIUS } from '../session/game-session'
import type { RingMazeApp } from '../session/app'
import type { GameSession } from '../session/game-session'
import type { HintReveal, SessionSnapshot } from '../session/snapshot'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../session/stage'
import type { RouteGateWall } from '../content/solver'
import { BallTrail, GateGlow, gateNearBall, type GateRef } from './scene-fx'
import { hexToInt, type EffectiveTheme, type ThemePalette } from './palette'
import type { ThemeController } from './theme'
import type { AudioContextState, SoundEngine } from './sound-engine'

/** The HUD's Hint button and first-use dialog, as drawn (read-only, for
 * the smoke check's debug hook), plus the theme the scene is drawing
 * with and its reduced-motion flag (ticket #13). */
export interface RingMazeDebugUiState {
  hintButton: { label: string; disabled: boolean; visible: boolean }
  hintDialog: { visible: boolean; confirmLabel: string; cancelLabel: string }
  /** The effective theme the scene draws with ('light' | 'dark'). */
  theme: EffectiveTheme
  /** The accent the scene currently draws the open Maze with: its
   * Tier's accent from the active palette; the theme accent at the
   * Gallery. */
  accent: string
  /** The OS reduced-motion preference, as the scene honours it. */
  reducedMotion: boolean
  /** The completion celebration, as drawn (spec: "A completion
   * celebration after the thirtieth Maze"). */
  celebration: { visible: boolean }
  /** The sound engine's live state (ticket #14): the toggle, the
   * gesture unlock, the rolling loop and the underlying context — for
   * the smoke check to pin that audio starts on the first gesture with
   * no autoplay warnings. */
  sound: {
    readonly enabled: boolean
    readonly unlocked: boolean
    readonly rolling: boolean
    readonly contextState: AudioContextState
  }
}

const TAU = Math.PI * 2

/** The Spout's pulse: period and amplitude of the breathing radius. */
const SPOUT_PULSE_PERIOD_MS = 1100
const SPOUT_PULSE_AMPLITUDE = 3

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
/** Where the celebration banner sits: over the Maze square, above the
 * results summary (which keeps its own Stars and Pars). */
const CELEBRATION_TITLE_POINT = { x: STAGE_WIDTH / 2, y: 430 }
const CELEBRATION_BODY_POINT = { x: STAGE_WIDTH / 2, y: 480 }

/** The HUD's back button (spec: "HUD — Solve Time, back button"), in
 * stage units. Top-left corner: outside the rim, so it can never be
 * mistaken for play-area input; the hit rect is generous for a thumb. */
const BACK_RECT = { x: 0, y: 0, width: 150, height: 64 }
/** The HUD's Hint button with its remaining count (spec: "HUD — Hint
 * button with remaining count"). In the HUD band between the back
 * button and the Solve Time read-out, outside the rim. */
const HINT_RECT = { x: 170, y: 16, width: 150, height: 64 }
/** The results summary's three buttons (spec: "Results — Next, Replay
 * and Gallery"), one row under the summary text. Next sits first: the
 * common path after a solve. Gallery hides while no next Maze exists. */
const NEXT_RECT = { x: 40, y: 726, width: 150, height: 64 }
const REPLAY_RECT = { x: 206, y: 726, width: 150, height: 64 }
const GALLERY_RECT = { x: 372, y: 726, width: 150, height: 64 }
/** The first-use Hint dialog (spec: "asks for confirmation the first
 * time it is used, explaining the cost"): a modal panel over the Maze
 * with two buttons. Nothing behind it takes input while it is open. */
const DIALOG_RECT = { x: STAGE_WIDTH / 2 - 210, y: 360, width: 420, height: 260 }
const DIALOG_CONFIRM_RECT = { x: STAGE_WIDTH / 2 - 180, y: 540, width: 170, height: 64 }
const DIALOG_CANCEL_RECT = { x: STAGE_WIDTH / 2 + 10, y: 540, width: 170, height: 64 }
/**
 * Debug scene: draws the open Attempt's Maze (arc walls with Gates, Paddles,
 * fixed Pockets, Traps, Home and the Spout) and the Ball, reflecting the
 * Session's snapshot. It holds no rules: it forwards pointer events to the
 * Session in stage coordinates and redraws from the snapshot every frame;
 * the gallery's screens and the results' navigation are the app's — this
 * scene only calls it (back → Gallery, Next → the following Maze).
 */
export class DebugScene extends Phaser.Scene {
  readonly #app: RingMazeApp
  #graphics: Phaser.GameObjects.Graphics | undefined
  #solveTimeText: Phaser.GameObjects.Text | undefined
  #timerText: Phaser.GameObjects.Text | undefined
  #starPaceText: Phaser.GameObjects.Text | undefined
  #backText: Phaser.GameObjects.Text | undefined
  #resultStarsText: Phaser.GameObjects.Text | undefined
  #resultTitleText: Phaser.GameObjects.Text | undefined
  #resultDetailText: Phaser.GameObjects.Text | undefined
  #resultBestText: Phaser.GameObjects.Text | undefined
  #nextText: Phaser.GameObjects.Text | undefined
  #replayText: Phaser.GameObjects.Text | undefined
  #galleryText: Phaser.GameObjects.Text | undefined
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
   * stream's consumer — it drains once per frame and hands over the
   * Ball's snapshot for the rolling rule. */
  #sound: SoundEngine
  /** True while the first-use Hint dialog is on screen: it owns every
   * gesture until it is answered. */
  #hintDialogOpen = false
  /** The scene time (ms) the Attempt was seen solving: the Stars
   * animation's start. Null while no solve is on screen. */
  #solvedAtMs: number | null = null
  /** The Attempt this scene last drew: a new one resets the animation
   * clock (Next and Replay open fresh Attempts). */
  #drawnSession: GameSession | null = null
  /** True between a pointer-down on a HUD button and its pointer-up: the
   * events in between are the button's, not the Maze's. */
  #buttonPointerActive = false
  /** The Ball's fading trail and the passed Gates' glow (spec story:
   * "Ball trail, Gate glow"): the buffers and their update rules live in
   * scene-fx, headless-tested; the scene only feeds and draws them.
   * Reduced motion (ADR 0011) clears both instead of feeding them. */
  readonly #trail = new BallTrail()
  readonly #gateGlow = new GateGlow()

  constructor(app: RingMazeApp, controller: ThemeController, sound: SoundEngine) {
    super('debug')
    this.#app = app
    this.#controller = controller
    this.#sound = sound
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
    this.#resultStarsText?.setColor(palette.star)
    this.#resultTitleText?.setColor(accent)
    this.#resultDetailText?.setColor(palette.muted)
    this.#resultBestText?.setColor(accent)
    this.#nextText?.setColor(palette.muted)
    this.#replayText?.setColor(palette.muted)
    this.#galleryText?.setColor(palette.muted)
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
    this.#graphics = this.add.graphics()
    const palette = this.#palette
    const textStyle = { fontFamily: 'system-ui, sans-serif', fontSize: '28px', color: palette.muted }
    this.#solveTimeText = this.add
      .text(STAGE_WIDTH - 16, 16, '', { ...textStyle, color: this.#accent(this.#openTier()) })
      .setOrigin(1, 0)
    this.#timerText = this.add
      .text(STAGE_WIDTH - 16, 96, '', { ...textStyle, color: palette.fail })
      .setOrigin(1, 0)
    this.#starPaceText = this.add
      .text(STAGE_WIDTH - 16, 56, '', { ...textStyle, color: palette.star })
      .setOrigin(1, 0)
    this.#backText = this.add.text(BACK_RECT.x + 16, BACK_RECT.y + 14, '← Back', textStyle)
    this.#resultStarsText = this.add
      .text(STAGE_WIDTH / 2, 548, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '56px',
        color: palette.star,
      })
      .setOrigin(0.5)
    this.#resultTitleText = this.add
      .text(STAGE_WIDTH / 2, 620, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '48px',
        color: this.#accent(this.#openTier()),
      })
      .setOrigin(0.5)
    this.#resultDetailText = this.add
      .text(STAGE_WIDTH / 2, 676, '', textStyle)
      .setOrigin(0.5)
    this.#resultBestText = this.add
      .text(STAGE_WIDTH / 2, 706, '', { ...textStyle, color: this.#accent(this.#openTier()) })
      .setOrigin(0.5)
    this.#replayText = this.add
      .text(REPLAY_RECT.x + REPLAY_RECT.width / 2, REPLAY_RECT.y + 14, 'Replay', textStyle)
      .setOrigin(0.5, 0)
    this.#nextText = this.add
      .text(NEXT_RECT.x + NEXT_RECT.width / 2, NEXT_RECT.y + 14, 'Next', textStyle)
      .setOrigin(0.5, 0)
    this.#galleryText = this.add
      .text(GALLERY_RECT.x + GALLERY_RECT.width / 2, GALLERY_RECT.y + 14, 'Gallery', textStyle)
      .setOrigin(0.5, 0)
    this.#failText = this.add
      .text(STAGE_WIDTH / 2, 640, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '44px',
        color: palette.fail,
      })
      .setOrigin(0.5)
    this.#celebrationTitleText = this.add
      .text(CELEBRATION_TITLE_POINT.x, CELEBRATION_TITLE_POINT.y, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '56px',
        color: palette.star,
      })
      .setOrigin(0.5)
    this.#celebrationBodyText = this.add
      .text(CELEBRATION_BODY_POINT.x, CELEBRATION_BODY_POINT.y, '', textStyle)
      .setOrigin(0.5)
    this.#hintText = this.add.text(HINT_RECT.x + 16, HINT_RECT.y + 14, '', textStyle)
    this.#dialogTitleText = this.add
      .text(STAGE_WIDTH / 2, DIALOG_RECT.y + 30, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '34px',
        color: this.#accent(this.#openTier()),
      })
      .setOrigin(0.5, 0)
    this.#dialogBodyText = this.add
      .text(STAGE_WIDTH / 2, DIALOG_RECT.y + 90, '', {
        ...textStyle,
        align: 'center',
        wordWrap: { width: DIALOG_RECT.width - 60 },
      })
      .setOrigin(0.5, 0)
    this.#dialogConfirmText = this.add.text(
      DIALOG_CONFIRM_RECT.x + 26,
      DIALOG_CONFIRM_RECT.y + 14,
      'Use Hint',
      textStyle,
    )
    this.#dialogCancelText = this.add.text(
      DIALOG_CANCEL_RECT.x + 30,
      DIALOG_CANCEL_RECT.y + 14,
      'Not now',
      textStyle,
    )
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
        const sample = this.#sample(pointer)
        if (this.#hintDialogOpen) {
          // The dialog owns every gesture while it is open: nothing
          // behind it turns a Ring or releases the Ball.
          const dialogButton = this.#dialogButtonAt(sample.x, sample.y)
          if (dialogButton === 'confirm-hint') {
            this.#hintDialogOpen = false
            this.#setDialogVisible(false)
            session.confirmHintCost()
            session.useHint()
          } else if (dialogButton === 'cancel-hint') {
            this.#hintDialogOpen = false
            this.#setDialogVisible(false)
          }
          return
        }
        const button = this.#buttonAt(sample.x, sample.y)
        if (button !== null) {
          // The HUD button owns this gesture: navigate (or replay) on the
          // press and keep the Maze from reading the drag.
          this.#buttonPointerActive = true
          if (button === 'back' || button === 'gallery') {
            this.#app.toGallery()
          } else if (button === 'next') {
            this.#app.next()
          } else if (button === 'hint') {
            this.#requestHint(session)
          } else {
            session.restart()
          }
          return
        }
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
    this.input.on(
      Phaser.Input.Events.POINTER_UP,
      (pointer: Phaser.Input.Pointer) => {
        const wasButton = this.#buttonPointerActive
        this.#buttonPointerActive = false
        const session = this.#app.session
        if (wasButton || session === null) {
          return
        }
        session.pointerUp(this.#sample(pointer))
        // The coach classifies the completed gesture alongside the
        // Session, with the same tap-versus-drag rule.
        this.#app.coach?.pointerUp(this.#sample(pointer))
      },
    )
  }

  /** A live button at the point, if any: 'back', 'hint', or one of the results' three. */
  #buttonAt(x: number, y: number): 'back' | 'hint' | 'next' | 'replay' | 'gallery' | null {
    const inRect = (rect: { x: number; y: number; width: number; height: number }): boolean =>
      x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height
    if (inRect(BACK_RECT)) {
      return 'back'
    }
    if (inRect(HINT_RECT)) {
      return 'hint'
    }
    const snapshot = this.#app.session?.snapshot
    if (snapshot?.phase !== 'results' || snapshot.result !== 'solved') {
      return null
    }
    if (inRect(NEXT_RECT) && this.#app.nextIndex() !== null) {
      return 'next'
    }
    if (inRect(REPLAY_RECT)) {
      return 'replay'
    }
    if (inRect(GALLERY_RECT)) {
      return 'gallery'
    }
    return null
  }

  /** 'confirm-hint' or 'cancel-hint' when the point sits in the dialog's buttons. */
  #dialogButtonAt(x: number, y: number): 'confirm-hint' | 'cancel-hint' | null {
    const inRect = (rect: { x: number; y: number; width: number; height: number }): boolean =>
      x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height
    if (inRect(DIALOG_CONFIRM_RECT)) {
      return 'confirm-hint'
    }
    if (inRect(DIALOG_CANCEL_RECT)) {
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
      this.#hintDialogOpen = true
      this.#setDialogVisible(true)
      return
    }
    session.useHint()
  }

  /** The dialog's texts and the dim panel behind them. */
  #setDialogVisible(visible: boolean): void {
    this.#dialogTitleText?.setVisible(visible)
    this.#dialogBodyText?.setVisible(visible)
    this.#dialogConfirmText?.setVisible(visible)
    this.#dialogCancelText?.setVisible(visible)
    if (visible) {
      this.#dialogTitleText?.setText('Use a Hint?')
      this.#dialogBodyText?.setText(
        'A Hint reveals the next Gate to pass — the Gate, its Ring and the way to turn.\n\nEach Hint costs one Star (three Hints per Attempt, never below one Star).',
      )
    }
  }

  override update(time: number, deltaMs: number): void {
    const session = this.#app.session
    if (session !== this.#drawnSession) {
      // A fresh Attempt (opened, Next-ed or replayed): its solve, if any,
      // animates from zero, and no flourish of the last one survives.
      this.#drawnSession = session
      this.#solvedAtMs = null
      this.#trail.clear()
      this.#gateGlow.clear()
    }
    if (session === null) {
      // The Gallery is showing (the DOM screen covers the canvas): no
      // Ball exists, so the rolling loop (already running, say, from an
      // Attempt abandoned mid-roll) has to stop.
      this.#sound.updateBall(null)
      this.#graphics?.clear()
      return
    }
    session.tick(deltaMs)
    const snapshot = session.snapshot
    // The drained events drive sound and the Gate glow; the Ball snapshot
    // drives the rolling loop and the trail. Reduced motion feeds neither
    // flourish (ADR 0011): it clears them, so nothing draws.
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
    this.#sound.updateBall(snapshot.ball)
    // The Stars animation starts the moment a solve appears on screen.
    if (snapshot.phase === 'results' && snapshot.result === 'solved') {
      this.#solvedAtMs ??= time
    } else {
      this.#solvedAtMs = null
    }
    // An Attempt that ended under an open dialog takes the dialog with
    // it: there is no Hint left to confirm.
    if (snapshot.phase === 'results' && this.#hintDialogOpen) {
      this.#hintDialogOpen = false
      this.#setDialogVisible(false)
    }
    this.#draw(snapshot, time)
  }

  /** Phaser input coordinates are already stage coordinates (game size). */
  #sample(pointer: Phaser.Input.Pointer): { x: number; y: number; timestampMs: number } {
    const event = pointer.event as PointerEvent | undefined
    return { x: pointer.x, y: pointer.y, timestampMs: event?.timeStamp ?? 0 }
  }

  #draw(snapshot: SessionSnapshot, timeMs: number): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const palette = this.#palette
    const maze = snapshot.maze
    g.clear()

    this.#drawHitAreaGuides(maze)
    this.#drawTraps(snapshot)
    this.#drawPockets(maze)
    this.#drawRing(maze, 'outer', snapshot.rings.outer.angle, snapshot.activeRing)
    this.#drawRing(maze, 'inner', snapshot.rings.inner.angle, snapshot.activeRing)
    this.#drawGateGlow(snapshot)

    // Home at the centre: the fixed hub post the Ball rests on.
    g.fillStyle(hexToInt(palette.home), 1)
    g.fillCircle(maze.centre.x, maze.centre.y, maze.homeRadius)

    this.#drawSpout(snapshot, timeMs)
    this.#drawTrail(snapshot)
    this.#drawBall(snapshot)
    this.#drawHud(snapshot, timeMs)
    this.#drawHintReveal(snapshot)
    this.#drawCelebration(snapshot, timeMs)
  }

  /**
   * Minimal HUD and results (spec: "HUD — Solve Time, live star-pace,
   * back button", "Results — animated Stars, Solve Time and Rotation
   * against Pars, Hints used, best markers, Replay"), read from the
   * snapshot, no rules here. The fail animation is the red pulse; the
   * restart itself is the Session's, one simulated second after the Trap.
   */
  #drawHud(snapshot: SessionSnapshot, timeMs: number): void {
    this.#drawButton(this.#backText, BACK_RECT)
    this.#drawHintButton(snapshot)
    this.#drawHintDialog()
    this.#solveTimeText?.setText(`Solve ${(snapshot.solveTimeMs / 1000).toFixed(1)} s`)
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
    // once a failed Attempt has ended (nothing left to earn).
    const paceVisible = snapshot.starPace !== null && !(snapshot.phase === 'results' && snapshot.result === 'failed')
    this.#starPaceText?.setVisible(paceVisible)
    if (paceVisible) {
      this.#starPaceText?.setText(`★ pace ${snapshot.starPace}`)
    }

    const solved = snapshot.phase === 'results' && snapshot.result === 'solved'
    const failed = snapshot.phase === 'results' && snapshot.result === 'failed'
    this.#resultStarsText?.setVisible(solved)
    this.#resultTitleText?.setVisible(solved)
    this.#resultDetailText?.setVisible(solved)
    this.#resultBestText?.setVisible(solved)
    this.#replayText?.setVisible(solved)
    this.#galleryText?.setVisible(solved)
    this.#nextText?.setVisible(solved && this.#app.nextIndex() !== null)
    this.#failText?.setVisible(failed)
    if (solved) {
      this.#drawButton(this.#replayText, REPLAY_RECT)
      this.#drawButton(this.#galleryText, GALLERY_RECT)
      if (this.#app.nextIndex() !== null) {
        this.#drawButton(this.#nextText, NEXT_RECT)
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
      this.#resultStarsText?.setText(
        '★'.repeat(shown) + '☆'.repeat(Math.max(0, 3 - shown)),
      )
      this.#resultTitleText?.setText('Solved!')
      const degrees = Math.round((snapshot.rotation * 180) / Math.PI)
      const pars = snapshot.pars
      const parDegrees = pars === null ? '?' : Math.round((pars.rotationPar * 180) / Math.PI)
      const parSeconds = pars === null ? '?' : (pars.solveTimeParMs / 1000).toFixed(1)
      const hintsUsed = HINTS_PER_ATTEMPT - snapshot.hintsRemaining
      this.#resultDetailText?.setText(
        `Solve ${(snapshot.solveTimeMs / 1000).toFixed(1)} / ${parSeconds} s — Rotation ${degrees}° / ${parDegrees}° — Hints ${hintsUsed}`,
      )
      // Best markers, from the snapshot's never-regressing bests.
      const bestTime = snapshot.bestSolveTimeMs === null ? '—' : `${(snapshot.bestSolveTimeMs / 1000).toFixed(1)} s`
      this.#resultBestText?.setText(`Best ★ ${snapshot.bestStars ?? '—'} · ${bestTime}`)
    }
    if (failed) {
      // The fail animation: a red pulse for the second the Session gives
      // before the same Maze restarts from the Spout. Reduced motion
      // keeps the banner steady — the red text itself is the feedback,
      // its oscillation is the non-essential part (ADR 0011).
      const pulse = this.#controller.reducedMotion ? 1 : 0.55 + 0.45 * Math.sin((timeMs / 160) * Math.PI * 2)
      this.#failText?.setText('Swallowed!').setAlpha(pulse)
    }
  }

  /** The completion celebration (spec: "A completion celebration after
   * the thirtieth Maze"): a banner over the Maze and a one-shot ring of
   * stars, drawn only while the snapshot says this Attempt is a solved
   * one on the played set's last Maze. The state is the snapshot's; the
   * scene owns only the animation, like the Spout's pulse. */
  #drawCelebration(snapshot: SessionSnapshot, timeMs: number): void {
    const celebrating = snapshot.celebratesCompletion
    this.#celebrationTitleText?.setVisible(celebrating)
    this.#celebrationBodyText?.setVisible(celebrating)
    if (!celebrating) {
      return
    }
    this.#celebrationTitleText?.setText('Game Complete!')
    this.#celebrationBodyText?.setText(`All ${this.#app.cards().length} Mazes solved`)
    const g = this.#graphics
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
          : 0.75 + 0.25 * Math.sin((timeMs / 500) * Math.PI * 2)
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

  /** A thin box around a HUD button's hit rect, plus its label. */
  #drawButton(label: Phaser.GameObjects.Text | undefined, rect: typeof BACK_RECT): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    g.lineStyle(2, hexToInt(this.#accent(this.#openTier())), 0.7)
    g.strokeRect(rect.x + 8, rect.y + 8, rect.width - 16, rect.height - 16)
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
    if (!disabled) {
      this.#drawButton(this.#hintText, HINT_RECT)
    }
  }

  /** The first-use Hint dialog: a dim backdrop, a panel, two buttons. */
  #drawHintDialog(): void {
    const g = this.#graphics
    if (g === undefined || !this.#hintDialogOpen) {
      return
    }
    g.fillStyle(0x000000, 0.55)
    g.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT)
    g.fillStyle(hexToInt(this.#palette.bg), 1)
    g.fillRect(DIALOG_RECT.x, DIALOG_RECT.y, DIALOG_RECT.width, DIALOG_RECT.height)
    g.lineStyle(2, hexToInt(this.#accent(this.#openTier())), 0.9)
    g.strokeRect(DIALOG_RECT.x, DIALOG_RECT.y, DIALOG_RECT.width, DIALOG_RECT.height)
    this.#drawButton(this.#dialogConfirmText, DIALOG_CONFIRM_RECT)
    this.#drawButton(this.#dialogCancelText, DIALOG_CANCEL_RECT)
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
    const g = this.#graphics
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
    const g = this.#graphics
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
      },
      theme: this.#palette.name,
      accent: this.#accent(this.#openTier()),
      reducedMotion: this.#controller.reducedMotion,
      celebration: { visible: snapshot?.celebratesCompletion === true },
      sound: {
        enabled: this.#sound.enabled,
        unlocked: this.#sound.unlocked,
        rolling: this.#sound.rolling,
        contextState: this.#sound.contextState(),
      },
    }
  }

  /** Pockets are fixed: two radial lips at absolute angles, outside any Ring. */
  #drawPockets(maze: MazeModel): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    g.lineStyle(4, hexToInt(this.#palette.pocket), 1)
    for (const pocket of maze.pockets) {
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

  /** Traps are annular sectors fixed to a Ring: they turn with it. */
  #drawTraps(snapshot: SessionSnapshot): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const maze = snapshot.maze
    for (const ring of ['outer', 'inner'] as const) {
      const ringAngle = snapshot.rings[ring].angle
      for (const trap of maze[ring].traps) {
        const start = trap.angle - trap.halfAngle + ringAngle
        const end = trap.angle + trap.halfAngle + ringAngle
        g.fillStyle(hexToInt(this.#palette.trap), 0.35)
        g.beginPath()
        g.arc(maze.centre.x, maze.centre.y, trap.outerRadius, start, end)
        g.arc(maze.centre.x, maze.centre.y, trap.innerRadius, end, start, true)
        g.closePath()
        g.fillPath()
        g.lineStyle(2, hexToInt(this.#palette.trap), 0.9)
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
    const g = this.#graphics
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
    const g = this.#graphics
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

  /** The Ball, coloured by its state, drawn last so it sits on top. */
  #drawBall(snapshot: SessionSnapshot): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const ball = snapshot.ball
    const palette = this.#palette
    const color = ball.state === 'home' ? hexToInt(palette.home) : ball.state === 'trapped' ? hexToInt(palette.trap) : hexToInt(palette.ball)
    g.fillStyle(color, ball.state === 'trapped' ? 0.4 : 1)
    g.fillCircle(ball.x, ball.y, ball.radius)
    g.lineStyle(1.5, hexToInt(palette.ballStroke), 0.9)
    g.strokeCircle(ball.x, ball.y, ball.radius)
  }

  /** Faint circles marking the hit-area thresholds in stage units. */
  #drawHitAreaGuides(maze: MazeModel): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    g.lineStyle(1, hexToInt(this.#palette.guide), 1)
    g.strokeCircle(maze.centre.x, maze.centre.y, maze.inner.outerWall.radius)
    g.strokeCircle(maze.centre.x, maze.centre.y, maze.outer.outerWall.radius)
    // The Spout's generous tap target (spec: "a generous tap target around
    // the Spout and Ball"), drawn so it can be checked by hand.
    g.lineStyle(1, hexToInt(this.#palette.guide), 1)
    g.strokeCircle(maze.spout.x, maze.spout.y, SPOUT_HIT_RADIUS)
  }

  #drawRing(maze: MazeModel, ring: RingId, angle: number, activeRing: RingId | null): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const ringModel = maze[ring]
    const color = activeRing === ring ? hexToInt(this.#accent(this.#openTier())) : hexToInt(this.#palette.wall)
    this.#drawWall(maze.centre, ringModel.outerWall, angle, 5, color)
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

  /** A wall is a full circle with its Gates cut out as arc gaps. */
  #drawWall(
    centre: { x: number; y: number },
    wall: { radius: number; gates: readonly { angle: number; halfAngle: number }[] },
    ringAngle: number,
    lineWidth: number,
    color: number,
  ): void {
    const g = this.#graphics
    if (g === undefined || wall.gates.length === 0) {
      return
    }
    const gates = [...wall.gates].sort((a, b) => a.angle - b.angle)
    g.lineStyle(lineWidth, color, 1)
    for (let i = 0; i < gates.length; i++) {
      const current = gates[i]
      if (current === undefined) {
        continue
      }
      const next = gates[(i + 1) % gates.length] ?? current
      const start = current.angle + current.halfAngle + ringAngle
      let end = next.angle - next.halfAngle + ringAngle
      if (end <= start) {
        end += TAU
      }
      g.beginPath()
      g.arc(centre.x, centre.y, wall.radius, start, end)
      g.strokePath()
    }
  }

  /**
   * The Spout, breathing while it is ready: the Ball is waiting and an
   * Entry Gate sits beneath it (snapshot.spoutReady), so a tap will
   * release. Readiness and phase come from the snapshot; the scene owns
   * only the animation (spec: "Spout ready signal"). A ready-looking but
   * steady Spout is drawn once the Ball is running or the gate is away.
   * Reduced motion holds the ready Spout steady at its full radius —
   * readiness still reads (bright, ringed), it just does not breathe.
   */
  #drawSpout(snapshot: SessionSnapshot, timeMs: number): void {
    const g = this.#graphics
    if (g === undefined) {
      return
    }
    const { spout } = snapshot.maze
    const accent = hexToInt(this.#accent(this.#openTier()))
    const pulsing = snapshot.phase === 'ready' && snapshot.spoutReady
    const breathing = pulsing && !this.#controller.reducedMotion
      ? Math.sin((timeMs / SPOUT_PULSE_PERIOD_MS) * Math.PI * 2)
      : 0
    const radius = 12 + (pulsing ? SPOUT_PULSE_AMPLITUDE * (breathing + 1) * 0.5 : 0)
    g.lineStyle(4, accent, 1)
    g.beginPath()
    g.moveTo(spout.x, spout.y)
    g.lineTo(spout.x, snapshot.maze.centre.y - snapshot.maze.outer.outerWall.radius + 6)
    g.strokePath()
    g.fillStyle(accent, pulsing ? 0.75 + 0.25 * breathing : 0.85)
    g.fillCircle(spout.x, spout.y, radius)
    g.lineStyle(1.5, accent, 0.9)
    g.strokeCircle(spout.x, spout.y, radius)
  }
}
