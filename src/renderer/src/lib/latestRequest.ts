/**
 * Tracks which of several overlapping async requests is the newest, so a late
 * response (or its `finally`) from an older request can't overwrite state that
 * a newer request owns -- e.g. switching A -> B -> A while A is still transcoding.
 */
export interface LatestRequest {
  /** Start a request; returns its token. Every earlier token stops being the latest. */
  begin: () => number
  /** True while no newer request has begun since `token` was issued. */
  isLatest: (token: number) => boolean
}

export function createLatestRequest(): LatestRequest {
  let latest = 0
  return {
    begin: () => ++latest,
    isLatest: (token) => token === latest
  }
}
