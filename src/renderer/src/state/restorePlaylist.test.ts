import { describe, expect, it } from 'vitest'
import type { PlaylistItemNode, Recording } from '@shared/types'
import { restorePlaylistItems, restoreSummary } from './restorePlaylist'

function node(partial: Partial<PlaylistItemNode> & Pick<PlaylistItemNode, 'id' | 'kind' | 'position'>): PlaylistItemNode {
  return { recording: null, name: null, folderPath: null, linkedAt: null, missing: false, children: [], ...partial } as PlaylistItemNode
}
const rec = (id: number): Recording => ({ id }) as Recording

function fakeActions(failOn?: string) {
  const calls: string[] = []
  const playlistIds = new Set<number>()
  let nextGroupId = 100
  return {
    calls,
    playlistIds,
    actions: {
      addGroup: async (pl: number, parent: number | null, name: string) => {
        playlistIds.add(pl)
        calls.push(`group:${name}@${parent}`)
        if (failOn === `group:${name}`) throw new Error(`group ${name} failed`)
        return node({ id: nextGroupId++, kind: 'group', position: 0, name })
      },
      addLinkedFolder: async (pl: number, parent: number | null, folder?: string) => {
        playlistIds.add(pl)
        calls.push(`folder:${folder}@${parent}`)
        if (failOn === `folder:${folder}`) throw new Error(`folder ${folder} failed`)
      },
      addRecordingToPlaylist: async (pl: number, recordingId: number, parent: number | null) => {
        playlistIds.add(pl)
        calls.push(`rec:${recordingId}@${parent}`)
        if (failOn === `rec:${recordingId}`) throw new Error(`rec ${recordingId} failed`)
      }
    }
  }
}

describe('restoreSummary', () => {
  it('says only that it was restored when nothing failed', () => {
    expect(restoreSummary('Mine', [])).toBe('Restored "Mine".')
  })
  it('names the failures, and counts those past the first three', () => {
    expect(restoreSummary('Mine', ['a: x'])).toBe('Restored "Mine" with 1 issue — a: x')
    expect(restoreSummary('Mine', ['a', 'b', 'c', 'd', 'e'])).toBe('Restored "Mine" with 5 issues — a; b; c; and 2 more')
  })
})

describe('restorePlaylistItems', () => {
  it('reports the entries a linked folder skipped, even when it added others', async () => {
    const { actions } = fakeActions()
    const failures: string[] = []
    await restorePlaylistItems([node({ id: 1, kind: 'linked_folder', position: 0, folderPath: 'D:/f' })], 7, null, {
      ...actions,
      addLinkedFolder: async () => ({ skipped: ['D:/f/bad.avi: unreadable'] })
    }, failures)
    expect(failures).toEqual(['D:/f/bad.avi: unreadable'])
  })

  it('recreates nested groups, recordings and linked folders depth-first in position order', async () => {
    const items = [
      node({ id: 3, kind: 'linked_folder', position: 2, folderPath: 'D:/f', children: [node({ id: 9, kind: 'recording', position: 0, recording: rec(9) })] }),
      node({ id: 1, kind: 'recording', position: 0, recording: rec(11) }),
      node({
        id: 2,
        kind: 'group',
        position: 1,
        name: 'G',
        children: [node({ id: 5, kind: 'recording', position: 1, recording: rec(13) }), node({ id: 4, kind: 'recording', position: 0, recording: rec(12) })]
      })
    ]
    const { calls, actions, playlistIds } = fakeActions()
    const failures: string[] = []
    await restorePlaylistItems(items, 7, null, actions, failures)
    expect([...playlistIds]).toEqual([7])
    // Linked-folder children are not walked: relinking rescans the folder itself.
    expect(calls).toEqual(['rec:11@null', 'group:G@null', 'rec:12@100', 'rec:13@100', 'folder:D:/f@null'])
    expect(failures).toEqual([])
  })

  it('records unrestorable items and per-item errors in failures but keeps going', async () => {
    const items = [
      node({ id: 1, kind: 'recording', position: 0, recording: null }),
      node({ id: 2, kind: 'linked_folder', position: 1, folderPath: null }),
      node({ id: 3, kind: 'recording', position: 2, recording: rec(30) }),
      node({ id: 4, kind: 'recording', position: 3, recording: rec(40) })
    ]
    const { calls, actions } = fakeActions('rec:30')
    const failures: string[] = []
    await restorePlaylistItems(items, 7, null, actions, failures)
    expect(calls).toEqual(['rec:30@null', 'rec:40@null'])
    expect(failures).toEqual([
      // F61: no internal ids in what the user reads.
      'a recording that is no longer in the library',
      'a linked folder with no folder path',
      'an item: rec 30 failed'
    ])
  })

  it('records a failed linked-folder relink and falls back to "Group" for an unnamed group', async () => {
    const items = [
      node({ id: 1, kind: 'linked_folder', position: 0, folderPath: 'D:/gone' }),
      node({ id: 2, kind: 'group', position: 1, name: null })
    ]
    const { calls, actions } = fakeActions('folder:D:/gone')
    const failures: string[] = []
    await restorePlaylistItems(items, 7, null, actions, failures)
    expect(calls).toEqual(['folder:D:/gone@null', 'group:Group@null'])
    expect(failures).toEqual(['D:/gone: folder D:/gone failed'])
  })

  it("skips a failed group's children instead of adding them at the wrong level", async () => {
    const items = [node({ id: 1, kind: 'group', position: 0, name: 'Bad', children: [node({ id: 2, kind: 'recording', position: 0, recording: rec(5) })] })]
    const { calls, actions } = fakeActions('group:Bad')
    const failures: string[] = []
    await restorePlaylistItems(items, 7, null, actions, failures)
    expect(calls).toEqual(['group:Bad@null'])
    expect(failures).toEqual(['Bad: group Bad failed'])
  })
})
