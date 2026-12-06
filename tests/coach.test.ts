import { describe, expect, it, vi } from 'vitest'
import { CoachController, type CoachStep } from '../src/session/coach'
import {
  classifyGesture,
  SPOUT_HIT_RADIUS,
  TAP_MAX_DISTANCE,
  TAP_MAX_DURATION_MS,
  type PointerSample,
} from '../src/session/game-session'
import { maze } from './helpers/drive'

/**
 * The first-run coach's classifier and state machine (ticket #15): the
 * drag prompt completes on a real drag, the tap prompt on a real tap in
 * the Spout's hit area — classified by the SAME rule the Session uses
 * for tap versus drag (spec: "a tap to be distinguished from a drag by
 * how far it moves and how long it lasts"), so the coach can never call
 * a gesture done that the game would not recognise.
 */
const spout = maze.spout

const sample = (x: number, y: number, timestampMs: number): PointerSample => ({ x, y, timestampMs })

/** A fresh coach on the first Maze, with its step changes recorded. */
const coach = (steps: CoachStep[] = []): CoachController =>
  new CoachController(spout, { onStepChange: (step) => steps.push(step) })

describe('the shared tap-versus-drag classifier', () => {
  it('keeps the Session\'s thresholds as the single source of the rule', () => {
    // Up exactly TAP_MAX_DISTANCE away, within the duration: a tap.
    const down = sample(spout.x, spout.y, 0)
    expect(classifyGesture(down, sample(spout.x + TAP_MAX_DISTANCE, spout.y, 80))).toBe('tap')
    // One unit further: a drag.
    expect(classifyGesture(down, sample(spout.x + TAP_MAX_DISTANCE + 1, spout.y, 80))).toBe('drag')
    // Held exactly TAP_MAX_DURATION_MS: a tap (press, not drag).
    expect(classifyGesture(down, sample(spout.x, spout.y, TAP_MAX_DURATION_MS))).toBe('tap')
    // Held one millisecond longer: a drag.
    expect(classifyGesture(down, sample(spout.x, spout.y, TAP_MAX_DURATION_MS + 1))).toBe('drag')
  })
})

describe('the coach state machine', () => {
  it('starts on the drag prompt', () => {
    expect(coach().step).toBe('drag')
  })

  it('completes the drag prompt when a drag happens', () => {
    const steps: CoachStep[] = []
    const c = coach(steps)
    // A real drag: the pointer sweeps far more than a tap's allowance.
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x + 200, spout.y, 120))
    expect(c.step).toBe('tap')
    expect(steps).toEqual(['tap'])
  })

  it('counts a long hold as the drag it is (the Session\'s rule)', () => {
    const c = coach()
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x, spout.y, TAP_MAX_DURATION_MS + 1))
    expect(c.step).toBe('tap')
  })

  it('stays on the drag prompt until an actual drag: a tap advances nothing', () => {
    const c = coach()
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x + 3, spout.y + 4, 90))
    expect(c.step).toBe('drag')
  })

  it('completes the tap prompt when a release tap lands in the Spout\'s hit area', () => {
    const steps: CoachStep[] = []
    const c = coach(steps)
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x + 200, spout.y, 120)) // drag to turn
    // The release gesture: a tap (short, still) inside the generous
    // Spout target — the same hit area the game releases from.
    c.pointerDown(sample(spout.x, spout.y, 200))
    c.pointerUp(sample(spout.x, spout.y, 280))
    expect(c.step).toBe('done')
    expect(steps).toEqual(['tap', 'done'])
  })

  it('accepts a slightly sloppy release tap, as the game does', () => {
    const c = coach()
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x + 200, spout.y, 120))
    // A finger that drifts but lands inside the generous target: the
    // tap's position is where it lifted, as the game's own tap rule
    // reads it — inside SPOUT_HIT_RADIUS, small move, short time.
    c.pointerDown(sample(spout.x + SPOUT_HIT_RADIUS + 2, spout.y, 200))
    c.pointerUp(sample(spout.x + SPOUT_HIT_RADIUS - 2, spout.y, 260))
    expect(c.step).toBe('done')
  })

  it('stays on the tap prompt until a tap ON the Spout: elsewhere does nothing', () => {
    const c = coach()
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x + 200, spout.y, 120))
    // A tap far from the Spout — a resting finger, per the spec — is
    // not the release gesture.
    c.pointerDown(sample(spout.x - 300, spout.y + 300, 200))
    c.pointerUp(sample(spout.x - 298, spout.y + 302, 260))
    expect(c.step).toBe('tap')
  })

  it('a further drag does not skip the tap prompt', () => {
    const c = coach()
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x + 200, spout.y, 120)) // step 1 done
    c.pointerDown(sample(spout.x, spout.y, 200))
    c.pointerUp(sample(spout.x + 300, spout.y, 320)) // another drag
    expect(c.step).toBe('tap')
  })

  it('is done after the release tap: never advances, reports once', () => {
    const onDone = vi.fn()
    const steps: CoachStep[] = []
    const c = new CoachController(spout, { onStepChange: (s) => {
      steps.push(s)
      if (s === 'done') {
        onDone()
      }
    } })
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x + 200, spout.y, 120))
    c.pointerDown(sample(spout.x, spout.y, 200))
    c.pointerUp(sample(spout.x, spout.y, 280)) // done
    // A further drag-tap after completion changes nothing.
    c.pointerDown(sample(spout.x, spout.y, 400))
    c.pointerUp(sample(spout.x + 250, spout.y, 520))
    expect(c.step).toBe('done')
    expect(steps).toEqual(['tap', 'done'])
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('ignores a pointer-up with no pointer-down (a gesture it never saw start)', () => {
    const c = coach()
    c.pointerUp(sample(spout.x + 200, spout.y, 120))
    expect(c.step).toBe('drag')
    // The coach still works afterwards.
    c.pointerDown(sample(spout.x, spout.y, 0))
    c.pointerUp(sample(spout.x + 200, spout.y, 120))
    expect(c.step).toBe('tap')
  })
})
