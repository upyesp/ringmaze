import { describe, expect, it } from 'vitest'
import { STAGE_HEIGHT, STAGE_WIDTH } from '../src/session/stage'

describe('the logical stage', () => {
  it('is 1000 units tall, as the spec fixes', () => {
    expect(STAGE_HEIGHT).toBe(1000)
  })

  it('is a 9:16 portrait stage', () => {
    expect(STAGE_WIDTH / STAGE_HEIGHT).toBe(9 / 16)
  })
})
