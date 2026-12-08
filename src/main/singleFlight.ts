/**
 * Runs one job at a time: a call for the key already running joins it, a call for another key
 * starts after it (CR-47: two library scans must not interleave).
 */
export function createSingleFlight<T>(run: (key: string) => Promise<T>): (key: string) => Promise<T> {
  let current: { key: string; result: Promise<T> } | null = null
  return (key) => {
    if (current?.key === key) return current.result
    const previous: Promise<unknown> = current ? current.result.catch(() => undefined) : Promise.resolve()
    const job = { key, result: previous.then(() => run(key)) }
    current = job
    const done = (): void => {
      if (current === job) current = null
    }
    job.result.then(done, done)
    return job.result
  }
}
