import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative base: the build must work from the GitHub Pages sub-path
  // (https://upyesp.github.io/ringmaze/), never from a root-assuming path.
  base: './',
  test: {
    environment: 'node',
  },
})
