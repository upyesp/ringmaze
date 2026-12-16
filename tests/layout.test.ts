import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createHandmadeMaze } from '../src/content/maze'
import { SPOUT_HIT_RADIUS } from '../src/session/game-session'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../src/session/stage'
import {
  BUTTON_FRAME_HEIGHT,
  BUTTON_HIT_HEIGHT,
  HUD,
  HUD_READOUTS,
  MAZE_DRAW_OFFSET_Y,
  MAZE_TITLE_FONT_SIZE,
  MAZE_TITLE_POINT,
  RESULTS,
  RESULTS_CARD,
  RESULT_ROWS,
  RESULT_TEXT,
  SHARE_GLYPH_GAP,
  SHARE_GLYPH_SCALE,
  centreOf,
  circleMeetsRect,
  frameOf,
  hintDialogLayout,
  inMaze,
  onStage,
  pointInRect,
  rectsOverlap,
  replayRectFor,
  shareGlyphGroupLayout,
  type StageRect,
} from '../src/presentation/layout'
import { SHARE_GLYPH_BOX, shareGlyphPrimitives } from '../src/presentation/share-icons'

/**
 * The game screen's layout invariants, headlessly (the scene draws from
 * the same values). What a player feels is pinned here: the Maze sits
 * where a thumb reaches it, nothing tappable overlaps anything else
 * tappable, every target clears the phone minimum, and the results and
 * the Hint dialog fit what they show.
 */
const maze = createHandmadeMaze()
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')

/** Every tappable rectangle on the game screen. */
const EVERY_BUTTON: readonly StageRect[] = [
  HUD.back,
  HUD.hint,
  RESULTS.next,
  RESULTS.replay,
  RESULTS.dayReplay,
  RESULTS.gallery,
]

/** A text row is never taller than this multiple of its font size (the
 * tallest common system-ui line boxes come in under 1.25). */
const MAX_LINE_BOX = 1.3

describe('where the Maze sits on the game screen', () => {
  it('is drawn in the middle band of the stage, not in its top third', () => {
    const centreY = onStage(maze.centre).y
    expect(centreY / STAGE_HEIGHT).toBeGreaterThan(0.4)
    expect(centreY / STAGE_HEIGHT).toBeLessThan(0.5)
  })

  it('leaves the Maze whole: the Spout target under the HUD, the Paddle tips above the stage bottom', () => {
    expect(onStage(maze.spout).y - SPOUT_HIT_RADIUS).toBeGreaterThan(HUD.hint.y + HUD.hint.height)
    const paddleTips = maze.outer.paddles.reduce((furthest, paddle) => Math.max(furthest, paddle.outerRadius), 0)
    expect(onStage(maze.centre).y + paddleTips).toBeLessThan(STAGE_HEIGHT)
  })

  it('clears the results card’s top border by a breathing band, whatever angle the Rings froze at', () => {
    // Ticket #96: with the Maze’s centre 100 units down, the lowest
    // possible maze ink — a Paddle tip at its 240-unit reach, plus half
    // the scene’s 5-wide paddle stroke — sat 3.5 units above the card’s
    // border: grazing, merged with it by antialiasing on a phone (the
    // screenshot the UI review came from). The card must be clear by a
    // breathing band (24 stage units ≈ 15 CSS px at fit-width on a
    // 360-wide phone), and the Maze’s top ink must still clear the
    // header block — pulling the Maze up is bounded by the Maze’s name.
    const paddleTip = maze.outer.paddles.reduce((furthest, paddle) => Math.max(furthest, paddle.outerRadius), 0)
    const lowestMazeInk = onStage(maze.centre).y + paddleTip + 2.5
    const BREATHING_BAND = 24
    expect(RESULTS_CARD.y - lowestMazeInk).toBeGreaterThanOrEqual(BREATHING_BAND)

    const rimTopInk = onStage(maze.centre).y - (maze.outer.outerWall.radius + 2.5)
    const titleBottom = MAZE_TITLE_POINT.y + MAZE_TITLE_FONT_SIZE * MAX_LINE_BOX
    expect(rimTopInk - titleBottom).toBeGreaterThanOrEqual(12)
  })

  it('converts between Maze and stage coordinates by exactly the draw offset', () => {
    for (const point of [maze.centre, maze.spout, { x: 0, y: 0 }, { x: 562.5, y: 1000 }]) {
      expect(onStage(point).y - point.y).toBe(MAZE_DRAW_OFFSET_Y)
      expect(onStage(point).x).toBe(point.x)
      expect(inMaze(onStage(point))).toEqual(point)
    }
  })
})

