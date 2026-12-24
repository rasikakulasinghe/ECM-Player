/**
 * Runs one job at a time: a call for a key already running or waiting joins it, a call for another key
 * starts after the jobs before it (CR-47: two library scans must not interleave; N55).
 */
export function createSingleFlight<T>(run: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const jobs = new Map<string, Promise<T>>()
  let last: Promise<unknown> = Promise.resolve()
  return (key) => {
    const known = jobs.get(key)
    if (known) return known
    const result = last.then(() => run(key))
    jobs.set(key, result)
    const done = (): void => void jobs.delete(key)
    last = result.then(done, done)
    return result
  }
}
