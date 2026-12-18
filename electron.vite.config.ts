import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      // index.js: the main window's full API; projector.js: the projector's reduced one (A-44).
      rollupOptions: { input: { index: resolve('src/preload/index.ts'), projector: resolve('src/preload/projector.ts') } }
    },
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [
      react(),
      {
        // A-16/F91: the strict CSP lives in index.html. The dev server's hot reload needs an inline
        // preamble, eval and its own websocket, so only `npm run dev` relaxes it -- never the build.
        name: 'ecm-csp-dev',
        apply: 'serve',
        transformIndexHtml: (html: string) =>
          html
            .replace("script-src 'self';", "script-src 'self' 'unsafe-inline' 'unsafe-eval';")
            .replace("connect-src 'self';", "connect-src 'self' ws://localhost:* http://localhost:*;")
      }
    ]
  }
})
