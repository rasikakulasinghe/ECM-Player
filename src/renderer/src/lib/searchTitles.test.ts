import { describe, expect, it } from 'vitest'
import { maskText } from '@shared/patientMask'
import { matchTitles, searchTitles } from './searchTitles'

const data = {
  files: [{ recording: { fileName: 'Jane Doe echo.mp4' } }],
  playlists: [{ name: 'Jane Doe follow-up' }],
  notes: [{ note: 'Jane Doe: apex' }],
  bookmarks: [{ note: 'ask Jane Doe', about: ['Jane Doe echo.mp4', 'Jane Doe'] }]
}
const kinds = ['files', 'playlists', 'notes', 'bookmarks'] as const

describe('searchTitles with names hidden', () => {
  const shown = searchTitles(data, (text) => maskText(text, [{ id: '1042', name: 'Jane Doe' }]))

  it('neither shows nor finds a hidden name in files, playlists, notes or bookmarks', () => {
    for (const kind of kinds) {
      expect(matchTitles<unknown>(shown[kind], 'jane')).toEqual([])
      const [found] = matchTitles<unknown>(shown[kind], 'patient #1042')
      expect(found.title).not.toMatch(/jane|doe/i)
      expect(found.item).toBe(data[kind][0])
    }
  })

  it('finds the real name when names are shown', () => {
    const plain = searchTitles(data, (text) => text)
    for (const kind of kinds) expect(matchTitles<unknown>(plain[kind], 'jane')).toHaveLength(1)
  })
})

it('finds a bookmark by its file or patient, and names it by them without a reminder (N120)', () => {
  const bookmarks = [
    { note: 'recheck stent', about: ['clip.mp4', 'Ann'] },
    { note: '', about: ['Bob'] }
  ]
  const shown = searchTitles({ files: [], playlists: [], notes: [], bookmarks }, (text) => text).bookmarks
  expect(shown.map((b) => b.title)).toEqual(['recheck stent', 'Bob'])
  expect(matchTitles(shown, 'clip').map((b) => b.item)).toEqual([bookmarks[0]])
  expect(matchTitles(shown, 'ann').map((b) => b.item)).toEqual([bookmarks[0]])
  expect(matchTitles(shown, 'stent').map((b) => b.item)).toEqual([bookmarks[0]])
  expect(matchTitles(shown, 'bob').map((b) => b.item)).toEqual([bookmarks[1]])
})
