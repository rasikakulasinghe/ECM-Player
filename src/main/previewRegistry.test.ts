import { describe, expect, it } from 'vitest'
import { createPreviewRegistry } from './previewRegistry'

describe('createPreviewRegistry', () => {
  it('cancel aborts the registered controller', () => {
    const r = createPreviewRegistry()
    const c = r.start('t')
    r.cancel('t')
    expect(c.signal.aborted).toBe(true)
  })
  it('a finished token can no longer be cancelled', () => {
    const r = createPreviewRegistry()
    const c = r.start('t')
    r.finish('t', c)
    r.cancel('t')
    expect(c.signal.aborted).toBe(false)
  })
  it('a stale finish does not drop a newer call that reused the token', () => {
    const r = createPreviewRegistry()
    const old = r.start('t')
    const fresh = r.start('t')
    r.finish('t', old)
    r.cancel('t')
    expect(fresh.signal.aborted).toBe(true)
  })
  it('cancelling an unknown token is harmless', () => {
    expect(() => createPreviewRegistry().cancel('nope')).not.toThrow()
  })
  it('reusing a token aborts the run that held it (F33)', () => {
    const registry = createPreviewRegistry()
    const first = registry.start('t')
    const second = registry.start('t')
    expect(first.signal.aborted).toBe(true)
    expect(second.signal.aborted).toBe(false)
    registry.cancel('t')
    expect(second.signal.aborted).toBe(true)
  })
})