describe('the tappable rectangles', () => {
  it('no HUD button overlaps the Spout\'s tap target', () => {
    for (const rect of [HUD.back, HUD.hint]) {
      expect(circleMeetsRect(onStage(maze.spout), SPOUT_HIT_RADIUS, rect), JSON.stringify(rect)).toBe(false)
    }
  })

  it('the tap that used to land on Hint — just above the Spout\'s centre — now belongs to the Spout alone', () => {
    // 24 units above the Spout's centre: inside the Spout's generous
    // target, and in the old layout inside Hint's hit area, where after
    // the first-run confirmation it silently spent a Hint.
    const misAim = { x: maze.spout.x, y: onStage(maze.spout).y - 24 }
    expect(Math.hypot(misAim.x - onStage(maze.spout).x, misAim.y - onStage(maze.spout).y)).toBeLessThanOrEqual(SPOUT_HIT_RADIUS)
    for (const rect of EVERY_BUTTON) {
      expect(pointInRect(misAim, rect), JSON.stringify(rect)).toBe(false)
    }
  })

  it('every button is a tall hit area with a shorter frame centred inside it', () => {
    for (const hit of EVERY_BUTTON) {
      expect(hit.height, JSON.stringify(hit)).toBe(BUTTON_HIT_HEIGHT)
      const frame = frameOf(hit)
      expect(frame.height).toBe(BUTTON_FRAME_HEIGHT)
      expect(frame.y).toBeGreaterThan(hit.y)
      expect(frame.y + frame.height).toBeLessThan(hit.y + hit.height)
      expect(frame.x).toBeGreaterThan(hit.x)
      expect(frame.x + frame.width).toBeLessThan(hit.x + hit.width)
      const centre = centreOf(frame)
      expect(pointInRect(centre, hit), 'the label can sit at the frame\'s centre').toBe(true)
    }
  })

  it('carries ticket #95’s comfortable hit height, the results row still inside the card', () => {
    // Ticket #95: at 88 stage units the hit areas ride Apple's 44 pt
    // minimum — a hair under it on an iPhone at fit-width, by the
    // ticket's measure — with no margin for a taller safe-area inset.
    // The ticket fixes 96 units: the per-phone pins below turn that
    // into ≈ 53 CSS px on the narrowest supported phone, and the row
    // (888 + 96 = 984) stays inside the card (bottom 990).
    expect(BUTTON_HIT_HEIGHT).toBeGreaterThanOrEqual(96)
    for (const button of [RESULTS.next, RESULTS.replay, RESULTS.gallery, RESULTS.share]) {
      expect(button.y + button.height, JSON.stringify(button)).toBeLessThanOrEqual(RESULTS_CARD.y + RESULTS_CARD.height)
    }
  })

  it('the results buttons sit side by side inside the card', () => {
    const buttons = [RESULTS.next, RESULTS.replay, RESULTS.gallery]
    for (let i = 0; i < buttons.length; i++) {
      expect(rectsOverlap(buttons[i]!, RESULTS_CARD)).toBe(true)
      expect(buttons[i]!.x).toBeGreaterThanOrEqual(RESULTS_CARD.x)
      expect(buttons[i]!.x + buttons[i]!.width).toBeLessThanOrEqual(RESULTS_CARD.x + RESULTS_CARD.width)
      for (let j = i + 1; j < buttons.length; j++) {
        expect(rectsOverlap(buttons[i]!, buttons[j]!)).toBe(false)
      }
    }
  })

  it('the Share button takes the slot the day Results leave free, clear of the siblings it shows with', () => {
    // The day Maze has no Next (ADR 0025), so its Results show Share
    // where Next would sit — one free slot in the same row — and Share
    // never coexists with Next: they share one slot by design.
    expect(rectsOverlap(RESULTS.share, RESULTS.next)).toBe(true)
    for (const sibling of [RESULTS.replay, RESULTS.gallery]) {
      expect(rectsOverlap(RESULTS.share, sibling)).toBe(false)
    }
    expect(rectsOverlap(RESULTS.share, RESULTS_CARD)).toBe(true)
    expect(RESULTS.share.y).toBe(RESULTS.replay.y)
    expect(RESULTS.share.height).toBe(RESULTS.replay.height)
  })

  it('the day Results row mirrors the card: Replay right-aligns while Share keeps the left slot', () => {
    // Ticket C2 (#92): the two-button day row left-packed, leaving a
    // 32%-of-card empty band on the right that read as missing content,
    // so the row now spans the card — Share keeps its leftmost slot and
    // Replay takes the rightmost, the mirror of Share about the card's
    // centre (x 372: the ticket's worked x 602 assumed an 800-unit
    // stage, but the stage is 562.5 wide). The story and Custom Replay
    // keep the middle slot (ADR 0025 amendment, 2026-12-16).
    expect(RESULTS.dayReplay.x).toBe(372)
    expect(RESULTS.dayReplay.width).toBe(RESULTS.replay.width)
    expect(RESULTS.dayReplay.y).toBe(RESULTS.share.y)
    expect(RESULTS.dayReplay.height).toBe(RESULTS.share.height)
    // It never coexists with Gallery — a day Results has none — so the
    // two share the rightmost slot by design, exactly as Share and Next
    // share the left one; the slots it never shares with stay clear.
    expect(rectsOverlap(RESULTS.dayReplay, RESULTS.gallery)).toBe(true)
    for (const sibling of [RESULTS.share, RESULTS.next, RESULTS.replay]) {
      expect(rectsOverlap(RESULTS.dayReplay, sibling)).toBe(false)
    }
    expect(rectsOverlap(RESULTS.dayReplay, RESULTS_CARD)).toBe(true)
  })
})

