import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '../src/session/events'
import type { BallSnapshot } from '../src/session/snapshot'
import { SoundEngine, type AudioBackend, type AudioContextState, type SoundCue } from '../src/presentation/sound-engine'

/**
 * A recording backend stub: the headless engine's seam. Each interaction
 * lands in `calls` as a token, so tests assert what the engine asked the
 * device to do, never how the device does it.
 */
function recordingBackend() {
  const calls: string[] = []
  const intensities: number[] = []
  let state: AudioContextState = 'unavailable'
  const backend: AudioBackend = {
    unlock(): void {
      calls.push('unlock')
      state = 'running'
    },
    contextState: (): AudioContextState => state,
    play(cue: SoundCue): void {
      calls.push(`play:${cue}`)
    },
    startRolling(): void {
      calls.push('startRolling')
    },
    setRollingIntensity(intensity: number): void {
      intensities.push(intensity)
    },
    stopRolling(): void {
      calls.push('stopRolling')
    },
  }
  return { calls, intensities, backend }
}

const ball = (over: Partial<BallSnapshot> = {}): BallSnapshot => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  radius: 7,
  state: 'free',
  region: 'outer',
  ...over,
})

/** A fresh engine, unlocked and on, ready to play. */
function liveEngine(options: { enabled?: boolean } = {}): { engine: SoundEngine; recording: ReturnType<typeof recordingBackend> } {
  const recording = recordingBackend()
  const engine = new SoundEngine(recording.backend, options)
  engine.unlock()
  return { engine, recording }
}

describe('the sound engine maps Session events to cues', () => {
  it('plays the release cue when the Ball is released', () => {
    const { engine, recording } = liveEngine()
    engine.handleEvents([{ type: 'released' }])
    expect(recording.calls).toEqual(['play:release'])
  })

  it('plays one gate cue for a drain that crosses several aligned Gates', () => {
    // A Transfer passes a Gate in each Ring inside one 60 Hz tick: one
    // perceivable moment, one cue.
    const { engine, recording } = liveEngine()
    engine.handleEvents([{ type: 'gatePassed' }, { type: 'gatePassed' }, { type: 'transferPassed' }])
    expect(recording.calls).toEqual(['play:gate'])
  })

  it('plays a gate cue again when the next drain crosses a Gate', () => {
    const { engine, recording } = liveEngine()
    engine.handleEvents([{ type: 'gatePassed' }])
    engine.handleEvents([{ type: 'gatePassed' }])
    expect(recording.calls).toEqual(['play:gate', 'play:gate'])
  })

  it('plays the trap cue then the fail cue for a Trap failure, in order', () => {
    const { engine, recording } = liveEngine()
    engine.handleEvents([{ type: 'trapEntered' }, { type: 'attemptFailed' }])
    expect(recording.calls).toEqual(['play:trap', 'play:fail'])
  })

  it('plays only the fail cue for a Timer failure', () => {
    const { engine, recording } = liveEngine()
    engine.handleEvents([{ type: 'timerExpired' }, { type: 'attemptFailed' }])
    expect(recording.calls).toEqual(['play:fail'])
  })

  it('plays one solve cue for a solve, with no extra fanfare for gameCompleted', () => {
    const { engine, recording } = liveEngine()
    engine.handleEvents([{ type: 'homeReached' }, { type: 'attemptSolved' }, { type: 'gameCompleted' }])
    expect(recording.calls).toEqual(['play:solve'])
  })

  it('keeps every other stream moment silent', () => {
    const { engine, recording } = liveEngine()
    const events: SessionEvent[] = [
      { type: 'wobbled' },
      { type: 'returnedToOuterRing' },
      { type: 'hintShown' },
      { type: 'homeReached' },
      { type: 'unlocked' },
    ]
    engine.handleEvents(events)
    expect(recording.calls).toEqual([])
  })
})

describe('the mute gate', () => {
  it('plays nothing while sound is off', () => {
    const { engine, recording } = liveEngine({ enabled: false })
    engine.handleEvents([
      { type: 'released' },
      { type: 'trapEntered' },
      { type: 'attemptFailed' },
      { type: 'attemptSolved' },
      { type: 'gatePassed' },
    ])
    expect(recording.calls).toEqual([])
  })

  it('stops cueing as soon as sound is turned off mid-Attempt', () => {
    const { engine, recording } = liveEngine()
    engine.handleEvents([{ type: 'released' }])
    engine.setEnabled(false)
    engine.handleEvents([{ type: 'gatePassed' }])
    expect(recording.calls).toEqual(['play:release'])
  })

  it('cues again once sound is turned back on', () => {
    const { engine, recording } = liveEngine()
    engine.setEnabled(false)
    engine.setEnabled(true)
    engine.handleEvents([{ type: 'gatePassed' }])
    expect(recording.calls).toEqual(['play:gate'])
  })

  it('reports the live enabled state for the settings sheet', () => {
    const { engine } = liveEngine()
    expect(engine.enabled).toBe(true)
    engine.setEnabled(false)
    expect(engine.enabled).toBe(false)
  })
})
