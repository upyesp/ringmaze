import { SPOUT_HIT_RADIUS } from '../session/game-session'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../session/stage'
import { SHARE_GLYPH_BOX } from './share-icons'

/**
 * The game screen's layout, in stage units: where the Maze is drawn on
 * the stage, and the rectangles of everything the player taps around it.
 *
 * Pure data and arithmetic — no Phaser, no DOM — so the qualities a player
 * feels (nothing tappable overlaps anything else tappable, every target
 * clears the 44 px minimum on a phone, the results never run into the
 * Maze) are pinned headlessly in tests/layout.test.ts. The scene draws
 * from these values and converts pointer positions with the same two
 * functions, so what is drawn and what is hit cannot drift apart.
 */

/** A stage point, or a stage rectangle (its top-left corner and size). */
export interface StagePoint {
  readonly x: number
  readonly y: number
}

export interface StageRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * How far below its own coordinates the Maze is drawn, in stage units.
 *
 * The Maze model's frame (ADR 0004's geometry; every Maze shares it) puts
 * the Maze in the top third of the stage — its centre at y 340 — which is
 * right for the physics and wrong for a thumb: one-handed, the hand
 * covers the empty bottom of the screen while the Rings sit up top. The
 * scene draws every Maze coordinate this much lower, putting the centre
 * at 42% of the stage height, and maps Maze gestures back by the same
 * amount (ADR 0013; rebalanced in 2026's UI polish, ticket #96: the
 * Maze's lowest ink must clear the results card's top border by a
 * breathing band, and the column must not leave a dead band between the
 * header and the Maze's top). The Maze's coordinates — and everything
 * derived from them: the generator, the solver, the Route, the physics —
 * are untouched.
 */
export const MAZE_DRAW_OFFSET_Y = 76

/** A point in the Maze's own coordinates, at its drawn position on the
 * stage: where the scene draws it and where a player sees it. */
export function onStage(point: StagePoint): StagePoint {
  return { x: point.x, y: point.y + MAZE_DRAW_OFFSET_Y }
}

/** A point on the stage — where a pointer landed — in the Maze's own
 * coordinates, as the Session, the coach and the hit tests expect it. */
export function inMaze(point: StagePoint): StagePoint {
  return { x: point.x, y: point.y - MAZE_DRAW_OFFSET_Y }
}

/**
 * Every tappable rectangle on the game screen is this tall, in stage
 * units. The stage fills a phone's width, so on the narrowest phone the
 * game supports (320 × 568) one stage unit is 0.548 CSS px and this is
 * 53 px; on 360 × 640 it is 59 px. That clears Apple's 44 pt and
 * Material's 48 dp minima with margin (ticket #95: the previous 88-unit
 * areas rode the minimum, and before them 64-unit areas were 30–35 px
 * on those phones). The visible frame inside the area is shorter
 * ({@link BUTTON_FRAME_HEIGHT}); the rest is invisible margin, so the
 * buttons look the same and are harder to miss.
 */
export const BUTTON_HIT_HEIGHT = 96

/** The outline drawn inside a button's hit area: what a player aims at. */
export const BUTTON_FRAME_HEIGHT = 64

/**
 * The HUD's two buttons (spec: "HUD — Solve Time, back button", "HUD —
 * Hint button with remaining count"), across the top of the stage, in the
 * band above the Spout's tap target. They stay at the top on purpose: a
 * press on Hint spends a Hint once the first-run confirmation is done, so
 * it should sit away from the resting thumb.
 */
export const HUD = {
  /** Top-left corner: outside the rim, so it can never be mistaken for
   * play-area input. */
  back: { x: 0, y: 0, width: 150, height: BUTTON_HIT_HEIGHT },
  /** Between the back button and the Solve Time read-out. */
  hint: { x: 170, y: 0, width: 150, height: BUTTON_HIT_HEIGHT },
} as const satisfies Record<string, StageRect>

/**
 * Every text the game screen draws shares one font family and one
 * default size (the scene's base text style): the read-outs, the
 * buttons' labels and the results rows inherit it, and the pixel e2e
 * re-measures the Share label with the same two values, so the probe
 * and the drawing cannot drift apart.
 */
export const TEXT_FONT_FAMILY = 'system-ui, sans-serif'
export const TEXT_FONT_SIZE = 28

/** The vertical pitch between the HUD read-out lines
 * ({@link HUD_READOUTS}): a timed Maze can show all three at once, so
 * they never share a line. */
const READOUT_PITCH = 40

/**
 * The HUD's read-outs (spec: "HUD — Solve Time, live star-pace, Timer
 * countdown"): right-aligned lines stacked at the stage's top right,
 * beside the Back button — Solve Time, star pace, Timer, top to bottom.
 * One home for the placement (ADR 0013): the scene draws the lines from
 * it and the pixels e2e derives its ink strips and marks from it, so
 * what is drawn and what is probed cannot drift apart.
 */
export const HUD_READOUTS = {
  /** Every line's shared right edge: the results card's right margin
   * (24 units in from the stage's edge), not the screen's 16 — the
   * header and the card share one right line. */
  rightEdge: STAGE_WIDTH - 24,
  /** The lines' centre ys, top to bottom. The first sits on the Back
   * row's line (its frame's centre), so the header reads as one calm
   * row instead of a line floating above the button; the rest follow at
   * {@link READOUT_PITCH}. */
  lineYs: [
    centreOf(frameOf(HUD.back)).y,
    centreOf(frameOf(HUD.back)).y + READOUT_PITCH,
    centreOf(frameOf(HUD.back)).y + 2 * READOUT_PITCH,
  ],
} as const

/** The open Maze's name (its card's label) sits under the HUD, at the
 * left: the right of that band is the Timer's. */
export const MAZE_TITLE_POINT: StagePoint = { x: 16, y: 98 }
export const MAZE_TITLE_FONT_SIZE = 24

/**
 * The Results (spec: "Results — animated Stars, Solve Time and Rotation
 * against Pars, Hints used, best markers, Replay") as a card in the
 * bottom third of the stage: clear of the Maze above it, with every row
 * on its own line. Next is the primary action; Replay and Gallery follow.
 */
export const RESULTS_CARD: StageRect = { x: 24, y: 686, width: STAGE_WIDTH - 48, height: 304 }
export const RESULTS = {
  /** First: the common path after a solve. Hidden on the played set's
   * last Maze, which has no next one. The day Maze's Share takes this
   * slot instead (ADR 0025): a day Maze has no Next, its Results show
   * Share where Next would sit — the two share one slot by design,
   * never on screen together. */
  next: { x: 40, y: 888, width: 150, height: BUTTON_HIT_HEIGHT },
  replay: { x: 206, y: 888, width: 150, height: BUTTON_HIT_HEIGHT },
  gallery: { x: 372, y: 888, width: 150, height: BUTTON_HIT_HEIGHT },
  /** The day Maze's Share (ADR 0025, ticket #81): the slot Next leaves
   * free on day Results — day Mazes are in no Tier and have no next
   * Maze. Hidden on story and Custom solves. */
  share: { x: 40, y: 888, width: 150, height: BUTTON_HIT_HEIGHT },
  /** The day Results' Replay (ADR 0025 amendment, 2026-12-16, ticket
   * #92): the two-button day row spans the card — Share keeps its slot
   * and Replay takes the row's rightmost slot, the mirror of Share
   * about the card's centre, so the card's right third no longer reads
   * as missing. It never coexists with Gallery (a day Results has
   * none), so the two share the slot exactly as Share and Next share
   * theirs. Story and Custom Replay keep {@link replay}'s middle
   * slot. */
  dayReplay: { x: 372, y: 888, width: 150, height: BUTTON_HIT_HEIGHT },
} as const satisfies Record<string, StageRect>

/** The Replay button's rectangle for the Attempt on screen: a day
 * Maze's Replay is the mirrored rightmost slot (ADR 0025 amendment,
 * ticket #92 — a day Results has no Gallery), a story or Custom Replay
 * keeps the middle slot. One home for the rule: the scene's hit test
 * and its draw pass both read it, so the tap and the frame cannot
 * disagree about which slot Replay sits in. */
export function replayRectFor(openDay: unknown): StageRect {
  return openDay !== null ? RESULTS.dayReplay : RESULTS.replay
}

/** The rows' font sizes, and where each row's top sits. */
export const RESULT_TEXT = { stars: 44, title: 34, detail: 24, best: 24 } as const
export const RESULT_ROWS = { stars: 696, title: 760, detail: 810, best: 848 } as const

/**
 * How much the Share glyph renders larger than its {@link SHARE_GLYPH_BOX}-unit
 * icon box (ticket #94): 9/8 grows every family's ink about two stage
 * units, so the icon reads beside the label at phone size instead of
 * as a stray mark.
 */
export const SHARE_GLYPH_SCALE = 9 / 8

/**
 * The gap between the scaled glyph box's right edge and the label's
 * left edge (ticket #94): one deliberate icon-plus-label group, not a
 * drawing glued to the word.
 */
export const SHARE_GLYPH_GAP = 8

/** Where the Share glyph and its label sit when drawn as one centred
 * group (ticket #94): the total — scaled glyph box, gap, label —
 * centred horizontally in the button frame, the glyph's box left of the
 * frame centre and the label right of it. The glyph's vertical anchor
 * is the label's cap-height centre, which only the scene knows (it
 * reads the label's own ink), so this contract is horizontal only. */
export interface ShareGlyphGroupLayout {
  /** The scaled glyph box's centre x in the frame. */
  readonly glyphCentreX: number
  /** The label's centre x beside it. */
  readonly labelCentreX: number
}

/** Lay the Share button's glyph + label group out from the frame's
 * centre x and the label's drawn width. The scene passes its label's
 * live width at draw time and the pixel e2e measures the same string
 * the same way, so probe and drawing cannot drift apart. */
export function shareGlyphGroupLayout(frameCentreX: number, labelWidth: number): ShareGlyphGroupLayout {
  const box = SHARE_GLYPH_BOX * SHARE_GLYPH_SCALE
  return {
    glyphCentreX: frameCentreX - (labelWidth + SHARE_GLYPH_GAP) / 2,
    labelCentreX: frameCentreX + (box + SHARE_GLYPH_GAP) / 2,
  }
}

/** The Share's outcome notice ("Link copied…"): a stage-level line
 * under the Maze, clear of the results card's own rows — the same band
 * the fail banner speaks from, which a solved Attempt never uses. */
export const SHARE_NOTICE_POINT: StagePoint = { x: STAGE_WIDTH / 2, y: 648 }
export const SHARE_NOTICE_FONT_SIZE = 22

/** The Hint confirmation panel's width; its height follows its text. */
export const HINT_DIALOG_WIDTH = 420
/** The panel's inner margin: its title, body and buttons sit this far in. */
export const HINT_DIALOG_PADDING = 28
const DIALOG_TITLE_GAP = 14
const DIALOG_BUTTONS_GAP = 24
const DIALOG_BUTTON_GAP = 16

/** Where the first-use Hint dialog's parts sit, from its real text. */
export interface HintDialogLayout {
  /** The panel: as tall as its title, body and buttons need. */
  readonly panel: StageRect
  /** Top-centre of the title text. */
  readonly title: StagePoint
  /** Top-centre of the body text. */
  readonly body: StagePoint
  /** The body's wrapping width (the panel's inner width). */
  readonly bodyWrapWidth: number
  readonly confirm: StageRect
  readonly cancel: StageRect
}

/**
 * Lay out the first-use Hint dialog (spec: "asks for confirmation the
 * first time it is used, explaining the cost") from the heights its texts
 * really render at, so the body can never run over the buttons or the
 * buttons out of the panel — which a fixed panel let a six-line body do.
 * The panel is centred on `centreOn` (the drawn Maze's centre) and kept
 * on the stage.
 */
export function hintDialogLayout(
  text: { readonly titleHeight: number; readonly bodyHeight: number },
  centreOn: StagePoint,
): HintDialogLayout {
  const panelX = STAGE_WIDTH / 2 - HINT_DIALOG_WIDTH / 2
  const titleTop = HINT_DIALOG_PADDING
  const bodyTop = titleTop + text.titleHeight + DIALOG_TITLE_GAP
  const buttonsTop = bodyTop + text.bodyHeight + DIALOG_BUTTONS_GAP
  const panelHeight = buttonsTop + BUTTON_HIT_HEIGHT + HINT_DIALOG_PADDING
  const panelY = Math.max(0, Math.min(STAGE_HEIGHT - panelHeight, centreOn.y - panelHeight / 2))
  const buttonWidth = (HINT_DIALOG_WIDTH - 2 * HINT_DIALOG_PADDING - DIALOG_BUTTON_GAP) / 2
  return {
    panel: { x: panelX, y: panelY, width: HINT_DIALOG_WIDTH, height: panelHeight },
    title: { x: panelX + HINT_DIALOG_WIDTH / 2, y: panelY + titleTop },
    body: { x: panelX + HINT_DIALOG_WIDTH / 2, y: panelY + bodyTop },
    bodyWrapWidth: HINT_DIALOG_WIDTH - 2 * HINT_DIALOG_PADDING,
    confirm: { x: panelX + HINT_DIALOG_PADDING, y: panelY + buttonsTop, width: buttonWidth, height: BUTTON_HIT_HEIGHT },
    cancel: {
      x: panelX + HINT_DIALOG_PADDING + buttonWidth + DIALOG_BUTTON_GAP,
      y: panelY + buttonsTop,
      width: buttonWidth,
      height: BUTTON_HIT_HEIGHT,
    },
  }
}

/** The outline drawn inside a button's hit area ({@link BUTTON_FRAME_HEIGHT}
 * tall, 8 in from the sides, centred vertically). */
export function frameOf(hit: StageRect): StageRect {
  return {
    x: hit.x + 8,
    y: hit.y + (hit.height - BUTTON_FRAME_HEIGHT) / 2,
    width: hit.width - 16,
    height: BUTTON_FRAME_HEIGHT,
  }
}

/** A rectangle's centre. */
export function centreOf(rect: StageRect): StagePoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

/** True when the point lies in the rectangle (its left and top edges
 * inclusive, its right and bottom edges exclusive). */
export function pointInRect(point: StagePoint, rect: StageRect): boolean {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  )
}

/** True when a circle and a rectangle share any point. */
export function circleMeetsRect(centre: StagePoint, radius: number, rect: StageRect): boolean {
  const nearestX = Math.max(rect.x, Math.min(centre.x, rect.x + rect.width))
  const nearestY = Math.max(rect.y, Math.min(centre.y, rect.y + rect.height))
  return Math.hypot(centre.x - nearestX, centre.y - nearestY) <= radius
}

/** True when two rectangles share any area (edges may touch). */
export function rectsOverlap(a: StageRect, b: StageRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  )
}

/** The Spout's tap target where the player sees it: the Spout's drawn
 * position and the Session's generous hit radius ({@link SPOUT_HIT_RADIUS}). */
export function spoutTargetOnStage(spout: StagePoint): { readonly centre: StagePoint; readonly radius: number } {
  return { centre: onStage(spout), radius: SPOUT_HIT_RADIUS }
}
