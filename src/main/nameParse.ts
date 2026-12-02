// Electron-free: what a visit folder / recording file name says (see the convention in scan.ts).

// Real naming convention confirmed by the user:
//   folder: 05074_26_YUHAS SULAKSHANA_20260817        -> id_code_NAME_YYYYMMDD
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
