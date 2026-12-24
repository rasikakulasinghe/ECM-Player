import { access, readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import * as dicomParser from 'dicom-parser'
import { byInstanceNumber, instanceNumberOf } from './dicomHeader'
import { identityOf } from './dicomIdentity'
import { createRefResolver } from './dicomRefs'
import { personName, textOf } from './dicomText'
import { pathKey } from './pathKey'
import type { DicomDirResult, DicomIdentity, DicomSeriesSummary } from '@shared/types'

// Electron-free reading of a DICOMDIR, so its error texts (CR-11) can be tested.

interface DirInstance {
  path: string
  instanceNumber: number | null
}

export interface SeriesAccumulator {
  seriesUid: string
  seriesDescription: string
  patientName: string
  patientId: string
  studyDate: string | null
  identity: DicomIdentity
  /** In the directory's own order. */
  instances: DirInstance[]
  /** The DICOMDIR's own references (Referenced File ID): the same on the disc and on a copy of it. */
  refs: string[]
}

const sha1 = (value: unknown): string => createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 16)

/**
 * Each series' key (F23). A missing Series UID gets one derived from what the DICOMDIR says about it, so
 * reading the disc again finds the same series and a saved job still resolves. A UID that two patients
 * share (a faulty anonymiser) is told apart by the patient, so neither replaces the other.
 */
export function seriesKeys(list: readonly Pick<SeriesAccumulator, 'seriesUid' | 'patientId' | 'patientName' | 'studyDate' | 'seriesDescription' | 'refs'>[]): string[] {
  const patientsByUid = new Map<string, Set<string>>()
  for (const s of list) {
    if (!s.seriesUid) continue
    const set = patientsByUid.get(s.seriesUid) ?? new Set<string>()
    set.add(JSON.stringify([s.patientId, s.patientName]))
    patientsByUid.set(s.seriesUid, set)
  }
  return list.map((s) => {
    if (!s.seriesUid) return `dicomdir-${sha1([s.patientId, s.patientName, s.studyDate, s.seriesDescription, s.refs])}`
    return patientsByUid.get(s.seriesUid)!.size > 1 ? `${s.seriesUid}#${sha1([s.patientId, s.patientName])}` : s.seriesUid
  })
}

/**
 * Joins the records of a series that the directory lists more than once (N36), then puts each series'
 * files in instance order (N32), each file once. Ties and files without a number keep the directory's
 * order, the latter last. The keys come first: they are made from the references in directory order, so
 * jobs saved earlier still find their series.
 */
export function mergeSeries(list: readonly SeriesAccumulator[]): { key: string; series: SeriesAccumulator; files: string[] }[] {
  const keys = seriesKeys(list)
  const merged = new Map<string, SeriesAccumulator>()
  list.forEach((s, i) => {
    const first = merged.get(keys[i])
    merged.set(keys[i], first ? { ...first, instances: [...first.instances, ...s.instances] } : s)
  })
  return [...merged].map(([key, series]) => {
    const files = new Map<string, string>()
    for (const { path } of [...series.instances].sort(byInstanceNumber)) if (!files.has(pathKey(path))) files.set(pathKey(path), path)
    return { key, series, files: [...files.values()] }
  })
}

const isThere = (path: string): Promise<boolean> => access(path).then(() => true, () => false)

/** The DICOMDIR at `rootPath`, or one folder down (some media nest everything under a vendor folder); null if none. */
export async function findDicomDir(rootPath: string): Promise<string | null> {
  const direct = join(rootPath, 'DICOMDIR')
  if (await isThere(direct)) return direct

  try {
    const entries = await readdir(rootPath, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isFile() && entry.name.toUpperCase() === 'DICOMDIR') return join(rootPath, entry.name)
    }
    // One level deep (some media nest everything under a vendor folder).
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const nested = join(rootPath, entry.name, 'DICOMDIR')
      if (await isThere(nested)) return nested
    }
  } catch {
    return null
  }
  return null
}

