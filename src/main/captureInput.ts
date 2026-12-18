// Electron-free checks for what the renderer sends to the capture/save handlers (BUG-REVIEW A-43).

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** Throws unless `frame` is a non-negative whole number (it ends up in a file name). */
export function assertFrame(frame: unknown): asserts frame is number {
  if (typeof frame !== 'number' || !Number.isInteger(frame) || frame < 0) throw new Error('Invalid frame number.')
}

/** Throws unless `pngData` is binary data that starts with the PNG signature. */
export function assertPngData(pngData: unknown): void {
  let bytes: Uint8Array | null = null
  if (pngData instanceof ArrayBuffer) bytes = new Uint8Array(pngData)
  else if (ArrayBuffer.isView(pngData)) bytes = new Uint8Array(pngData.buffer, pngData.byteOffset, pngData.byteLength)
  if (!bytes || bytes.length < PNG_SIGNATURE.length || PNG_SIGNATURE.some((b, i) => bytes![i] !== b)) {
    throw new Error('The picture data is not a PNG image.')
  }
}

/** Throws unless `value` is a study type the app knows (F46). */
export function assertStudyType(value: unknown): asserts value is 'ECHO' | 'CATH' | 'IMG' | null {
  if (value !== null && value !== 'ECHO' && value !== 'CATH' && value !== 'IMG') throw new Error('Invalid study type.')
}

/** Throws unless `value` is a positive whole number, as every row id is (F46). */
export function assertId(value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) throw new Error('Invalid id.')
}

/** Longest note or bookmark text accepted. */
export const MAX_NOTE_LENGTH = 10_000

/** Throws unless `value` is note text (a string of reasonable length) (F46). */
export function assertNoteText(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length > MAX_NOTE_LENGTH) throw new Error('Invalid note text.')
}

/** Throws unless the bookmark is of a patient or a file, with a non-empty reference (F46). */
export function assertMarkInput(kind: unknown, refId: unknown, note: unknown): asserts kind is 'patient' | 'file' {
  if (kind !== 'patient' && kind !== 'file') throw new Error('Invalid bookmark kind.')
  if (typeof refId !== 'string' || !refId.trim()) throw new Error('Invalid bookmark reference.')
  assertNoteText(note)
}
