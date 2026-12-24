import { expect, it, vi } from 'vitest'
import { runCloseRequest } from './closeRequest'

it('closes only after both answers (NT45, N104)', () => {
  const close = vi.fn()
  const waiting: (() => void)[] = []
  runCloseRequest({
    askDrawings: (proceed) => {
      waiting.push(proceed)
      return true
    },
    askBorrowed: (proceed) => void waiting.push(proceed),
    close
  })
  expect(waiting).toHaveLength(1)
  waiting[0]()
  expect(close).not.toHaveBeenCalled()
  waiting[1]()
  expect(close).toHaveBeenCalledTimes(1)
})

it('closes at once with nothing to ask', () => {
  for (const askDrawings of [null, () => false]) {
    const close = vi.fn()
    runCloseRequest({ askDrawings, askBorrowed: (proceed) => proceed(), close })
    expect(close).toHaveBeenCalledTimes(1)
  }
})
