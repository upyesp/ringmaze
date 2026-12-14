# A squeezed Ball pops

The longer **Paddle** faces (ADR 0023) meet **Cove** lips, and a face meeting a lip with the **Ball** between them used to be undefined behaviour. Matter's contact solver owned the moment: the **Ball** jittered, tunnelling decided by integration order whether it squirted into the **Cove** — or through the lip — and a **Ball** could *enter* a **Cove** it was never dropped into. That contradicts the **Cove**'s own rule: the **Entry Gate** admits the **Ball**; nothing else carries it in. The old implementation tried to watch this through collision events (`collisionStart`/`collisionActive`) and a speed gate on the incoming **Paddle**; the speed gate blocked real pinches (a face arriving *fast* is exactly the pinch that matters) and the events fired after the solver had already moved the **Ball**. Settled 2026-12-14 from player feedback, together with the paddle reach; the fail path it feeds is the one ADR 0021 already runs.

## The rule

**When a Paddle's face pins the Ball against a Cove's lip, the Ball is held at the lip while the grind accumulates; about 0.3 radians of deliberate grinding past the pin pops it.** Geometry decides, not events:

- **Engagement** (checked every substep, pure geometry): the **Ball**'s centre sits just beyond a **Cove**'s lip angle (within the lip's half-thickness plus the **Ball** radius plus a three-unit hug slack), at the lip's own radius band (a **Ball** in the Inner **Channel** shares angles with the lips but never touches them); a **Paddle**'s face — spanning the **Ball**'s radius — has ridden OVER the **Ball**'s centre (its centre-line past the centre: the body covering it, never merely approaching — a **Ball** the face merely sweeps past slides inward along the lip's face and escapes before the centre-line reaches it); and the lip lies AHEAD along the face's push (the face and the lip's face close on the **Ball** — a face sweeping past the other way, as every **Maze**'s entry rest is swept, pushes the **Ball** along the lip and pins nothing). No velocity gate: a pinch engages at any speed.
- **The hold is kinematic.** While engaged — and while the same face keeps grinding at the same lip, within a 0.35 rad window — the **Ball** is pinned at the lip position regardless of what the solver wants, and the Cove's rim **Gate** mouth is sealed by a temporary body: the mouth the file leaves open exists for the **Entry Gate**'s drop, not for a squeeze to push through. A short grace (40 substeps) rides out solver kicks and lip rattles without dropping the hold.
- **Back-off releases at once.** The first **Ring** turn against the grind releases the hold and drops the seal. A released squeeze heals — the accumulated depth decays a little each substep — so touch-and-go grinding leaves nothing behind; only a sustained push reaches the pop.
- **The pop band is ~0.3 rad.** At the **Ring**'s chase cap that is a second and a half of unmistakable pushing — deliberate, not incidental (the product decision behind `pop-threshold: deliberate`). At 0.3 rad the **Ball** vanishes in a burst (450 ms, 26-unit reach), the pop cue sounds (a falling 660→90 Hz sine with a noise burst), the banner reads "Popped!", and the **Attempt** fails through the ordinary fail path: `ballPopped` then `attemptFailed`, the fail window, automatic **Restart**.
- **Rim Coves only.** The hub **Pocket** is not a **Cove** (its span stops at radius 88): a **Ball** pinned against the **Chute**'s lip releases rather than pops, because **Home** must stay reachable — the squeeze rule may never wall off the one state every **Maze** ends in. In practice the **Outer Paddle** — whose body spans the **Cove** band — is the face that pins; the Inner Paddle's sweeping segment (ADR 0023) reaches only the **Moat**, where a beached **Ball** is swept, not squeezed.

## The deliberate-overrides rule

A **Paddle** overriding a **Ball** is not new physics — the carry already is a face overriding a **Ball** against a **Channel** floor. The squeeze is the same fact at a lip: the face is stronger than gravity, and the rule says what that strength is *for*. Grinding past the pin costs the **Attempt**; backing off costs nothing. The player always owns the choice, and the choice is legible: the **Ball** visibly rides up the lip while the hold lasts.

## Considered Options

- **Let the solver decide (status quo).** A coin flip per engine step — sometimes a squeeze-entry into a **Cove** the **Route** never uses, sometimes a tunnelling escape through a lip. Rejected: an unmodelled entry path breaks "the **Entry Gate** admits the **Ball**" and makes a **Cove**'s contents unpredictable.
- **Pop on contact, no band.** Immediate failure teaches nothing and punishes brushing a lip during a legal carry. The band is what makes the mechanic a decision. Rejected.
- **Velocity-gated engagement** (the first attempt). A face arriving slower than the gate never engaged, so gentle real pinches jittered exactly as before; a face arriving fast engaged *late* — after the solver had already shoved the **Ball** through the mouth. Rejected: engagement is a fact of position, not speed.
- **Pop only when the Ball is fully immobile.** A pinned **Ball** is never fully still (solver noise, the climb along the lip face); a rest test would never fire or would fire on a legal carry. Rejected — the same lesson ADR 0021 recorded about rest heuristics.
- **Seal every Cove mouth permanently.** A closed mouth has no **Entry Gate**: the drop entry — the **Cove**'s whole purpose — breaks. The seal joins the world only while a squeeze holds.

## Consequences

- New failure kind: `ballPopped` rides the existing `attemptFailed` path (banner, sound, clocks, **Restart**) — the Session's fail flow gained one banner string, nothing else.
- The **Solver** fast-fails a simulation whose **Ball** pops (a **Route** through a squeeze is not a **Route**), so transcription and verification can never pin a squeeze-dependent solution.
- The snapshot carries `'popped'` as a **Ball** state, the burst is drawn by the scene, and the pop cue joins the sound engine's set.
- The hold and its seal live entirely inside the physics world: no session-layer bookkeeping, no timers — the depth counter is the only state, and it heals itself when released.
- Tests: `tests/squeeze-pop.test.ts` pins the engagement band, the pop at ~0.3 rad of grind with **Restart** after the fail window, the back-off release with a fresh grind still popping, the lip rest untouched by a **Paddle** sweep, and the moat sweep (ADR 0023's half).
- GLOSSARY: **Squeeze**, **Popped**, **Cove**.
