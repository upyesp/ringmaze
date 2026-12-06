/**
 * Cache namespace owned by the pre-pipeline hand-written service worker
 * (`ringmaze-v1`). The generated Workbox worker uses `workbox-precache-*`
 * names, so anything under this prefix is a legacy cache to evict on
 * activation. Once no legacy release survives in the wild, this can go.
 */
export const LEGACY_CACHE_PREFIX = 'ringmaze-'

/** The subset of cache names that must be evicted on activation. */
export function selectLegacyCacheNames(cacheNames: readonly string[]): string[] {
  return cacheNames.filter((name) => name.startsWith(LEGACY_CACHE_PREFIX))
}
