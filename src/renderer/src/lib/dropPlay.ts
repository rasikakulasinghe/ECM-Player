import type { Recording } from '@shared/types'

// Guide §12 drop to play: how a drop's recordings start playing.

/**
 * What a drop may still do once it has been read (N131): a newer drop takes its place, and nothing starts
 * behind a dialog opened meanwhile.
 */
export function dropEnding(newest: boolean, dialogOpen: boolean): 'overtaken' | 'blocked' | 'go' {
  if (!newest) return 'overtaken'
  return dialogOpen ? 'blocked' : 'go'
}

export type DropPlayStart =
  | { kind: 'none' }
  /** D1: one file opens and loops (Repeat on), no Play-all bar. */
  | { kind: 'loop'; first: Recording }
  /** D2/D3/D5: several play in order with the Play-all bar named `label` (a queue with no playlist). */
  | { kind: 'queue'; first: Recording; queue: { playlistId: null; dropId: number; playlistName: string; items: Recording[]; index: 0 } }

export function dropPlayStart(recordings: readonly Recording[], label: string, dropId: number): DropPlayStart {
  if (recordings.length === 0) return { kind: 'none' }
  const first = recordings[0]
  if (recordings.length === 1) return { kind: 'loop', first }
  return { kind: 'queue', first, queue: { playlistId: null, dropId, playlistName: label, items: [...recordings], index: 0 } }
}
