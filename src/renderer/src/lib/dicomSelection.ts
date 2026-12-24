import type { ConverterSourceItem, DicomDirResult, DicomSeriesSummary } from '@shared/types'
import { incomingMasker } from '@shared/patientMask'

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

/** Hides these series' patients, known only from the files, in other text (descriptions, errors). */
export function seriesNameMasker(series: DicomSeriesSummary[]): (text: string) => string {
  return incomingMasker(groupByPatient(series).map(([key, list]) => ({ name: list[0].patientName, label: patientTitle(series, key, true) })))
}

/** The ticked series that are on the disc (listed by its DICOMDIR), so a copy of it must hold them. */
export function discSeriesToCopy(series: DicomSeriesSummary[], selected: ReadonlySet<string>): DicomSeriesSummary[] {
  return series.filter((s) => !s.dicomFiles && selected.has(s.seriesUid))
}

/**
 * The source items for the ticked series. With `discCopy` (the disc was copied to this PC first) the
 * disc's series are read from the copy, keeping the disc as the fallback; loose series are unchanged.
 */
export function toSourceItems(
  series: DicomSeriesSummary[],
  selected: ReadonlySet<string>,
  hideNames: boolean,
  discCopy: string | null = null
): ConverterSourceItem[] {
  const hideIncoming = seriesNameMasker(series)
  return series
    .filter((s) => selected.has(s.seriesUid))
    .map((s) => ({
      key: s.seriesUid,
      // The label names output files, so with names hidden the description is masked too.
      label: `${patientTitle(series, patientKey(s), hideNames)} — ${hideNames ? hideIncoming(s.seriesDescription) : s.seriesDescription}`,
      // Made whatever the setting is now: it may be turned on after the series is added.
      maskedLabel: `${patientTitle(series, patientKey(s), true)} — ${hideIncoming(s.seriesDescription)}`,
      filePath: null,
      kind: 'dicom-series',
      isDicom: true,
      ...(discCopy && !s.dicomFiles ? { dicomRoot: discCopy, dicomFallbackRoot: s.rootPath } : { dicomRoot: s.rootPath }),
      dicomFiles: s.dicomFiles,
      dicomFileCount: s.instanceCount,
      dicomIdentity: s.identity,
      assessmentId: null
    }))
}

/** How many ticked disc series the copy doesn't hold in full (jobs would read them from it). */
export function missingFromCopy(wanted: DicomSeriesSummary[], copied: DicomSeriesSummary[]): number {
  // A DICOMDIR may list one series UID more than once: the largest count stands for it.
  const counts = new Map<string, number>()
  for (const s of copied) counts.set(s.seriesUid, Math.max(s.instanceCount, counts.get(s.seriesUid) ?? 0))
  return wanted.filter((s) => (counts.get(s.seriesUid) ?? 0) < s.instanceCount).length
}

export interface DiscCopyApi {
  copyDiscToTemp: (rootPath: string, keepRoots: string[]) => Promise<string | null>
  cancelDiscCopy: (copy?: string) => Promise<void>
  readDicomDir: (rootPath: string) => Promise<DicomDirResult>
}

const STOPPED = Symbol('stopped')

/** `work`, or `STOPPED` as soon as `signal` aborts: a read from a bad disc may never return. */
function orStopped<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T | typeof STOPPED> {
  if (!signal) return work
  return new Promise((resolve, reject) => {
    const onAbort = (): void => resolve(STOPPED)
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
    work
      .then((value) => resolve(signal.aborted ? STOPPED : value), (err) => (signal.aborted ? resolve(STOPPED) : reject(err)))
      .finally(() => signal.removeEventListener('abort', onAbort))
  })
}

const ignore = (): undefined => undefined

/**
 * The source items for the ticked series, copying the disc to this PC first when `copyFrom` names it
 * and any ticked series is on it (guide §17, CR-13). Throws when the copy fails or is incomplete.
 * Null when `signal` stopped the copy: nothing is to be added.
 */
export async function itemsForSelection(
  api: DiscCopyApi,
  o: {
    series: DicomSeriesSummary[]
    selected: ReadonlySet<string>
    hideNames: boolean
    copyFrom: string | null
    keepRoots: string[]
    onCopying?: () => void
    signal?: AbortSignal
  }
): Promise<ConverterSourceItem[] | null> {
  const fromDisc = discSeriesToCopy(o.series, o.selected)
  const from = o.copyFrom
  if (!from || fromDisc.length === 0) return toSourceItems(o.series, o.selected, o.hideNames)
  // F58: stopped before it began -- start no copy.
  if (o.signal?.aborted) return null
  o.onCopying?.()

  const copying = api.copyDiscToTemp(from, o.keepRoots)
  const stopCopy = (): void => void api.cancelDiscCopy().catch(ignore)
  o.signal?.addEventListener('abort', stopCopy, { once: true })
  let copy: string | null | typeof STOPPED
  try {
    copy = await orStopped(copying, o.signal)
  } finally {
    o.signal?.removeEventListener('abort', stopCopy)
  }
  if (copy === STOPPED) {
    // It may have finished just before it was told to stop.
    void copying.then((late) => (late ? api.cancelDiscCopy(late) : undefined)).catch(ignore)
    return null
  }
  if (copy === null) return null

  const finished = copy
  const check = (async (): Promise<void> => {
    const missing = missingFromCopy(fromDisc, (await api.readDicomDir(finished)).series)
    if (missing > 0) throw new Error(`${missing} of the ticked series didn't copy completely`)
  })()
  // Reading the copy pointed the main process's series at it: read the disc again so they point back.
  // The copy goes only after that, so no series is left pointing at removed files.
  const discard = (): void =>
    void check
      .catch(ignore)
      .then(() => api.readDicomDir(from))
      .then(() => api.cancelDiscCopy(finished))
      .catch(ignore)

  try {
    if ((await orStopped(check, o.signal)) === STOPPED) {
      discard()
      return null
    }
  } catch (err) {
    if ((await orStopped(api.readDicomDir(from).catch(ignore), o.signal)) === STOPPED) {
      discard()
      return null
    }
    // F58: an incomplete or unreadable copy is no use to anyone: remove it (the disc was read again above).
    void api.cancelDiscCopy(finished).catch(ignore)
    throw err
  }
  return toSourceItems(o.series, o.selected, o.hideNames, finished)
}