describe('the results', () => {
  it('are a card clear of the Maze, inside the stage', () => {
    const paddleTips = maze.outer.paddles.reduce((furthest, paddle) => Math.max(furthest, paddle.outerRadius), 0)
    expect(RESULTS_CARD.y).toBeGreaterThan(onStage(maze.centre).y + paddleTips)
    expect(RESULTS_CARD.y).toBeGreaterThanOrEqual(0)
    expect(RESULTS_CARD.x).toBeGreaterThanOrEqual(0)
    expect(RESULTS_CARD.y + RESULTS_CARD.height).toBeLessThanOrEqual(STAGE_HEIGHT)
    expect(RESULTS_CARD.x + RESULTS_CARD.width).toBeLessThanOrEqual(STAGE_WIDTH)
  })

  it('give every row its own line: no row runs into the next, nor into the buttons', () => {
    // Each row's bottom at its tallest plausible line box, against the
    // next row's top — the overlap the old results had (stars on the rim,
    // the detail and best lines on each other, both on the buttons).
    const rows: { name: keyof typeof RESULT_ROWS; bottom: number }[] = [
      { name: 'stars', bottom: RESULT_ROWS.stars + RESULT_TEXT.stars * MAX_LINE_BOX },
      { name: 'title', bottom: RESULT_ROWS.title + RESULT_TEXT.title * MAX_LINE_BOX },
      { name: 'detail', bottom: RESULT_ROWS.detail + RESULT_TEXT.detail * MAX_LINE_BOX },
      { name: 'best', bottom: RESULT_ROWS.best + RESULT_TEXT.best * MAX_LINE_BOX },
    ]
    for (let i = 0; i < rows.length - 1; i++) {
      expect(rows[i]!.bottom, `${rows[i]!.name} over ${rows[i + 1]!.name}`).toBeLessThanOrEqual(RESULT_ROWS[rows[i + 1]!.name])
    }
    expect(rows[rows.length - 1]!.bottom).toBeLessThanOrEqual(RESULTS.next.y)
    // And inside the card, top and bottom.
    expect(RESULT_ROWS.stars).toBeGreaterThan(RESULTS_CARD.y)
    expect(RESULTS.next.y + RESULTS.next.height).toBeLessThan(RESULTS_CARD.y + RESULTS_CARD.height)
  })
})

/**
 * The Share glyph and its label draw as one centred group (ticket #94):
 * the glyph enlarged from its 24-unit icon box and the label beside it,
 * together centred in the button frame the way Replay's label alone
 * already is. The scene and the pixel e2e's probe band (share-button.spec.ts)
 * read the same function, so the contract has one home.
 */
