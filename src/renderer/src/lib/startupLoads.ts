import { cleanIpcError } from './ipcError'

/**
 * The startup loads, in order (A-65, T39): each one runs even when an earlier one failed, and the
 * failures come back as "what: why" lines for one message.
 */
export async function runStartupLoads(steps: readonly (readonly [string, () => Promise<unknown>])[]): Promise<string[]> {
  const failures: string[] = []
  for (const [what, load] of steps) {
    try {
      await load()
    } catch (err) {
      failures.push(`${what}: ${cleanIpcError(err) || 'failed'}`)
    }
  }
  return failures
}
