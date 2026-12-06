import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

const r = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url))

export default defineConfig({
  // Relative base: the build must work from the GitHub Pages sub-path
  // (https://upyesp.github.io/ringmaze/), never from a root-assuming path.
  base: './',
  plugins: [
    VitePWA({
      // New service workers activate as soon as they are ready; no prompt.
      registerType: 'autoUpdate',
      workbox: {
        // Precache the full build: code, styles, favicon, icons. The plugin
        // adds the webmanifest itself; listing it here too would duplicate
        // the entry and make the worker fail to install.
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        // Serve precached index.html for offline navigations.
        navigateFallback: 'index.html',
        // Drop Workbox caches from previous builds on activation.
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        // Evict the pre-pipeline hand-written worker's caches on activation.
        importScripts: ['./sw-legacy-cleanup.js'],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      input: {
        index: r('./index.html'),
        'sw-legacy-cleanup': r('./src/sw/legacy-cleanup-entry.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'sw-legacy-cleanup'
            ? 'sw-legacy-cleanup.js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  test: {
    environment: 'node',
    // The Playwright smoke check lives in e2e/ and runs via `pnpm smoke`.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