describe('the Share button’s centred glyph group', () => {
  const frame = frameOf(RESULTS.share)
  const centreX = centreOf(frame).x
  const box = SHARE_GLYPH_BOX * SHARE_GLYPH_SCALE

  it('centres glyph + gap + label as one group in the button frame', () => {
    for (const labelWidth of [40, 60, 76, 90]) {
      const group = shareGlyphGroupLayout(centreX, labelWidth)
      const groupLeft = group.glyphCentreX - box / 2
      const groupRight = group.labelCentreX + labelWidth / 2
      expect((groupLeft + groupRight) / 2, `label width ${labelWidth}`).toBeCloseTo(centreX, 6)
    }
  })

  it('keeps the scaled glyph clear of the label by the shared gap, inside the frame', () => {
    // “Share” at the label size measures ~70–80 units on every common
    // system font; 76 stands in for it.
    const group = shareGlyphGroupLayout(centreX, 76)
    expect(group.labelCentreX - 76 / 2 - (group.glyphCentreX + box / 2)).toBe(SHARE_GLYPH_GAP)
    expect(group.glyphCentreX - box / 2).toBeGreaterThanOrEqual(frame.x)
    expect(group.labelCentreX + 76 / 2).toBeLessThanOrEqual(frame.x + frame.width)
  })

  it('puts the glyph left of the frame centre and the label right of it', () => {
    const group = shareGlyphGroupLayout(centreX, 76)
    expect(group.glyphCentreX).toBeLessThan(centreX)
    expect(group.labelCentreX).toBeGreaterThan(centreX)
  })

  it('enlarges the glyph’s ink about two stage units over the unscaled 24-unit box', () => {
    // The widest family's ink (Material's three dots), stroke included,
    // measured from the same exported primitives the scene renders.
    let left = SHARE_GLYPH_BOX
    let right = 0
    for (const primitive of shareGlyphPrimitives('android')) {
      const mark = (x: number, r: number): void => {
        left = Math.min(left, x - r)
        right = Math.max(right, x + r)
      }
      if (primitive.kind === 'dot') mark(primitive.cx, primitive.r)
      else {
        for (const command of primitive.commands) {
          if (command.c === 'A') mark(command.cx, command.r + 1)
          else mark(command.x, 1)
        }
      }
    }
    const ink = right - left
    expect(ink * SHARE_GLYPH_SCALE - ink, 'ink growth in stage units').toBeGreaterThan(1.5)
    expect(ink * SHARE_GLYPH_SCALE - ink).toBeLessThan(2.5)
  })
})

describe('the first-use Hint dialog', () => {
  const titleHeight = 41

  it('grows with its text: the body never reaches the buttons, the buttons never leave the panel', () => {
    // From a terse body to one that wraps to a dozen lines.
    for (const bodyHeight of [100, 160, 220, 280, 340]) {
      const layout = hintDialogLayout({ titleHeight, bodyHeight }, onStage(maze.centre))
      const label = `body ${bodyHeight} tall`
      expect(layout.body.y + bodyHeight, label).toBeLessThanOrEqual(layout.confirm.y)
      expect(layout.confirm.y + layout.confirm.height, label).toBeLessThanOrEqual(layout.panel.y + layout.panel.height)
      expect(layout.title.y, label).toBeGreaterThan(layout.panel.y)
      expect(layout.panel.y, label).toBeGreaterThanOrEqual(0)
      expect(layout.panel.y + layout.panel.height, label).toBeLessThanOrEqual(STAGE_HEIGHT)
      expect(rectsOverlap(layout.confirm, layout.cancel), label).toBe(false)
      expect(layout.confirm.x, label).toBeGreaterThanOrEqual(layout.panel.x)
      expect(layout.cancel.x + layout.cancel.width, label).toBeLessThanOrEqual(layout.panel.x + layout.panel.width)
      expect(layout.confirm.height, label).toBe(BUTTON_HIT_HEIGHT)
    }
  })

  it('is centred on the drawn Maze, when its text leaves room', () => {
    const layout = hintDialogLayout({ titleHeight, bodyHeight: 190 }, onStage(maze.centre))
    const panelCentre = layout.panel.y + layout.panel.height / 2
    expect(panelCentre).toBeCloseTo(onStage(maze.centre).y, 0)
  })

  it('gives the body the panel\'s inner width to wrap in', () => {
    const layout = hintDialogLayout({ titleHeight, bodyHeight: 190 }, onStage(maze.centre))
    expect(layout.bodyWrapWidth).toBeLessThan(layout.panel.width)
  })
})

/**
 * The stylesheet decides how much of a phone the stage fills; the stage
 * then scales uniformly into that box. The paddings are read from the
 * real sheet, so raising them again fails here, where it would shrink
 * every target on the screen.
 */
