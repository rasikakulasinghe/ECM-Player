import { expect, it } from 'vitest'
import { exportRequest } from './exportRequest'

it('carries every choice of the Export dialog (NT41)', () => {
  const choices = { selected: new Set([1, 2]), excluded: new Set([9]), hidePatientNames: false, destination: 'E:/out', folderName: ' Talk ', safetyConfirmed: false, includeNotes: false, includeBookmarks: false, includeAnnotations: false }
  const asked = { playlistIds: [1, 2], excludedItemIds: [9], hidePatientNames: false, destinationFolder: 'E:/out', folderName: 'Talk', confirmedSafe: false, includeNotes: false, includeBookmarks: false, includeAnnotations: false }
  expect(exportRequest(choices)).toEqual(asked)
  // Each switch reaches its own field.
  for (const [choice, field] of [['hidePatientNames', 'hidePatientNames'], ['safetyConfirmed', 'confirmedSafe'], ['includeNotes', 'includeNotes'], ['includeBookmarks', 'includeBookmarks'], ['includeAnnotations', 'includeAnnotations']]) {
    expect(exportRequest({ ...choices, [choice]: true })).toEqual({ ...asked, [field]: true })
  }
})
