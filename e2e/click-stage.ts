import type { Page } from '@playwright/test'
import type { StagePoint } from '../src/presentation/layout'
import { STAGE_WIDTH } from '../src/session/stage'

/**
 * Click a stage point through the canvas's uniform scale (the layout's
 * stage is 9:16, drawn whole inside the canvas rect). Shared by the e2e
 * specs that press a stage-point control the layout names — the same
 * one helper, so the specs can never scale a click differently
 * (e2e/played-content.ts is the precedent for e2e-wide helpers).
 */
export const clickStage = async (page: Page, box: { x: number; y: number; width: number }, stage: StagePoint): Promise<void> => {
  const scale = box.width / STAGE_WIDTH
  await page.mouse.click(box.x + stage.x * scale, box.y + stage.y * scale)
}
