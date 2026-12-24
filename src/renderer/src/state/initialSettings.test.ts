import { describe, expect, it } from 'vitest'
import { INITIAL_SETTINGS, isFirstRun } from './initialSettings'
import { displayedPatients } from '../lib/storeRules'

describe('settings that could not be read (N71)', () => {
  it('hide patient names', () => {
    const patient = { id: 'H1', name: 'Nimal Perera', assessments: [] }
    const shown = displayedPatients([patient] as never, INITIAL_SETTINGS.hidePatientNames)
    expect(JSON.stringify(shown)).not.toContain('Perera')
  })
  it('are not taken for a first run', () => {
    expect(isFirstRun(false, INITIAL_SETTINGS)).toBe(false)
    expect(isFirstRun(true, { sourceFolders: [] })).toBe(true)
    expect(isFirstRun(true, { sourceFolders: ['D:/Echo'] })).toBe(false)
  })
})
