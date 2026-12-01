import { describe, expect, it } from 'vitest'
import { cleanIpcError, isStaleAnnotationError } from './ipcError'

describe('cleanIpcError', () => {
  it("strips Electron's remote-method wrapper", () => {
    expect(cleanIpcError(new Error("Error invoking remote method 'playlists:addRecording': Error: Recording 12 not found"))).toBe('Recording 12 not found')
  })

  it('keeps plain messages and handles non-Error values', () => {
    expect(cleanIpcError(new Error('disk full'))).toBe('disk full')
    expect(cleanIpcError('boom')).toBe('boom')
    expect(cleanIpcError(undefined)).toBe('')
  })
})

describe('isStaleAnnotationError', () => {
  it('recognises the stale-save refusal through the remote-method wrapper', () => {
    expect(isStaleAnnotationError(new Error("Error invoking remote method 'library:saveAnnotatedFrame': Error: ANNOTATION_STALE: saved elsewhere"))).toBe(true)
  })

  it('ignores other save errors', () => {
    expect(isStaleAnnotationError(new Error("Error invoking remote method 'library:saveAnnotatedFrame': Error: A save is already in progress for this picture."))).toBe(false)
    expect(isStaleAnnotationError(undefined)).toBe(false)
  })
})
