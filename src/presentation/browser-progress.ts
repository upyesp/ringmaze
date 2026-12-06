import type { ProgressAdapter } from '../session/progress'

/**
 * The browser's progress adapter: the versioned progress payload lives in
 * localStorage (spec: "Stored on the device"). All rules — the version,
 * the shape, the merge — sit in the Session layer's ProgressStore; this
 * wrapper is the thinnest possible seam and never throws: storage
 * failures (quota, private mode) read as "nothing stored" and "not
 * persisted" rather than crashing the game.
 */
export function createBrowserProgressAdapter(): ProgressAdapter {
  return {
    read(key: string): string | null {
      try {
        return window.localStorage.getItem(key)
      } catch {
        return null
      }
    },
    write(key: string, value: string): void {
      try {
        window.localStorage.setItem(key, value)
      } catch {
        // Not persisted; the running session keeps its bests in memory.
      }
    },
  }
}
