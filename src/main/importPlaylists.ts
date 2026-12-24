import type { PlaylistConflict } from '@shared/types'
import type { Db } from './dbWrap'
import { mergeExportedItems, type MergeDeps, type MergeItem } from './importDedupe'

// Electron-free: which local playlist each playlist of a package goes into (guide §15, N15).

interface LocalPlaylist {
  id: number
  name: string
}

/**
 * For each playlist of the package, in order, the local playlist it can be merged into, or null: the one an
 * earlier import of this package put it in (`previous`, by place), else a local one of the same name. Each local
 * playlist is offered once, so two playlists of one name never end up in one.
 */
export function mergeTargets(names: readonly string[], locals: readonly LocalPlaylist[], previous: readonly (number | null)[]): (LocalPlaylist | null)[] {
  const targets = names.map((_name, i) => locals.find((l) => l.id === previous[i]) ?? null)
  const used = new Set(targets.flatMap((t) => (t ? [t.id] : [])))
  return targets.map((target, i) => {
    if (target) return target
    const sameName = locals.find((l) => l.name === names[i] && !used.has(l.id)) ?? null
    if (sameName) used.add(sameName.id)
    return sameName
  })
}

const localPlaylists = (db: Db): LocalPlaylist[] => (db.prepare('SELECT id, name FROM playlists ORDER BY id').all() as unknown as LocalPlaylist[]).map((l) => ({ id: Number(l.id), name: l.name }))

/** The questions to ask: one per package playlist that has a local one to merge into. */
export function playlistQuestions(db: Db, names: readonly string[], previous: readonly (number | null)[] = []): PlaylistConflict[] {
  return mergeTargets(names, localPlaylists(db), previous).flatMap((target, index) =>
    target ? [{ index, importedName: names[index], localName: target.name, occurrence: names.slice(0, index + 1).filter((n) => n === names[index]).length }] : []
  )
}

function uniquePlaylistName(db: Db, wanted: string): string {
  const exists = (name: string): boolean => !!db.prepare('SELECT 1 FROM playlists WHERE name = ?').get(name)
  if (!exists(wanted)) return wanted
  let n = 2
  while (exists(`${wanted} (imported ${n})`)) n++
  return `${wanted} (imported ${n})`
}

/**
 * Writes the package's playlists. `choices` is keyed by the playlist's place in the package, never by name:
 * two may share one. Returns where each went, in the same order (null: not in the package). Merge adds only the new items; anything else becomes a new playlist, under a free name.
 */
export function writeImportedPlaylists(
  db: Db,
  names: readonly string[],
  exported: readonly ({ items: MergeItem[] } | null)[],
  choices: Record<string, 'merge' | 'keep-separate'>,
  previous: readonly (number | null)[],
  deps: Omit<MergeDeps, 'merge'> & { create: (name: string) => number }
): { playlistIds: (number | null)[]; created: number } {
  // Taken before the first one is written, so a playlist made here is never merged into.
  const targets = mergeTargets(names, localPlaylists(db), previous)
  let created = 0
  const playlistIds = names.map((name, i) => {
    const playlist = exported[i]
    if (!playlist) return null
    const target = targets[i]
    const merge = target !== null && choices[String(i)] === 'merge'
    const id = merge ? target.id : deps.create(uniquePlaylistName(db, name))
    if (!merge) created++
    mergeExportedItems(db, id, playlist.items, { ...deps, merge })
    return id
  })
  return { playlistIds, created }
}
