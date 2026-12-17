import { describe, expect, it } from 'vitest'
import {
  LEGACY_CACHE_PREFIX,
  selectLegacyCacheNames,
} from '../src/sw/legacy-cache-cleanup'

describe('legacy cache eviction', () => {
  it('owns the prefix the hand-written worker used', () => {
    expect(LEGACY_CACHE_PREFIX).toBe('ringmaze-')
  })

  it('selects the hand-written worker cache for eviction', () => {
    expect(selectLegacyCacheNames(['ringmaze-v1'])).toEqual(['ringmaze-v1'])
  })

  it('selects every legacy version, not just v1', () => {
    expect(selectLegacyCacheNames(['ringmaze-v1', 'ringmaze-v2'])).toEqual([
      'ringmaze-v1',
      'ringmaze-v2',
    ])
  })

  it('never touches the generated Workbox precache', () => {
    const names = [
      'workbox-precache-https://upyesp.github.io/ringmaze/',
      'ringmaze-v1',
    ]
    expect(selectLegacyCacheNames(names)).toEqual(['ringmaze-v1'])
  })

  it('never touches unrelated caches', () => {
    expect(selectLegacyCacheNames(['other-app-cache'])).toEqual([])
  })

  it('selects nothing when there is nothing to evict', () => {
    expect(selectLegacyCacheNames([])).toEqual([])
  })
})
