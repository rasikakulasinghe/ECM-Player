import { describe, expect, it } from 'vitest'
import { dropMessage } from './dropMessage'

const none = { playing: 0, skipped: [], sourcesAdded: [], sourceRefusals: [], pathless: 0 }

describe('dropMessage', () => {
  it('says nothing when everything plays', () => {
    expect(dropMessage({ ...none, playing: 3 })).toBeNull()
  })
  it('D2: lists skipped items in one line while the rest play', () => {
    expect(dropMessage({ ...none, playing: 2, skipped: ['b.txt: unrecognised file type'] })).toBe('Skipped 1: b.txt: unrecognised file type.')
  })
  it('D6: says nothing could be played', () => {
    expect(dropMessage({ ...none, skipped: ['empty: no videos or pictures in this folder'] })).toBe(
      'Nothing that was dropped could be played: empty: no videos or pictures in this folder.'
    )
    expect(dropMessage({ ...none, pathless: 2 })).toBe('Nothing that was dropped could be played: 2 items: not a file on disk.')
  })
  it('D8: names the folders added to Sources, and refusals, without a "nothing played" line', () => {
    expect(dropMessage({ ...none, sourcesAdded: ['D:\\Echo\\'] })).toBe('Added to Sources: Echo.')
    expect(dropMessage({ ...none, sourceRefusals: ['Echo: That folder is already a source.'] })).toBe('Echo: That folder is already a source.')
  })
})
