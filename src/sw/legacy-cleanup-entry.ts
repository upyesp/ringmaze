/**
 * Service-worker side of the legacy cache eviction. Built as a separate
 * entry to `dist/sw-legacy-cleanup.js` (stable name) and pulled into the
 * generated Workbox worker via `importScripts`, so its activate listener
 * runs alongside Workbox's own cache cleanup.
 */
import { selectLegacyCacheNames } from './legacy-cache-cleanup'

/** The slice of the ServiceWorkerGlobalScope API this script touches. */
interface ActivateEvent {
  waitUntil(promise: Promise<void>): void
}
interface CacheStorageLike {
  keys(): Promise<string[]>
  delete(name: string): Promise<boolean>
}
interface ServiceWorkerLike {
  addEventListener(type: 'activate', listener: (event: ActivateEvent) => void): void
  caches: CacheStorageLike
}

declare const self: ServiceWorkerLike

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await self.caches.keys()
      await Promise.all(
        selectLegacyCacheNames(names).map((name) => self.caches.delete(name)),
      )
    })(),
  )
})
