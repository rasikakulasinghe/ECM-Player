import { expect, it, vi } from 'vitest'
import { createNewestLoad } from './newestLoad'

function setup(): { load: () => Promise<void>; reads: { resolve: (v: string) => void; reject: (e: Error) => void }[]; apply: ReturnType<typeof vi.fn>; failed: ReturnType<typeof vi.fn> } {
  const reads: { resolve: (v: string) => void; reject: (e: Error) => void }[] = []
  const apply = vi.fn()
  const failed = vi.fn()
  return { load: createNewestLoad({ read: () => new Promise<string>((resolve, reject) => reads.push({ resolve, reject })), apply, failed }), reads, apply, failed }
}

it('an overtaken failure does not count: both follow the newer load (N118)', async () => {
  const { load, reads, apply, failed } = setup()
  const both = [load(), load()]
  reads[0].reject(new Error('old'))
  reads[1].resolve('new')
  await Promise.all(both)
  expect(apply.mock.calls).toEqual([['new']])
  expect(failed).not.toHaveBeenCalled()
})

it('an overtaken answer is not applied, and the newest failure is everyone\'s', async () => {
  const { load, reads, apply, failed } = setup()
  const both = [load(), load()]
  reads[0].resolve('old')
  reads[1].reject(new Error('new'))
  expect((await Promise.allSettled(both)).map((x) => x.status)).toEqual(['rejected', 'rejected'])
  expect(apply).not.toHaveBeenCalled()
  expect(failed).toHaveBeenCalledOnce()
})
