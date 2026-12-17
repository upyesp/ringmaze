/**
 * The fixed logical portrait stage. Every coordinate and threshold in the
 * Game Session is expressed in these stage units, so rules behave identically
 * on every screen; the presentation scales the stage uniformly and letterboxes
 * it (spec: "Architecture and seams").
 */
export const STAGE_HEIGHT = 1000

/** 9:16 portrait, as the spec fixes. */
export const STAGE_WIDTH = (STAGE_HEIGHT * 9) / 16
