import { promises as fsp } from 'node:fs'
import { extname } from 'node:path'
import { fileSlug } from '@shared/converterNames'
import { renameWithRetry } from './renameRetry'

/**
 * The name a finished copy is renamed to: the one the job reserved, unless a file has appeared there,
 * else the first of `nextName()` with no file and not reserved by another job (E-72, CR-36). `inUse`
 * holds lower-cased reserved paths, the job's own among them.
 */
export function finalOutputName(
  reserved: string,
  nextName: () => string,
  exists: (path: string) => boolean,
  inUse: ReadonlySet<string>
): string {
  const own = reserved.toLowerCase()
  let candidate = reserved
  while (exists(candidate) || (candidate.toLowerCase() !== own && inUse.has(candidate.toLowerCase()))) candidate = nextName()
  return candidate
}

/**
 * The output file stem (before any `_2`, `_3`… and the extension) for a
 * converter job. With "De-identify copies" on, the source name -- a file name
 * such as `05996_26_BONAKA_…` or a DICOM label `<patient> — <series>` -- is
 * never used: the stem is `converted_<first 8 of the job id>` (A-25).
 */
export function outputStem(label: string, jobId: string, deIdentify: boolean, isDicom: boolean): string {
  if (deIdentify) return `converted_${jobId.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) || 'file'}`
  // Only a file name has an extension to drop, and only at its end: "LV 2.5" is a series description (CR-35).
  return fileSlug(isDicom ? label : label.slice(0, label.length - extname(label).length))
}

/**
 * Gives the finished copy at `from` its name: `pick()` names a free one. The name is looked at again before
 * every try, as `renameWithRetry` can wait half a second for a scanner, and on Windows a rename replaces a
 * file that another program put there meanwhile. Returns the name it got.
 */
export async function renameToFreeName(
  from: string,
  pick: () => string,
  exists: (path: string) => boolean,
  rename: (from: string, to: string) => void | Promise<void> = fsp.rename,
  sleep?: (ms: number) => Promise<void>
): Promise<string> {
  for (;;) {
    const to = pick()
    let taken = false
    try {
      await renameWithRetry(
        from,
        to,
        (a, b) => {
          taken = exists(b)
          if (taken) throw Object.assign(new Error('The name is taken.'), { code: 'EEXIST' })
          return rename(a, b)
        },
        sleep
      )
      return to
    } catch (err) {
      if (!taken) throw err
    }
  }
}
