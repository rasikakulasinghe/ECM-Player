import { exportMasker, type NamedPatient } from '@shared/patientMask'
import { safeNameSegment } from '@shared/fileNameSlug'

/**
 * Names written into an export package (guide §14). With "Hide patient names"
 * on, nothing on disk may carry a real name or patient ID (A-11, V-11, E-40):
 * media files get neutral names built from the anonymised label, and every
 * playlist/group/folder name passes through the export masker. With names
 * shown, everything is exactly as before.
 */
export interface ExportNamer {
  /** A playlist, group or linked-folder name (also used for folders and summary.txt). */
  text(name: string): string
  /** The file name a copied recording gets. */
  mediaFileName(recording: { id: number; fileName: string; kind: string }, patientLabel: string): string
  /**
   * The playlist names written to the package, in order. Masking can make two names equal
   * ("Bonaka review", "Jane review" -> "Patient review"); those get " (2)", " (3)"… so Import
   * doesn't fold them together.
   */
  playlistNames(names: readonly string[]): string[]
  /** A recording's playlist JSON `name`: its original file name, or (names hidden) its copy's neutral name. */
  recordingItemName(fileName: string, mediaPath: string): string
  /** A group/linked-folder playlist JSON `name` (null stays null). */
  itemName(name: string | null): string | null
  /** A group/linked-folder line in summary.txt. */
  summaryLabel(kind: string, name: string | null): string
}

export function createExportNamer(hidePatientNames: boolean, libraryPatients: readonly NamedPatient[]): ExportNamer {
  const text = hidePatientNames ? exportMasker(libraryPatients) : (name: string): string => name
  return {
    text,
    mediaFileName: (recording, patientLabel) =>
      hidePatientNames
        ? `${recording.id}_${slug(patientLabel)}_${neutralKind(recording.kind)}${safeExtension(recording.fileName)}`
        : `${recording.id}_${slug(recording.fileName)}`,
    playlistNames: (names) => {
      const out: string[] = []
      for (const original of names) {
        const base = text(original)
        let name = base
        for (let n = 2; hidePatientNames && out.includes(name); n++) name = `${base} (${n})`
        out.push(name)
      }
      return out
    },
    recordingItemName: (fileName, mediaPath) => (hidePatientNames ? mediaPath.slice(mediaPath.lastIndexOf('/') + 1) : fileName),
    itemName: (name) => (name == null ? name : text(name)),
    summaryLabel: (kind, name) => (name != null ? text(name) : kind === 'group' ? 'Group' : 'Folder')
  }
}

/** Windows-safe file/folder name (no separators, reserved names or trailing dots/spaces). */
export function slug(name: string): string {
  return safeNameSegment(name, { fallback: 'untitled' })
}

function neutralKind(kind: string): string {
  return kind === 'video' || kind === 'image' ? kind : 'file'
}

/** The original extension when it is a plain one (".mp4"), else none -- never free text. */
function safeExtension(fileName: string): string {
  const match = /\.([A-Za-z0-9]{1,10})$/.exec(fileName)
  return match ? `.${match[1]}` : ''
}

export interface PatientIdentity {
  id: string
  name: string
  folderName: string
}

export interface PatientLabeler {
  /** The identity a patient goes out under; the same patient always gets the same one. `null` = files with no patient. */
  label(patient: { id: string; name: string } | null): PatientIdentity
  /** The name a patient already got in this export, or undefined if none of their files went out. */
  nameOf(patientId: string): string | undefined
  /** Every patient that went out, in order, with the id and name they went out under. */
  exported(): { realId: string; id: string; name: string }[]
}

/**
 * Who each patient is in an export (V-14). With names hidden they become P01/"Patient 01", P02/"Patient 02"…
 * in order of first use, and neither the real name nor the real id appears in the id, name or folder name.
 */
export function createPatientLabeler(hidePatientNames: boolean): PatientLabeler {
  const labels = new Map<string, string>()
  const names = new Map<string, string>()
  let next = 1
  return {
    label(patient) {
      if (!patient) return { id: 'unlinked', name: 'Unlinked files', folderName: 'Unlinked files' }
      if (!labels.has(patient.id)) {
        const ordinal = String(next).padStart(2, '0')
        labels.set(patient.id, `P${ordinal}`)
        names.set(patient.id, hidePatientNames ? `Patient ${ordinal}` : patient.name)
        next++
      }
      const label = labels.get(patient.id)!
      return { id: hidePatientNames ? label : patient.id, name: names.get(patient.id)!, folderName: hidePatientNames ? label : patient.name }
    },
    nameOf: (patientId) => names.get(patientId),
    exported: () => Array.from(labels.keys()).map((realId) => ({ realId, id: hidePatientNames ? labels.get(realId)! : realId, name: names.get(realId) ?? '' }))
  }
}

/** The longest full path Windows tools (Explorer, the other computer) handle without long-path support. */
export const MAX_EXPORT_PATH = 259

/**
 * The longest path the export would write (F31): `<destination>\<folder> (nn).part\media\<playlist>
 * (nn)\<patient>\<kind>\<file>`, allowing for the " (n)" a taken name gets and the ".part" suffix
 * while it is written.
 */
export function longestExportPath(destinationFolder: string, folderName: string, playlistFolders: readonly string[], files: readonly { patientFolder: string; kind: string; fileName: string }[]): number {
  const SUFFIX = ' (99)'.length
  const root = destinationFolder.replace(/[\\/]+$/, '').length + 1 + folderName.length + SUFFIX + '.part'.length
  const playlist = Math.max(0, ...playlistFolders.map((f) => f.length + SUFFIX))
  const file = Math.max(0, ...files.map((f) => f.patientFolder.length + 1 + f.kind.length + 1 + f.fileName.length))
  return root + '\\media\\'.length + playlist + 1 + file
}

/**
 * One package folder per playlist, from its (already masked) name (T14): two names that differ only in
 * letter case are the same folder on Windows, so a later one gets " (2)", " (3)"...
 */
export function playlistFolderNames(names: readonly string[]): string[] {
  const folders: string[] = []
  for (const name of names) {
    const base = slug(name)
    let folderName = base
    for (let n = 2; folders.some((x) => x.toLowerCase() === folderName.toLowerCase()); n++) folderName = `${base} (${n})`
    folders.push(folderName)
  }
  return folders
}
