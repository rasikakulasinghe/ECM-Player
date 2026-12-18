import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// D3/F91: the renderer's Content-Security-Policy allows no remote origin, so nothing it loads or sends
// can leave the computer. (The dev server relaxes it for hot reload only: electron.vite.config.ts.)
const html = readFileSync(join(__dirname, '..', 'renderer', 'index.html'), 'utf8')
const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? ''

describe('renderer CSP (D3)', () => {
  it('is set, and every source is local', () => {
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("script-src 'self';")
    expect(csp).toContain("connect-src 'self';")
    expect(csp).toContain("object-src 'none'")
    expect(csp).not.toMatch(/https?:|wss?:|\*/)
  })
})
