// Electron-free: what a failed conversion says on its line (N45). The raw error holds ffmpeg's whole command
// line, or a file's path, and with it a patient's folder name.

const FULL = 'The drive is full.'
const REFUSED = 'ECM Player may not write or read there.'
const GONE = 'A file or folder is no longer there. Check that its drive is connected.'
const FAULTY = 'The drive could not be read or written.'

/** What ffmpeg prints. Whole phrases only: it prints the file's path too, where a short word could match. */
const PRINTED: readonly [RegExp, string][] = [
  [/: no space left on device/i, FULL],
  [/: permission denied/i, REFUSED],
  [/: invalid data found when processing input|moov atom not found|could not find codec parameters/i, 'The source is damaged, incomplete or not a video or picture.'],
  [/: no such file or directory/i, GONE],
  [/: (?:input\/output|i\/o) error/i, FAULTY]
]
const CODES: Record<string, string> = { ENOSPC: FULL, EACCES: REFUSED, EPERM: REFUSED, ENOENT: GONE, EIO: FAULTY }

interface RunError {
  message?: unknown
  stderr?: unknown
  /** Set by `execFile` on every failed run. */
  cmd?: unknown
  /** A system error's name, or a run's exit code. */
  code?: unknown
  killed?: unknown
}

/** A failure's message without paths or command lines. The app's own messages have neither and stay as they are. */
export function converterErrorMessage(err: unknown, fallback = 'Conversion failed.'): string {
  const e: RunError = err && typeof err === 'object' ? err : { message: err }
  const system = typeof e.code === 'string'
  const run = e.cmd !== undefined || e.stderr !== undefined
  const message = typeof e.message === 'string' ? e.message : ''
  if (!system && !run) return message || fallback
  if (run && !system && e.killed) return 'The conversion took too long and was stopped.'
  // Not the message: it repeats the command, where a file's name could match a cause.
  const cause = system ? CODES[String(e.code)] : PRINTED.find(([pattern]) => typeof e.stderr === 'string' && pattern.test(e.stderr))?.[1]
  return cause ?? `${fallback}${e.code !== undefined && e.code !== null ? ` (${String(e.code)})` : ''}`
}
