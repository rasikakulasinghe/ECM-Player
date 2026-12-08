/**
 * Whether `path` is a copy the converter itself produced. Only those may be opened or revealed, so a
 * request can never hand `shell.openPath` an arbitrary file.
 */
export function isConverterOutput(jobs: readonly { outputPath?: string | null }[], path: unknown): path is string {
  if (typeof path !== 'string' || !path) return false
  const wanted = path.toLowerCase()
  return jobs.some((j) => !!j.outputPath && j.outputPath.toLowerCase() === wanted)
}
