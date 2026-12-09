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
