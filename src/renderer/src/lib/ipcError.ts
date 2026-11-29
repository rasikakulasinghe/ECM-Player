/** Electron wraps main-process errors as "Error invoking remote method 'x': Error: msg" -- keep just "msg". */
export function cleanIpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  return raw.replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, '').trim()
}
