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
  /** The Ball is Lost (GLOSSARY: Lost): its centre passed the rim below
   * the Maze's centre, so it is out of the Maze for good and the Attempt
   * fails — like `trapEntered`, it names the cause right before
   * `attemptFailed` (ADR 0014). */
  | { readonly type: 'ballLost' }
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
  | { readonly type: 'unlocked' }
