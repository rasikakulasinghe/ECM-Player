const NAMED_FAILURES = 3

/** The one message a restore ends with: what couldn't be put back, by name (the caller masks patient names). */
export function restoreSummary(name: string, failures: readonly string[]): string {
  if (failures.length === 0) return `Restored "${name}".`
  const more = failures.length - NAMED_FAILURES
  const listed = failures.slice(0, NAMED_FAILURES).join('; ') + (more > 0 ? `; and ${more} more` : '')
  return `Restored "${name}" with ${failures.length} issue${failures.length === 1 ? '' : 's'} — ${listed}`
}
