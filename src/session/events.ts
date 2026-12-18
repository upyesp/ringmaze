/**
 * The Session's ordered event stream (spec: "Architecture and seams").
 * Each rule fires its event as it happens; consumers drain the stream in
 * order. Payloads arrive with the tickets that make the rules live.
 */
export type SessionEvent =
  | { readonly type: 'released' }
  | { readonly type: 'wobbled' }
  | { readonly type: 'gatePassed' }
  | { readonly type: 'transferPassed' }
  | { readonly type: 'returnedToOuterRing' }
  | { readonly type: 'trapEntered' }
  /** The Ball is Lost (GLOSSARY: Lost): it has fallen out of the Maze —
   * its centre below the Maze's lowest part (or, in a Black Hole Maze,
   * past the rim plus a margin wherever it sits — ADR 0018). It is out
   * of the Maze for good and the Attempt fails — like `trapEntered`, it
   * names the cause right before `attemptFailed` (ADR 0021). */
  | { readonly type: 'ballLost' }
  /** The Ball popped (GLOSSARY: Popped; ADR 0024): squeezed between a
   * Paddle and a Blocker past the deliberate threshold, it burst where it
   * stood. Like `trapEntered` and `ballLost`, it names the cause right
   * before `attemptFailed` — the pop sound plays from it, and the burst
   * animation draws at the Ball's last position. */
  | { readonly type: 'ballPopped' }
  /** The Ball took a Ramp — it climbed the cliff and is airborne over a
   * Chasm (GLOSSARY: Jump; ADR 0017). Fires the Jump's sound cue; it
   * names no rule of its own. */
  | { readonly type: 'ballJumped' }
  | { readonly type: 'homeReached' }
  | { readonly type: 'timerExpired' }
  | { readonly type: 'hintShown' }
  | { readonly type: 'attemptFailed' }
  | { readonly type: 'attemptSolved' }
  /** The Attempt solved the played set's last Maze: the game is complete
   * (spec: "A completion celebration after the thirtieth Maze"). Fires
   * immediately after `attemptSolved`, once per such solve — every solve
   * of the completing Maze celebrates again. */
  | { readonly type: 'gameCompleted' }
  /**
   * The Attempt solved the tenth Maze of a Tier — the moment every Maze
   * of the Tier has a Star — clearing the next Tier (GLOSSARY: Tier
   * Unlock; ADR 0017). Fires immediately after `attemptSolved`, on a
   * boundary whose celebration the device has not seen yet (tracked with
   * the Bests, so a progress reset replays it); the solved Attempt's
   * snapshot carries the same names while its results show.
   */
  | { readonly type: 'tierUnlocked'; readonly cleared: string; readonly next: string }
