import { describe, expect, it } from 'vitest'
import { createProjectorOpener } from './projectorOpener'

function setup(state: 'none' | 'open' | 'closing') {
  const t = { state, created: [] as number[], focused: 0, gone: (): void => undefined }
  const closed = new Promise<void>((resolve) => {
    t.gone = () => {
      t.state = 'none'
      resolve()
    }
  })
  const opener = createProjectorOpener({
    state: () => t.state,
    closed: () => closed,
    focus: () => t.focused++,
    create: (id) => {
      t.created.push(id)
      t.state = 'open'
      return true
    }
  })
  return { t, opener }
}

describe('createProjectorOpener (N62)', () => {
  it('opens a window, or brings the open one forward', async () => {
    const { t, opener } = setup('none')
    expect(await opener.open(1)).toBe(true)
    expect(await opener.open(2)).toBe(true)
    expect([t.created, t.focused]).toEqual([[1], 1])
  })
  it('waits for a closing window, then opens a new one', async () => {
    const { t, opener } = setup('closing')
    const opened = opener.open(1)
    await Promise.resolve()
    expect(t.created).toEqual([])
    t.gone()
    expect(await opened).toBe(true)
    expect([t.created, t.focused]).toEqual([[1], 0])
  })
  it('opens nothing when it was closed again meanwhile, and only one window for two requests', async () => {
    const a = setup('closing')
    const dropped = a.opener.open(1)
    a.opener.cancel()
    a.t.gone()
    expect(await dropped).toBe(false)
    expect(a.t.created).toEqual([])
    const b = setup('closing')
    const both = [b.opener.open(1), b.opener.open(2)]
    b.t.gone()
    await Promise.all(both)
    expect(b.t.created).toEqual([2])
  })
})
