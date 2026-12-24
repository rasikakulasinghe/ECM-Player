/**
 * The window was asked to close: first the unsaved drawings, then the files borrowed for compare (ND9), then it
 * closes. Each question may be answered much later, or never.
 */
export function runCloseRequest(deps: {
  /** Returns true when it asks; `proceed` then runs on the answer. */
  askDrawings: ((proceed: () => void) => boolean) | null
  askBorrowed: (proceed: () => void) => void
  close: () => void
}): void {
  const next = (): void => deps.askBorrowed(deps.close)
  if (deps.askDrawings?.(next)) return
  next()
}
