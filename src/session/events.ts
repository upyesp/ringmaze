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
  | { readonly type: 'homeReached' }
  | { readonly type: 'timerExpired' }
  | { readonly type: 'hintShown' }
  | { readonly type: 'attemptFailed' }
  | { readonly type: 'attemptSolved' }
  | { readonly type: 'unlocked' }
