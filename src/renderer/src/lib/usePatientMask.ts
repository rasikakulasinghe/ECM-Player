import { useCallback, useMemo } from 'react'
import { useAppStore } from '../state/store'
import { incomingPatients, type NamedPatient } from '@shared/patientMask'
import { displayedText } from './storeRules'

/**
 * Returns `(text) => text` with patient-name folders/segments hidden while Hide patient names is on.
 * `incoming` adds patients not in the library yet (an import package's); pass a stable array.
 */
export function usePatientMask(incoming?: readonly NamedPatient[]): (text: string) => string {
  const hide = useAppStore((s) => s.settings.hidePatientNames)
  const known = useAppStore((s) => s.patientNames)
  const patients = useMemo(() => (incoming ? [...known, ...incomingPatients(incoming)] : known), [known, incoming])
  return useCallback((text: string) => displayedText(text, hide, patients), [hide, patients])
}

/** Non-hook variant for event handlers/callbacks outside render (defined beside the store's toasts). */
export { maskForDisplay } from '../state/store'
