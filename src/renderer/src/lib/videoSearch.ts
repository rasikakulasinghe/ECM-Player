import type { Recording } from '@shared/types'

// Guide §11 "Adding single recordings": the Add videos search, as a pure function so it can be tested.

export interface PatientVideos {
  id: string
  /** As displayed. */
  name: string
  recordings: Recording[]
}

/**
 * Searches `groups` by patient name or ID (the whole patient) or by file name. Everything is matched as
 * shown, so a hidden name can't be found by typing it (N74). File names are masked once, at the first
 * search, not at every key press.
 */
export function videoSearch(groups: PatientVideos[], mask: (text: string) => string): (query: string) => PatientVideos[] {
  let titled: { group: PatientVideos; name: string; titles: string[] }[] | null = null
  return (query) => {
    const q = query.trim().toLowerCase()
    if (!q) return groups
    titled ??= groups.map((group) => ({
      group,
      name: mask(group.name).toLowerCase(),
      titles: group.recordings.map((r) => mask(r.fileName).toLowerCase())
    }))
    return titled.flatMap(({ group, name, titles }) => {
      if (name.includes(q) || group.id.toLowerCase().includes(q)) return [group]
      const recordings = group.recordings.filter((_, i) => titles[i].includes(q))
      return recordings.length > 0 ? [{ ...group, recordings }] : []
    })
  }
}
