import { existsSync, readFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import * as dicomParser from 'dicom-parser'
import { resolveReferencedFile } from './dicomRefs'
import type { DicomDirResult, DicomSeriesSummary } from '@shared/types'

// Electron-free reading of a DICOMDIR, so its error texts (CR-11) can be tested.

interface SeriesAccumulator {
  seriesUid: string
  seriesDescription: string
  patientName: string
  patientId: string
  studyDate: string | null
  instanceFiles: string[]
}

/** The DICOMDIR at `rootPath`, or one folder down (some media nest everything under a vendor folder); null if none. */
export async function findDicomDir(rootPath: string): Promise<string | null> {
  const direct = join(rootPath, 'DICOMDIR')
  if (existsSync(direct)) return direct

  try {
    const entries = await readdir(rootPath, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isFile() && entry.name.toUpperCase() === 'DICOMDIR') return join(rootPath, entry.name)
    }
    // One level deep (some media nest everything under a vendor folder).
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const nested = join(rootPath, entry.name, 'DICOMDIR')
      if (existsSync(nested)) return nested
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
    dataSet = dicomParser.parseDicom(new Uint8Array(readFileSync(dicomDirPath)))
  } catch {
    return { series: [], files: new Map(), errors: ['Could not read or parse the DICOMDIR.'] }
  }

  const recordsEl = dataSet.elements['x00041220']
  if (!recordsEl?.items) {
    return { series: [], files: new Map(), errors: ['DICOMDIR has no directory record sequence.'] }
  }

  const seriesList: SeriesAccumulator[] = []
  let currentPatientName = ''
  let currentPatientId = ''
  let currentStudyDate: string | null = null
  let current: SeriesAccumulator | null = null

  for (const item of recordsEl.items) {
    const rec = item.dataSet
    if (!rec) continue
    const recordType = rec.string('x00041430') ?? ''

    if (recordType === 'PATIENT') {
      currentPatientName = (rec.string('x00100010') ?? 'Unknown patient').replace(/\^/g, ' ').trim()
      currentPatientId = rec.string('x00100020') ?? ''
    } else if (recordType === 'STUDY') {
      currentStudyDate = rec.string('x00080020') ?? null
    } else if (recordType === 'SERIES') {
      if (current && current.instanceFiles.length > 0) seriesList.push(current)
      current = {
        seriesUid: rec.string('x0020000e') ?? randomUUID(),
        seriesDescription: rec.string('x0008103e') ?? 'Series',
        patientName: currentPatientName,
        patientId: currentPatientId,
        studyDate: currentStudyDate,
        instanceFiles: []
      }
    } else if (recordType === 'IMAGE' || recordType === 'PRIVATE') {
      if (!current) continue
      const filePath = resolveReferencedFile(folder, rec.string('x00041500'))
      if (filePath) current.instanceFiles.push(filePath)
      else missingFiles++
    }
  }
  if (current && current.instanceFiles.length > 0) seriesList.push(current)

  const series: DicomSeriesSummary[] = seriesList.map((s) => ({
    seriesUid: s.seriesUid,
    seriesDescription: s.seriesDescription,
    patientName: s.patientName,
    patientId: s.patientId,
    studyDate: s.studyDate,
    instanceCount: s.instanceFiles.length,
    rootPath
  }))

  const errors = missingFiles > 0 ? [`${missingFiles} referenced file${missingFiles === 1 ? '' : 's'} could not be found on disk.`] : []
  return { series, errors, files: new Map(seriesList.map((s) => [s.seriesUid, s.instanceFiles])) }
}
