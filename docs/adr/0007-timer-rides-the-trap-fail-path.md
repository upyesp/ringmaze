# The Timer rides the Trap's fail path, and the Ball's substep wins a tie

An Against the Clock Maze's Timer is a countdown that starts at release and fails the Attempt when it runs out (GLOSSARY: Timer). Three decisions here are worth a record: where the duration comes from, which clock it runs on, and what happens on the boundary.

## Decisions

- **The duration is content data, injected once.** The pipeline derives it with `timerFor` (TIMER_PAR_MULTIPLE × the margined Solve Time par — spec: "Timer: three times the Solve Time par of the Maze") and carries it on the curated entry as `timerMs`; the Session takes it as a `GameSessionOptions.timerMs` value and never recomputes it. The Session counts down whatever duration content gave it, so the live countdown, the results screen and the curation band all read the same pars.
- **The countdown runs on the fixed simulation ticks, shared with Solve Time.** It decrements per substep only while the Attempt is live, so time before release is uncounted (the snapshot carries the full duration until release), it freezes the moment the Attempt ends, and it resets to full on every restart. No wall-clock time anywhere — the same inputs expire at the same substep every run, which is what makes the boundary tests exact (spec: Testing Decisions).
- **Expiry reuses the Trap's fail path.** One `#failAttempt` ends the Attempt (phase Results, result failed, `attemptFailed` after the hazard's own event — `timerExpired` for the clock), and the existing fail window restarts the Maze after about a second with everything reset, Timer included (spec: "A Trap or an expired Timer fails the Attempt"). The delay constant is `FAIL_RESTART_DELAY_MS`, no longer the Trap's.
- **On the boundary, the Ball's own substep wins.** Within one substep the clocks tick first, then the physics steps, then the Ball's outcome is observed (Home or Trap), and only if the Attempt is still live does expiry fire. So a Ball that reaches Home in the same substep the clock runs out has solved — the generous reading of "solving before expiry wins" — and a Trap that catches the Ball in that substep fails the Attempt without a spurious `TimerExpired`. The pinned boundary pair: a Timer of exactly the solve path's duration still solves; one tick less expires first. Ball observation is gated on the live Attempt so the fail window can neither solve nor re-fail.

## Considered Options

- The Session deriving the duration from the injected pars (`hasTimer && pars → par × 3`): it would restate `timerFor` and open a second source of truth for the multiple. Rejected.
- A wall-clock countdown on the presentation side: the HUD could not be tested headlessly, expiry would not be deterministic, and Solve Time — which the Timer multiples — already runs on simulated ticks. Rejected.
- Expiry winning a same-substep tie: it fails a Ball that is already Home, against the story's spirit ("a generous Timer... only fails me when I am truly stuck"). Rejected.
- A dedicated Ball state ("expired") to stop the fail window's simulation: the existing gate on the live Attempt already stops observation, and the physics world is rebuilt at the restart. Rejected as redundant state.

## Consequences

- The snapshot's `timerRemainingMs` is null for Mazes whose data has `hasTimer: false`, and the HUD hides the countdown on exactly that — Warm-Up and Traps show nothing (pinned end to end by the smoke check on the played Warm-Up Maze).
- A change to `TIMER_PAR_MULTIPLE`, the par margins or the generator's Tier timer flag flows through `timerFor` into the curated `timerMs` without touching the Session; the content tests pin each played entry's `timerMs` to `timerFor(tier, pars)`.
- A Timer Maze that fails always restarts: unlimited retries include the clock's own failures, and every retry starts with the full duration.
