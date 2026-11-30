import { useCallback } from 'react'
import { useAppStore } from '../state/store'
import { maskText } from '@shared/patientMask'

/** Returns `(text) => text` with patient-name folders/segments hidden while Hide patient names is on. */
export function usePatientMask(): (text: string) => string {
  const hide = useAppStore((s) => s.settings.hidePatientNames)
  const rawPatients = useAppStore((s) => s.rawPatients)
  return useCallback((text: string) => (hide ? maskText(text, rawPatients) : text), [hide, rawPatients])
}

/** Non-hook variant for event handlers/callbacks outside render. */
export function maskForDisplay(text: string): string {
  const { settings, rawPatients } = useAppStore.getState()
  return settings.hidePatientNames ? maskText(text, rawPatients) : text
}
