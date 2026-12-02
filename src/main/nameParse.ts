// Electron-free: what a visit folder / recording file name says, by the naming convention below.

// Real naming convention confirmed by the user:
//   folder: 05074_26_YUHAS SULAKSHANA_20260817        -> id_code_NAME_YYYYMMDD
//   folder: 05074_26_JANE DOE                 -> id_code_NAME, usually inside a DD-MM-YYYY folder
//   file:   05996_26_BONAKA_20261031120551887         -> id_code_NAME_YYYYMMDDHHMMSSfff
const NAME_PATTERN = /^(\d+)_(\d+)_(.+?)_(\d{8}(?:\d{9})?)$/

export interface ParsedName {
  patientId: string
  code: string
  name: string
  date: string | null // ISO date
  dateTime: string | null // ISO datetime, when the trailing group had a time component
}

/** True for a real calendar date (month 1-12, day within that month, leap years included). */
export function isRealDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false
  if (month < 1 || month > 12 || day < 1) return false
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Parses `id_code_NAME_YYYYMMDD[HHMMSSfff]`; null when it doesn't match or the date or time is impossible. */
export function parseName(stem: string): ParsedName | null {
  const match = NAME_PATTERN.exec(stem)
  if (!match) return null

  const [, patientId, code, name, trailing] = match
  const year = trailing.slice(0, 4)
  const month = trailing.slice(4, 6)
  const day = trailing.slice(6, 8)
  if (!isRealDate(Number(year), Number(month), Number(day))) return null
  const isoDate = `${year}-${month}-${day}`

  let dateTime: string | null = null
  if (trailing.length === 17) {
    const hh = trailing.slice(8, 10)
    const mm = trailing.slice(10, 12)
    const ss = trailing.slice(12, 14)
    const ms = trailing.slice(14, 17)
    if (Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return null
    dateTime = `${isoDate}T${hh}:${mm}:${ss}.${ms}`
  }

  return { patientId, code, name: name.trim(), date: isoDate, dateTime }
}

const DATELESS_FOLDER = /^(\d+)_(\d+)_(.+)$/
const FOLDER_DATE = /^(\d{2})-(\d{2})-(\d{4})$/

/**
 * What a patient folder name says: `parseName`'s result, else a dateless `id_code_NAME` whose NAME
 * contains a letter and doesn't end in an `_<8+ digits>` group (that is a bad date, not part of a name).
 */
export function parsePatientFolder(folderName: string): ParsedName | null {
  const dated = parseName(folderName)
  if (dated) return dated
  const match = DATELESS_FOLDER.exec(folderName)
  if (!match) return null
  const [, patientId, code, rawName] = match
  const name = rawName.trim()
  if (!/\p{L}/u.test(name) || /_\d{8,}$/.test(name)) return null
  return { patientId, code, name, date: null, dateTime: null }
}

/** The ISO date of a `DD-MM-YYYY` folder name; null when it isn't one or the date is impossible. */
export function parseFolderDate(folderName: string): string | null {
  const match = FOLDER_DATE.exec(folderName)
  if (!match) return null
  const [, day, month, year] = match
  return isRealDate(Number(year), Number(month), Number(day)) ? `${year}-${month}-${day}` : null
}
