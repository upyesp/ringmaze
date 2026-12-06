import type { AudioBackend, AudioContextState, SoundCue } from './sound-engine'

/**
 * The browser's Web Audio backend for {@link AudioBackend}: every cue is
 * synthesised at play time from oscillators and one generated noise
 * buffer — no bundled audio files, no network requests, so offline play
 * has sound (spec: "synthesised or bundled: no network requests at
 * runtime") and the build gains nothing but code.
 *
 * The AudioContext is created inside {@link AudioBackend.unlock}, which
 * the composition root calls from a real user gesture: a context made
 * before any gesture starts suspended and Chromium logs an autoplay
 * warning, so the engine never constructs one earlier (the smoke check
 * pins a clean console). One master gain carries everything; each cue
 * builds a short node chain, starts it, and lets it drop once done.
 *
 * The recipes (all short, friendly, "a bright, physical toy"):
 * - release — a soft descending plop (sine 520→190 Hz, 0.12 s)
 * - gate — a bright two-partial blip (triangle 880 Hz + sine 1760 Hz, 0.09 s)
 * - trap — a dark thunk (sine 180→55 Hz, 0.28 s, over a lowpassed noise burst)
 * - fail — a descending two-note sting (E4 then B3 triangles, 0.32 s)
 * - solve — a rising major arpeggio (C5-E5-G5 triangles, 0.6 s)
 * - rolling — looped white noise through a lowpass whose frequency and
 *   gain track the Ball's speed (intensity 0..1)
 */

/** One scheduled oscillator note with a tiny attack and an exponential decay. */
function note(
  ctx: AudioContext,
  destination: AudioNode,
  options: {
    readonly type: OscillatorType
    readonly from: number
    readonly to?: number
    readonly duration: number
    readonly gain: number
    readonly at?: number
  },
): void {
  const at = options.at ?? 0
  const t0 = ctx.currentTime + at
  const end = t0 + options.duration
  const oscillator = ctx.createOscillator()
  oscillator.type = options.type
  oscillator.frequency.setValueAtTime(options.from, t0)
  if (options.to !== undefined) {
    oscillator.frequency.exponentialRampToValueAtTime(options.to, end)
  }
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.linearRampToValueAtTime(options.gain, t0 + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, end)
  oscillator.connect(gain)
  gain.connect(destination)
  oscillator.start(t0)
  oscillator.stop(end + 0.03)
  oscillator.onended = () => {
    gain.disconnect()
  }
}

/** One burst of filtered noise with the same envelope shape. */
function noiseBurst(
  ctx: AudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  options: {
    readonly duration: number
    readonly gain: number
    readonly filterHz: number
    readonly at?: number
  },
): void {
  const at = options.at ?? 0
  const t0 = ctx.currentTime + at
  const end = t0 + options.duration
  const source = ctx.createBufferSource()
  source.buffer = buffer
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = options.filterHz
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.linearRampToValueAtTime(options.gain, t0 + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, end)
  source.connect(filter)
  filter.connect(gain)
  gain.connect(destination)
  source.start(t0)
  source.stop(end + 0.03)
  source.onended = () => {
    filter.disconnect()
    gain.disconnect()
  }
}

/** The cue recipes: `(context, destination, noise)` → schedule the sound now. */
const RECIPES: Record<SoundCue, (ctx: AudioContext, destination: AudioNode, noise: AudioBuffer) => void> = {
  release: (ctx, out) => {
    note(ctx, out, { type: 'sine', from: 520, to: 190, duration: 0.12, gain: 0.22 })
  },
  gate: (ctx, out) => {
    note(ctx, out, { type: 'triangle', from: 880, duration: 0.09, gain: 0.16 })
    note(ctx, out, { type: 'sine', from: 1760, duration: 0.07, gain: 0.06 })
  },
  trap: (ctx, out, noise) => {
    note(ctx, out, { type: 'sine', from: 180, to: 55, duration: 0.28, gain: 0.3 })
    noiseBurst(ctx, out, noise, { duration: 0.09, gain: 0.18, filterHz: 300 })
  },
  fail: (ctx, out) => {
    note(ctx, out, { type: 'triangle', from: 330, duration: 0.14, gain: 0.18 })
    note(ctx, out, { type: 'triangle', from: 233, duration: 0.2, gain: 0.18, at: 0.15 })
  },
  solve: (ctx, out) => {
    note(ctx, out, { type: 'triangle', from: 523, duration: 0.28, gain: 0.16 })
    note(ctx, out, { type: 'triangle', from: 659, duration: 0.28, gain: 0.16, at: 0.1 })
    note(ctx, out, { type: 'triangle', from: 784, duration: 0.4, gain: 0.18, at: 0.2 })
  },
}

/** Half a second of white noise, generated once per context: the rolling loop's raw material and the Trap's burst. */
function whiteNoise(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.random() * 2 - 1
  }
  return buffer
}

/** The browser implementation of the audio engine's device seam. */
export function createWebAudioBackend(): AudioBackend {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let noise: AudioBuffer | null = null
  let rolling: {
    readonly source: AudioBufferSourceNode
    readonly filter: BiquadFilterNode
    readonly gain: GainNode
  } | null = null

  const ensureContext = (): AudioContext => {
    if (ctx === null || master === null || noise === null) {
      ctx = new AudioContext()
      master = ctx.createGain()
      master.gain.value = 1
      master.connect(ctx.destination)
      noise = whiteNoise(ctx)
    }
    return ctx
  }

  return {
    unlock(): void {
      const context = ensureContext()
      if (context.state === 'suspended') {
        void context.resume()
      }
    },

    contextState(): AudioContextState {
      return ctx?.state ?? 'unavailable'
    },

    play(cue: SoundCue): void {
      // Before the unlock (or a context the browser suspended again):
      // stay silent rather than warn — the engine gates this too.
      if (ctx === null || master === null || noise === null || ctx.state !== 'running') {
        return
      }
      RECIPES[cue](ctx, master, noise)
    },

    startRolling(): void {
      if (ctx === null || master === null || noise === null || rolling !== null) {
        return
      }
      const source = ctx.createBufferSource()
      source.buffer = noise
      source.loop = true
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 250
      const gain = ctx.createGain()
      gain.gain.value = 0.04
      source.connect(filter)
      filter.connect(gain)
      gain.connect(master)
      source.start()
      rolling = { source, filter, gain }
    },

    setRollingIntensity(intensity: number): void {
      if (ctx === null || rolling === null) {
        return
      }
      const t = ctx.currentTime
      // Smooth over ~60 ms: per-frame updates follow the Ball without steps.
      rolling.gain.gain.setTargetAtTime(0.04 + 0.14 * intensity, t, 0.06)
      rolling.filter.frequency.setTargetAtTime(250 + 900 * intensity, t, 0.06)
    },

    stopRolling(): void {
      if (ctx === null || rolling === null) {
        return
      }
      const { source, filter, gain } = rolling
      rolling = null
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03)
      source.stop(ctx.currentTime + 0.15)
      source.onended = () => {
        filter.disconnect()
        gain.disconnect()
      }
    },
  }
}