export type ParsedDicomDir = DicomDirResult & {
  /** Each series' instance files, in order. */
  files: Map<string, string[]>
}

/**
 * Parses a DICOMDIR's flat directory-record sequence into series. Directory
 * records are walked in file order and grouped by the PATIENT/STUDY/SERIES/
 * IMAGE record-type transitions -- which matches every real-world DICOMDIR
 * this was tested against (burned media always writes records in
 * hierarchical order), rather than resolving the standard's NEXT/CHILD byte
 * offsets, which would need byte-exact offset arithmetic this pure
 * record-order walk avoids depending on.
 */
export async function parseDicomDir(rootPath: string): Promise<ParsedDicomDir> {
  const dicomDirPath = await findDicomDir(rootPath)
  if (!dicomDirPath) {
    // CR-11: no path or series description in any error text -- they can carry the patient's name.
    return { series: [], files: new Map(), errors: ['No DICOMDIR found. Point this at a folder, drive, or disc that contains one.'] }
  }

  const folder = dirname(dicomDirPath)
  let missingFiles = 0
  let dataSet: dicomParser.DataSet
  try {
    dataSet = dicomParser.parseDicom(new Uint8Array(await readFile(dicomDirPath)))
  } catch {
    return { series: [], files: new Map(), errors: ['Could not read or parse the DICOMDIR.'] }
  }

  const recordsEl = dataSet.elements['x00041220']
  if (!recordsEl?.items) {
    return { series: [], files: new Map(), errors: ['DICOMDIR has no directory record sequence.'] }
  }

  const resolveReferencedFile = createRefResolver(folder)
  const seriesList: SeriesAccumulator[] = []
  let currentPatientName = ''
  // As the record says it, blank when it doesn't.
  let currentIdentity = { patientId: '', patientName: '' }
  let currentPatientId = ''
  let currentStudyDate: string | null = null
  let current: SeriesAccumulator | null = null

  for (const item of recordsEl.items) {
    const rec = item.dataSet
    if (!rec) continue
    const recordType = rec.string('x00041430') ?? ''

    if (recordType === 'PATIENT') {
      currentPatientName = personName(rec) ?? 'Unknown patient'
      currentIdentity = identityOf(rec)
      currentPatientId = textOf(rec, 'x00100020') ?? ''
      // A study date belongs to its own patient's studies (F23).
      currentStudyDate = null
    } else if (recordType === 'STUDY') {
      currentStudyDate = rec.string('x00080020') ?? null
    } else if (recordType === 'SERIES') {
      if (current && current.instances.length > 0) seriesList.push(current)
      current = {
        seriesUid: rec.string('x0020000e') ?? '',
        seriesDescription: textOf(rec, 'x0008103e') ?? 'Series',
        patientName: currentPatientName,
        patientId: currentPatientId,
        studyDate: currentStudyDate,
        identity: { ...currentIdentity, seriesUid: identityOf(rec).seriesUid },
        instances: [],
        refs: []
      }
    } else if (recordType === 'IMAGE' || recordType === 'PRIVATE') {
      if (!current) continue
      const ref = rec.string('x00041500')
      const filePath = await resolveReferencedFile(ref)
      if (filePath) {
        current.instances.push({ path: filePath, instanceNumber: instanceNumberOf(rec) })
        current.refs.push(ref ?? '')
      } else missingFiles++
    }
  }
  if (current && current.instances.length > 0) seriesList.push(current)

  const merged = mergeSeries(seriesList)
  const series: DicomSeriesSummary[] = merged.map(({ key, series: s, files }) => ({
    seriesUid: key,
    seriesDescription: s.seriesDescription,
    patientName: s.patientName,
    patientId: s.patientId,
    studyDate: s.studyDate,
    instanceCount: files.length,
    identity: s.identity,
    rootPath
  }))

  const errors = missingFiles > 0 ? [`${missingFiles} referenced file${missingFiles === 1 ? '' : 's'} could not be found on disk.`] : []
  return { series, errors, files: new Map(merged.map((m) => [m.key, m.files])) }
}
