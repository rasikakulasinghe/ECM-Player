import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MAIN = 'video/mp4; codecs="hvc1.1.6.L93.B0"'
const MAIN_10 = 'video/mp4; codecs="hvc1.2.4.L93.B0"'

/** The module remembers its answer, so each decoder gets a fresh copy of it. */
async function supportWith(decoded: string[]) {
  vi.stubGlobal('document', { createElement: () => ({ canPlayType: (type: string) => (decoded.includes(type) ? 'probably' : '') }) })
  return (await import('./hevcSupport')).hevcSupported()
}

describe('hevcSupported', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => vi.unstubAllGlobals())

  it('asks about Main and Main 10 separately', async () => {
    expect(await supportWith([MAIN])).toEqual({ main: true, main10: false })
  })

  it('reports both, or neither', async () => {
    expect(await supportWith([MAIN, MAIN_10])).toEqual({ main: true, main10: true })
    vi.resetModules()
    expect(await supportWith([])).toEqual({ main: false, main10: false })
  })
})
