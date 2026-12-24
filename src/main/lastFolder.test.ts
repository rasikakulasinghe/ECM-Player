import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { openAt, rememberPicked } from './lastFolder'

const there = async (): Promise<boolean> => true

function settings(): { get: (key: string) => string | null; set: ReturnType<typeof vi.fn> } {
  const kept = new Map<string, string>()
  return { get: (key) => kept.get(key) ?? null, set: vi.fn((key: string, value: string) => void kept.set(key, value)) }
}

it('opens the next window where the last file or folder was picked', async () => {
  const s = settings()
  expect(await openAt(s, there)).toEqual({})
  rememberPicked(s, [join('echo', 'visit', 'a.mp4'), join('echo', 'visit', 'b.mp4')])
  expect(await openAt(s, there)).toEqual({ defaultPath: join('echo', 'visit') })
  rememberPicked(s, [join('echo', 'visit')])
  expect(await openAt(s, there)).toEqual({ defaultPath: 'echo' })
})

it('changes nothing when cancelled, and saves only a new folder', () => {
  const s = settings()
  rememberPicked(s, [])
  expect(s.set).not.toHaveBeenCalled()
  rememberPicked(s, [join('echo', 'a.mp4')])
  rememberPicked(s, [join('echo', 'b.mp4')])
  expect(s.set).toHaveBeenCalledOnce()
})

it('a setting that cannot be read or saved does not stop the pick', async () => {
  const broken = { get: (): string | null => { throw new Error('x') }, set: vi.fn() }
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  expect(await openAt(broken, there)).toEqual({})
  expect(() => rememberPicked(broken, [join('echo', 'a.mp4')])).not.toThrow()
  warn.mockRestore()
})

it('goes up to a folder that is still there, or gives none', async () => {
  const s = settings()
  rememberPicked(s, [join('echo', 'Ann', 'visit', 'a.mp4')])
  expect(await openAt(s, async (path) => path === 'echo')).toEqual({ defaultPath: 'echo' })
  // A removed stick: not even its root.
  expect(await openAt(s, async () => false)).toEqual({})
  // An offline share that never answers.
  expect(await openAt(s, () => new Promise(() => undefined), 5)).toEqual({})
})
