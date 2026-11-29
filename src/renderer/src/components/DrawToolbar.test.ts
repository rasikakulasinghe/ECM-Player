import { describe, expect, it } from 'vitest'
import type { DrawTool } from '@shared/types'
import { groupOfTool, type DrawGroupKey } from './DrawToolbar'

// Typed as a Record so adding a DrawTool without a case here is a compile error.
const EXPECTED: Record<DrawTool, DrawGroupKey> = {
  pen: 'draw',
  line: 'draw',
  arrow: 'draw',
  circle: 'shape',
  rect: 'shape',
  text: 'text',
  laser: 'laser',
  eraser: 'erase'
}

describe('groupOfTool', () => {
  it('maps every tool to its toolbar group', () => {
    for (const [tool, group] of Object.entries(EXPECTED) as [DrawTool, DrawGroupKey][]) expect(groupOfTool(tool)).toBe(group)
  })
})
