import { describe, expect, it } from 'vitest'
import type { ProjectorSyncPayload } from '@shared/types'
import { createProjectorRelay } from './projectorRelay'

const sync = (recordingId: number): ProjectorSyncPayload => ({ recordingId, frame: 0, zoom: 1, pan: { x: 0, y: 0 }, brightness: 100, contrast: 100, shapes: [], speed: 1 })

function relay() {
  const sent: ProjectorSyncPayload[] = []
  return { sent, relay: createProjectorRelay((p) => sent.push(p)) }
}

describe('projector relay', () => {
  it('stays blank across a switch of file, and unblanking shows the new one', () => {
    const { sent, relay: r } = relay()
    r.sync(sync(1))
    r.setBlank(true)
    r.sync(sync(2))
    expect(sent.at(-1)).toMatchObject({ recordingId: 2, blank: true })
    r.setBlank(false)
    expect(sent.at(-1)).toMatchObject({ recordingId: 2, blank: false })
  })
  it('sends nothing before the first sync, then carries a blank set earlier', () => {
    const { sent, relay: r } = relay()
    r.setBlank(true)
    r.replay()
    expect(sent).toEqual([])
    r.sync(sync(1))
    expect(sent).toHaveLength(1)
    expect(sent[0].blank).toBe(true)
  })
  it('carries nothing over to a new window', () => {
    const { sent, relay: r } = relay()
    r.sync(sync(1))
    r.setBlank(true)
    r.reset()
    r.replay()
    expect(sent).toHaveLength(2)
    r.sync(sync(3))
    expect(sent.at(-1)).toMatchObject({ recordingId: 3, blank: false })
  })
})
