import { describe, expect, it } from 'vitest'
import { PLAYLIST_ITEM_DRAG_TYPE, draggedPlaylistItemId } from './dragTypes'

describe('draggedPlaylistItemId (F87)', () => {
  const from = (data: Record<string, string>) => (type: string) => data[type] ?? ''
  it('reads only the playlist item type', () => {
    expect(draggedPlaylistItemId(from({ [PLAYLIST_ITEM_DRAG_TYPE]: '12' }))).toBe(12)
    // Text dragged in from another app is not an item.
    expect(draggedPlaylistItemId(from({ 'text/plain': '12' }))).toBeNull()
  })
  it('refuses anything but a positive whole number', () => {
    expect(draggedPlaylistItemId(from({ [PLAYLIST_ITEM_DRAG_TYPE]: '0' }))).toBeNull()
    expect(draggedPlaylistItemId(from({ [PLAYLIST_ITEM_DRAG_TYPE]: '1.5' }))).toBeNull()
    expect(draggedPlaylistItemId(from({ [PLAYLIST_ITEM_DRAG_TYPE]: '-3' }))).toBeNull()
  })
})
