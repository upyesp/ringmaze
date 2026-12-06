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

/** A fresh engine, unlocked and on, ready to play. The setup's own
 * unlock call is baselined out of the recording. */
function liveEngine(options: { enabled?: boolean } = {}): { engine: SoundEngine; recording: ReturnType<typeof recordingBackend> } {
  const recording = recordingBackend()
  const engine = new SoundEngine(recording.backend, options)
  engine.unlock()
  recording.calls.length = 0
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

describe('the first gesture unlocks audio', () => {
  it('drops cues until the first gesture unlocks', () => {
    const recording = recordingBackend()
    const engine = new SoundEngine(recording.backend)
    engine.handleEvents([{ type: 'released' }])
    expect(recording.calls).toEqual([])
    engine.unlock()
    engine.handleEvents([{ type: 'released' }])
    expect(recording.calls).toEqual(['unlock', 'play:release'])
  })

  it('reaches the backend exactly once, however many gestures arrive', () => {
    const recording = recordingBackend()
    const engine = new SoundEngine(recording.backend)
    engine.unlock()
    engine.unlock()
    expect(recording.calls.filter((call) => call === 'unlock')).toHaveLength(1)
  })

  it('never creates the context while sound is off', () => {
    const recording = recordingBackend()
    const engine = new SoundEngine(recording.backend, { enabled: false })
    engine.unlock()
    expect(recording.calls).toEqual([])
    expect(engine.unlocked).toBe(false)
    // Enabling from the toggle's click is itself a gesture: the unlock
    // after it reaches the backend.
    engine.setEnabled(true)
    engine.unlock()
    expect(recording.calls).toEqual(['unlock'])
    expect(engine.unlocked).toBe(true)
  })

  it('reports the context state through for the debug hook', () => {
    const recording = recordingBackend()
    const engine = new SoundEngine(recording.backend)
    expect(engine.contextState()).toBe('unavailable')
    engine.unlock()
    expect(engine.contextState()).toBe('running')
  })
})

describe('the rolling loop follows the Ball', () => {
  it('starts when a free Ball moves quickly, once', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 100 }))
    engine.updateBall(ball({ vx: 100 }))
    expect(recording.calls.filter((call) => call === 'startRolling')).toHaveLength(1)
  })

  it('holds between the start and stop speeds', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 100 }))
    engine.updateBall(ball({ vx: 30 }))
    expect(engine.rolling).toBe(true)
    expect(recording.calls).toEqual(['startRolling'])
  })

  it('stops when the Ball rests', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 100 }))
    engine.updateBall(ball({ vx: 10 }))
    expect(engine.rolling).toBe(false)
    expect(recording.calls).toEqual(['startRolling', 'stopRolling'])
  })

  it('starts again when the Ball moves quickly after resting', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 100 }))
    engine.updateBall(ball({ vx: 10 }))
    engine.updateBall(ball({ vx: 60 }))
    expect(recording.calls).toEqual(['startRolling', 'stopRolling', 'startRolling'])
  })

  it('stops when the Ball is no longer free', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 100 }))
    for (const state of ['held', 'home', 'trapped'] as const) {
      engine.updateBall(ball({ vx: 100, state }))
      expect(engine.rolling).toBe(false)
    }
    expect(recording.calls).toEqual(['startRolling', 'stopRolling'])
  })

  it('stops when there is no Ball (the Gallery)', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 100 }))
    engine.updateBall(null)
    expect(recording.calls).toEqual(['startRolling', 'stopRolling'])
  })

  it('stops at once when sound is muted mid-roll', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 100 }))
    engine.setEnabled(false)
    expect(recording.calls).toEqual(['startRolling', 'stopRolling'])
  })

  it('never starts while sound is muted', () => {
    const { engine, recording } = liveEngine({ enabled: false })
    engine.updateBall(ball({ vx: 100 }))
    expect(recording.calls).toEqual([])
    expect(engine.rolling).toBe(false)
  })

  it('never starts before the first gesture', () => {
    const recording = recordingBackend()
    const engine = new SoundEngine(recording.backend)
    engine.updateBall(ball({ vx: 100 }))
    expect(recording.calls).toEqual([])
    expect(engine.rolling).toBe(false)
  })

  it('rides the Ball speed as its intensity, clamped at full', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 100 }))
    engine.updateBall(ball({ vx: 120 }))
    engine.updateBall(ball({ vx: 800 }))
    expect(recording.intensities).toHaveLength(2)
    expect(recording.intensities[0]).toBeCloseTo((120 - 20) / (400 - 20), 5)
    expect(recording.intensities[1]).toBe(1)
  })

  it('sends no intensity while the loop is stopped', () => {
    const { engine, recording } = liveEngine()
    engine.updateBall(ball({ vx: 10 }))
    expect(recording.intensities).toEqual([])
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
