import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// `npm run check:ffmpeg`: runs the bundled ffmpeg on known pixels. Slower than the unit tests and
// needs the binary, so it is kept out of `npm test`.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared')
    }
  },
  test: {
    include: ['src/**/*.ffmpegcheck.ts'],
    environment: 'node',
    testTimeout: 60_000
  }
})
