import { describe, expect, it } from 'vitest'
import { createSingleFlight } from './singleFlight'

function harness() {
  const log: string[] = []
  const gates: (() => void)[] = []
  const flight = createSingleFlight(async (key: string) => {
    log.push(`start ${key}`)
    await new Promise<void>((resolve) => gates.push(resolve))
    log.push(`end ${key}`)
    return key
  })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  return { log, gates, flight, settle }
}

describe('createSingleFlight', () => {
  it('joins a run for the same key and starts afresh once it ended', async () => {
    const { log, gates, flight, settle } = harness()
    const first = flight('a')
    expect(flight('a')).toBe(first)
    await settle()
    gates[0]()
    await first
    await settle()
    expect(flight('a')).not.toBe(first)
    expect(log).toEqual(['start a', 'end a'])
  })

  it('queues another key behind the running one', async () => {
    const { log, gates, flight, settle } = harness()
    const a = flight('a')
    const b = flight('b')
    await settle()
    expect(log).toEqual(['start a'])
    gates[0]()
    await a
    await settle()
    gates[1]()
    expect(await b).toBe('b')
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b'])
  })

  it('joins a run for the same key around a waiting one (N55)', async () => {
    const { log, gates, flight, settle } = harness()
    const a = flight('a')
    const b = flight('b')
    expect(flight('a')).toBe(a)
    expect(flight('b')).toBe(b)
    await settle()
    gates[0]()
    await a
    await settle()
    gates[1]()
    await b
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b'])
  })

  it('runs again after a failure', async () => {
    let calls = 0
    const flight = createSingleFlight(async () => {
      if (++calls === 1) throw new Error('nope')
      return calls
    })
    await expect(flight('a')).rejects.toThrow('nope')
    expect(await flight('a')).toBe(2)
  })
})
