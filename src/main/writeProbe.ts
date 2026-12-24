import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { discardPartial, registerPartial } from './partials'

/** Enough that a full drive refuses it: an empty file fits on one (N44). */
const PROBE = Buffer.alloc(64 * 1024)

/**
 * Whether a file can really be created in `dir` (F30): on Windows `access(W_OK)` only checks the read-only
 * attribute, so a CD or a share without write rights passed it. A test file that can't be deleted at once
 * says nothing against the folder; it goes at the next start (N44).
 */
export function canWriteIn(dir: string, write: (path: string, data: Buffer) => void = writeFileSync): boolean {
  const probe = join(dir, `.ecm-write-test-${randomUUID()}`)
  registerPartial(probe)
  try {
    write(probe, PROBE)
    return true
  } catch {
    return false
  } finally {
    discardPartial(probe)
  }
}
