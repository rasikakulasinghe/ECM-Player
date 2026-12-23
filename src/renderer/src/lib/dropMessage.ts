import { folderLabel } from './patientSearch'

// Guide §12 / §15: the one toast after a drop on the main window. Shown through `showToast`, which
// masks patient names while Hide patient names is on.

export interface DropOutcome {
  playing: number
  skipped: readonly string[]
  sourcesAdded: readonly string[]
  sourceRefusals: readonly string[]
  /** Dropped items the app got no path for (not files on disk). */
  pathless: number
}

/** The toast text, or null when there is nothing to say (everything dropped plays). */
export function dropMessage(o: DropOutcome): string | null {
  const parts: string[] = []
  if (o.sourcesAdded.length) parts.push(`Added to Sources: ${o.sourcesAdded.map(folderLabel).join(', ')}.`)
  for (const refusal of o.sourceRefusals) parts.push(refusal)
  const skipped = [...o.skipped, ...(o.pathless ? [`${o.pathless} item${o.pathless === 1 ? '' : 's'}: not a file on disk`] : [])]
  if (o.playing === 0 && o.sourcesAdded.length === 0 && o.sourceRefusals.length === 0) {
    parts.push(skipped.length ? `Nothing that was dropped could be played: ${skipped.join('; ')}.` : 'Nothing that was dropped could be played.')
  } else if (skipped.length) {
    parts.push(`Skipped ${skipped.length}: ${skipped.join('; ')}.`)
  }
  return parts.length ? parts.join(' ') : null
}
