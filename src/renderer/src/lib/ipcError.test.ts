import { describe, expect, it } from 'vitest'
import { cleanIpcError } from './ipcError'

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
