# Sound is presentation-side: one drain of the event stream, synthesised cues

Ticket #14 (Sound) adds the game's effects without touching the Session.
Three decisions.

**The presentation is the event stream's first and only consumer.** The
scene drains `takeEvents()` once per frame and hands the drain to the
headless `SoundEngine`; the same frame's Ball snapshot drives the rolling
loop (on while the Ball's speed clears 40 stage units/s, off below 20 —
the hysteresis gap sits well above the measured rest jitter of under 5).
The Session's rules and its event payloads are unchanged; the mapping
from event to cue lives entirely in the presentation. Whoever needs the
stream next consumes it through the same per-frame drain point — a
second independent drain would race the first for the events.

**Every cue is synthesised at play time.** `browser-audio.ts` builds all
six sounds from oscillators and one generated half-second noise buffer:
no bundled audio files, no network fetches, so offline play has sound
and the precache grows by code only. The recipes are literals next to
each other in one file, tuned by ear: a release plop, a Gate blip, a
Trap thunk, a fail sting, a solve arpeggio, and rolling as looped noise
whose gain and cutoff track the Ball's speed.

**Reduced motion does not mute sound.** The spec's reduced-motion rule
suppresses non-essential *animation* (ADR 0011's list is all visual);
audio is essential feedback, and the sound toggle is the only mute. The
unlock is wired to the document's first `pointerdown` in the capture
phase, so the AudioContext is created synchronously inside a real user
gesture wherever the first interaction lands (a gallery card, a canvas
drag, the release tap whose own `released` event then plays) — the
strictest browser, Safari, accepts nothing looser, and no autoplay
warning ever reaches the console (the smoke check pins it).

## Considered Options

- Session-side audio hooks (events emitted with cue names): rejected.
  Audio is presentation by the spec's own layering ("no Phaser, no DOM"
  in the Session), and cue choice is a presentation decision the
  Session must never own.
- Bundled audio files: rejected — they would weigh the precache and
  risk offline gaps for zero fidelity gain at this game's scale.
- A shared event bus with multiple subscribers: rejected for now. One
  consumer, one drain; the abstraction is cheap to add when a second
  consumer actually exists.

## Consequences

- `src/presentation/sound-engine.ts` holds every decision (mapping,
  mute gate, unlock state machine, rolling rule) and is unit-tested
  against a recording backend stub without a real AudioContext.
- The settings sheet's sound row persists through
  `PreferencesStore.setSound` (the #13 seam) and mutes the engine live;
  off means nothing plays, and a mid-roll mute stops the loop at once.
- A future consumer of the event stream must take over, or join, the
  scene's per-frame `takeEvents()` drain.
