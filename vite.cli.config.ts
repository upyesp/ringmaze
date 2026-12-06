import { defineConfig } from 'vite'

// Build config for the curation CLI (spec: "a curation command"): bundles the
// pipeline — which pulls the headless Session and Matter.js — into one plain
// node-runnable file, without the PWA plugin or browser machinery. matter-js
// is bundled (noExternal) so node needs no CJS-namespace interop.
export default defineConfig({
  plugins: [],
  // The PWA's icons and manifest are not the CLI's.
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: 'scripts/curation.ts',
    outDir: 'dist-cli',
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'curation.js', assetFileNames: '[name][ext]' } },
  },
})
