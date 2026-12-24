import { expect, it, vi } from 'vitest'
import { createRowHold } from './rowHold'

it('holds a row while it has the focus, and until the mouse is up when a press takes it (N122)', () => {
  const show = vi.fn()
  const hold = createRowHold(show)
  hold.focus(1)
  hold.blur()
  expect(show.mock.calls).toEqual([[1], [null]])
  show.mockClear()
  hold.focus(1)
  hold.pointerDown()
  hold.blur()
  hold.focus(2)
  expect(show.mock.calls).toEqual([[1]])
  hold.pointerUp()
  expect(show).toHaveBeenLastCalledWith(2)
  hold.pointerDown()
  hold.blur()
  hold.pointerUp()
  expect(show).toHaveBeenLastCalledWith(null)
  // A press inside the row changes nothing.
  hold.focus(3)
  show.mockClear()
  hold.pointerDown()
  hold.pointerUp()
  expect(show).not.toHaveBeenCalled()
})
