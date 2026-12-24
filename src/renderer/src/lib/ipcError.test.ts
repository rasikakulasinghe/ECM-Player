import { describe, expect, it } from 'vitest'
import { cleanIpcError, errorWithoutPaths, isStaleAnnotationError } from './ipcError'

describe('errorWithoutPaths', () => {
  it('keeps an error that names no path, and replaces one that does', () => {
    expect(errorWithoutPaths('This package is damaged.', 'D:/DOE JOHN export')).toBe('This package is damaged.')
    for (const error of ["ENOENT: open 'D:\\DOE JOHN\\export.json'", 'Could not read doe john export']) {
      expect(errorWithoutPaths(error, 'D:/DOE JOHN export')).not.toMatch(/doe/i)
    }
  })

  it('keeps a message whose only slashes are in a date, and still catches a forward-slash path (F60)', () => {
    expect(errorWithoutPaths('Exported on 12/05/2026 with a newer version.', 'D:/Packages/Teaching')).toBe('Exported on 12/05/2026 with a newer version.')
    expect(errorWithoutPaths("ENOENT: open 'media/P01/video/a.mp4'", 'D:/Packages/Teaching')).not.toContain('media')
    expect(errorWithoutPaths('Could not read /home/x', null)).not.toContain('home')
  })
})

describe('cleanIpcError', () => {
  it("strips Electron's remote-method wrapper", () => {
    expect(cleanIpcError(new Error("Error invoking remote method 'playlists:addRecording': Error: Recording 12 not found"))).toBe('Recording 12 not found')
  })

  it('strips the name of any kind of error (N135)', () => {
    expect(cleanIpcError(new Error("Error invoking remote method 'x:y': TypeError: Bad id"))).toBe('Bad id')
    expect(cleanIpcError(new Error("Error invoking remote method 'x:y': TypeError [ERR_INVALID_ARG_TYPE]: Bad path"))).toBe('Bad path')
    expect(cleanIpcError(new Error("Error invoking remote method 'x:y': Reading failed: Error: disk"))).toBe('Reading failed: Error: disk')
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
