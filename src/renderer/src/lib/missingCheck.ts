/** The recordings on either side of the player: a check for missing files never removes their rows. */
export function openIds(left: { id: number } | null, right: { id: number } | null): number[] {
  return [left, right].flatMap((r) => (r ? [r.id] : []))
}

/**
 * One check for missing files. When what is open changes while it runs, it asks again with the new list, so a
 * recording just opened is not removed; an overtaken answer, or its failure (N118), doesn't count.
 */
export async function checkWhileOpen<T extends { changed: boolean }>(deps: {
  open: () => number[]
  check: (openIds: number[]) => Promise<T>
  onOpenChanged: (changed: () => void) => () => void
}): Promise<T> {
  const ask = (): Promise<T> => {
    const answer = deps.check(deps.open())
    // Awaited below; this only stops an overtaken one counting as unhandled.
    answer.catch(() => undefined)
    return answer
  }
  let request = ask()
  const unsubscribe = deps.onOpenChanged(() => {
    request = ask()
  })
  try {
    let changed = false
    for (;;) {
      const current = request
      try {
        const result = await current
        changed = changed || result.changed
        if (current === request) return { ...result, changed }
      } catch (err) {
        if (current === request) throw err
      }
    }
  } finally {
    unsubscribe()
  }
}
