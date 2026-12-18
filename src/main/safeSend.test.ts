import { describe, expect, it, vi } from 'vitest'
import { safeSend } from './safeSend'

const target = (windowGone: boolean, pageGone: boolean, send = vi.fn()) => ({
  isDestroyed: () => windowGone,
  webContents: { isDestroyed: () => pageGone, send }
})

describe('safeSend (F37)', () => {
  it('sends to a live window', () => {
    const t = target(false, false)
    safeSend(t, 'x:progress', 1, 2)
    expect(t.webContents.send).toHaveBeenCalledWith('x:progress', 1, 2)
  })

  it('skips a missing or destroyed window or page', () => {
    expect(() => safeSend(null, 'x')).not.toThrow()
    const a = target(true, false)
    const b = target(false, true)
    safeSend(a, 'x')
    safeSend(b, 'x')
    expect(a.webContents.send).not.toHaveBeenCalled()
    expect(b.webContents.send).not.toHaveBeenCalled()
  })

  it('swallows a throwing send', () => {
    const t = target(false, false, vi.fn(() => { throw new Error('Object has been destroyed') }))
    expect(() => safeSend(t, 'x')).not.toThrow()
  })
})
