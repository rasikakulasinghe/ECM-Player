import type { ConverterSourceItem, DicomSeriesSummary } from '@shared/types'

// The DICOM picker's grouping, naming and copy choices.

/** One patient: the ID and name together, as anonymised files often share an ID such as "0" or "ANON". */
export function patientKey(s: DicomSeriesSummary): string {
  return s.patientId || s.patientName ? JSON.stringify([s.patientId, s.patientName]) : '?'
}

/** Series per patient, in order of appearance. */
export function groupByPatient(series: DicomSeriesSummary[]): [string, DicomSeriesSummary[]][] {
  const groups = new Map<string, DicomSeriesSummary[]>()
  for (const s of series) {
    const list = groups.get(patientKey(s))
    if (list) list.push(s)
    else groups.set(patientKey(s), [s])
  }
  return [...groups]
}

/**
 * What a patient is called. When hiding names they are numbered in order of appearance:
 * DICOM patient IDs are usually MRNs, so those are not shown either.
 */
export function patientTitle(series: DicomSeriesSummary[], key: string, hideNames: boolean): string {
  if (key === '?') return 'Unknown patient'
  const groups = groupByPatient(series)
  const index = groups.findIndex(([k]) => k === key)
  if (hideNames) return `Patient ${index + 1}`
  return groups[index]?.[1][0].patientName || 'Unnamed patient'
}

/** The ticked series that are on the disc (listed by its DICOMDIR), so a copy of it must hold them. */
export function discSeriesToCopy(series: DicomSeriesSummary[], selected: ReadonlySet<string>): DicomSeriesSummary[] {
  return series.filter((s) => !s.dicomFiles && selected.has(s.seriesUid))
}

export function toSourceItems(series: DicomSeriesSummary[], selected: ReadonlySet<string>, hideNames: boolean): ConverterSourceItem[] {
  return series
    .filter((s) => selected.has(s.seriesUid))
    .map((s) => ({
      key: s.seriesUid,
      label: `${patientTitle(series, patientKey(s), hideNames)} — ${s.seriesDescription}`,
      filePath: null,
      kind: 'dicom-series',
      isDicom: true,
      dicomRoot: s.rootPath,
      dicomFiles: s.dicomFiles,
      assessmentId: null
    }))
}
