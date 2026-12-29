import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Only src/core is tested: it is deliberately free of Electron
    // imports, so it runs under plain Node with no harness.
    include: ['src/core/**/*.test.ts', 'test-corpus/*.test.ts'],
    environment: 'node'
  }
})
