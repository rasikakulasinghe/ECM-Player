import type { Db } from './dbWrap'

/**
 * Every patient the library knows, for hiding names: also those not in the patient tree (no visits, only
 * missing files, or only visits of a removed source), whose names can still stand in notes and playlists.
 */
export function libraryPatientNames(db: Db): { id: string; name: string }[] {
  return db.prepare('SELECT id, name FROM patients').all() as { id: string; name: string }[]
}
