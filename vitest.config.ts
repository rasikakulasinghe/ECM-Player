import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Unit tests for pure logic only (no Electron, no DOM rendering).
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer/src')
    }
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node'
  }
})
