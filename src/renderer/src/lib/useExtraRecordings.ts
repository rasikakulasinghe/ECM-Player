import { useEffect, useRef, useState } from 'react'
import type { Recording } from '@shared/types'
import { useAppStore } from '../state/store'
import { idsToLookUp, lookUpRecordings, withAnswers } from './bookmarkLookup'

/** The recordings among `ids` (keep the array stable) that the patient tree does not hold, by id. */
export function useExtraRecordings(ids: readonly number[]): ReadonlyMap<number, Recording> {
  const patients = useAppStore((s) => s.patients)
  const missingVersion = useAppStore((s) => s.missingVersion)
  const [found, setFound] = useState<ReadonlyMap<number, Recording>>(new Map())
  const lookedUp = useRef({ version: missingVersion, ids: new Set<number>() })
  useEffect(() => {
    // Files went or came back: everything is asked for again (N123).
    if (lookedUp.current.version !== missingVersion) lookedUp.current = { version: missingVersion, ids: new Set() }
    const round = lookedUp.current
    const wanted = idsToLookUp(ids, patients, round.ids)
    if (wanted.length === 0) return
    void lookUpRecordings(wanted, round.ids, (id) => window.api.library.getRecording(id)).then((answers) => {
      if (round === lookedUp.current) setFound((known) => withAnswers(known, answers))
    })
  }, [ids, patients, missingVersion])
  return found
}