describe('the HUD read-outs’ placement', () => {
  it('hangs the read-out lines off the Back row’s line at one pitch — the scene and the pixels e2e read the one export', () => {
    // Ticket #91's read-outs (ADR 0013's one-home rule): the scene
    // draws the lines from HUD_READOUTS and the pixels e2e derives its
    // strips and marks from it, so a drift here fails both at once.
    expect(HUD_READOUTS.rightEdge).toBe(STAGE_WIDTH - 24)
    expect(HUD_READOUTS.lineYs[0]).toBe(centreOf(frameOf(HUD.back)).y)
    expect(HUD_READOUTS.lineYs[1]).toBe(HUD_READOUTS.lineYs[0] + 40)
    expect(HUD_READOUTS.lineYs[2]).toBe(HUD_READOUTS.lineYs[1] + 40)
  })
})

describe('the Replay slot', () => {
  it('follows the open day: the middle slot for story and Custom, the mirrored rightmost slot for a day Maze', () => {
    // ADR 0025 amendment, ticket #92 — one home (replayRectFor) for the
    // rule the scene's hit test and its draw pass both read.
    expect(replayRectFor(null)).toBe(RESULTS.replay)
    expect(replayRectFor(167)).toBe(RESULTS.dayReplay)
  })
})

describe('on a phone, given the stylesheet', () => {
  /** A top-level selector's rule block, brace-counted, matched at the
   * start of a line so `body` is not found inside `html, body`. */
  const blockOf = (selector: string): string => {
    const needle = `\n${selector} {`
    // A selector list (`html,\nbody {`) does not count: its line before
    // ends with a comma.
    let start = css.indexOf(needle)
    while (start >= 0 && css.slice(0, start).trimEnd().endsWith(',')) {
      start = css.indexOf(needle, start + 1)
    }
    expect(start, selector).toBeGreaterThanOrEqual(0)
    start += 1
    let depth = 0
    for (let i = start; i < css.length; i++) {
      if (css[i] === '{') {
        depth++
      } else if (css[i] === '}') {
        depth--
        if (depth === 0) {
          return css.slice(start, i + 1)
        }
      }
    }
    return css.slice(start)
  }

  /** A block's padding as [top, right, bottom, left] in px: the fallback
   * of each safe-area inset stands in for the inset itself. */
  const paddingOf = (selector: string): [number, number, number, number] => {
    const declaration = /padding:\s*([^;]+);/.exec(blockOf(selector))?.[1]
    expect(declaration, `${selector} padding`).toBeDefined()
    const terms = declaration!
      .replace(/max\(\s*(\d+(?:\.\d+)?)px\s*,\s*env\([^)]*\)\)/g, '$1px')
      .trim()
      .split(/\s+/)
    const px = terms.map((term) => {
      const value = /^(\d+(?:\.\d+)?)px$/.exec(term)
      expect(value, `padding term "${term}"`).not.toBeNull()
      return Number(value![1])
    })
    const [top = 0, right = 0, bottom = right, left = right] = px
    return [top, right, bottom, left]
  }

  /** The scale of the stage (CSS px per stage unit) in a viewport. */
  const scaleIn = (width: number, height: number): number => {
    const body = paddingOf('body')
    const main = paddingOf('main')
    const boxWidth = width - body[3] - body[1] - main[3] - main[1]
    const boxHeight = height - body[0] - body[2] - main[0] - main[2]
    return Math.min(boxWidth / STAGE_WIDTH, boxHeight / STAGE_HEIGHT)
  }

  // The narrowest phone the game supports, the narrowest common one and
  // a tall one.
  const phones: [string, number, number][] = [
    ['320×568', 320, 568],
    ['360×640', 360, 640],
    ['390×844', 390, 844],
  ]

  it.each(phones)('fills the width of a %s phone with the stage', (_name, width, height) => {
    expect((STAGE_WIDTH * scaleIn(width, height)) / width).toBeGreaterThan(0.9)
  })

  it.each(phones)('makes every button at least 44 CSS px tall on a %s phone', (_name, width, height) => {
    const scale = scaleIn(width, height)
    for (const button of EVERY_BUTTON) {
      expect(button.height * scale, JSON.stringify(button)).toBeGreaterThanOrEqual(44)
    }
  })

  it.each(phones)('makes the Spout\'s tap target at least 48 CSS px across on a %s phone', (_name, width, height) => {
    expect(2 * SPOUT_HIT_RADIUS * scaleIn(width, height)).toBeGreaterThanOrEqual(48)
  })
})
