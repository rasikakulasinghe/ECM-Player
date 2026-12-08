import { useCallback, useMemo } from 'react'
import { useAppStore } from '../state/store'
import { incomingPatients, maskText, type NamedPatient } from '@shared/patientMask'

/**
 * Returns `(text) => text` with patient-name folders/segments hidden while Hide patient names is on.
 * `incoming` adds patients not in the library yet (an import package's); pass a stable array.
 */
export function usePatientMask(incoming?: readonly NamedPatient[]): (text: string) => string {
  const hide = useAppStore((s) => s.settings.hidePatientNames)
  const rawPatients = useAppStore((s) => s.rawPatients)
  const patients = useMemo(() => (incoming ? [...rawPatients, ...incomingPatients(incoming)] : rawPatients), [rawPatients, incoming])
  return useCallback((text: string) => (hide ? maskText(text, patients) : text), [hide, patients])
}

/** Non-hook variant for event handlers/callbacks outside render. */
export function maskForDisplay(text: string): string {
  const { settings, rawPatients } = useAppStore.getState()
  return settings.hidePatientNames ? maskText(text, rawPatients) : text
}
