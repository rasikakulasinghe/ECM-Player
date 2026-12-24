/** A linked-folder result: what was added and what was skipped. */
export interface LinkResult {
  added: number
  skipped: string[]
}

/**
 * An unreadable folder comes back as "0 added" with skips rather than an error (T37): that counts as a
 * failed link, so a new playlist made for it is rolled back. An empty folder (nothing added, nothing
 * skipped) is not a failure.
 */
export function linkFailed(result: LinkResult): boolean {
  return result.added === 0 && result.skipped.length > 0
}
