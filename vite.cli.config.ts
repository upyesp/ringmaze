import { defineConfig } from 'vite'

// Build config for the content CLI commands (the curation pipeline and
// the demo-reel recorder): bundles them — they pull the headless Session
// and Matter.js — into one plain node-runnable file, without the PWA
// plugin or browser machinery. matter-js is bundled (noExternal) so node
// needs no CJS-namespace interop. The entry comes from the command line
// (`vite build -c vite.cli.config.ts --ssr scripts/<command>.ts`), and
// the output keeps the script's own name.
export default defineConfig({
  plugins: [],
  // The PWA's icons and manifest are not the CLI's.
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    outDir: 'dist-cli',
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: '[name].js', assetFileNames: '[name][ext]' } },
  },
})
