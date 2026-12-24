// Ctrl+K's file, playlist, note and bookmark matching: each is matched on the text as it is shown, so
// a hidden patient name can neither be seen nor found by typing it (CR-1).

export interface Titled<T> {
  item: T
  title: string
  /** More shown text it is found by. */
  also?: readonly string[]
}

/** Each kind of result with its shown (masked) title. */
export function searchTitles<F extends { recording: { fileName: string } }, P extends { name: string }, N extends { note: string }, B extends { note: string; about: readonly string[] }>(
  data: { files: readonly F[]; playlists: readonly P[]; notes: readonly N[]; bookmarks: readonly B[] },
  mask: (text: string) => string
): { files: Titled<F>[]; playlists: Titled<P>[]; notes: Titled<N>[]; bookmarks: Titled<B>[] } {
  const titled = <T>(items: readonly T[], textOf: (item: T) => string): Titled<T>[] => items.map((item) => ({ item, title: mask(textOf(item)) }))
  return {
    files: titled(data.files, (f) => f.recording.fileName),
    playlists: titled(data.playlists, (p) => p.name),
    notes: titled(data.notes, (n) => n.note),
    // Under its reminder, or what it marks; found by its patient and file as well (N120).
    bookmarks: data.bookmarks.map((b) => {
      const about = b.about.map(mask)
      return { item: b, title: mask(b.note) || about[0] || '', also: about }
    })
  }
}

/** The entries whose shown title contains `query` (already lower-cased). */
export function matchTitles<T>(entries: readonly Titled<T>[], query: string): Titled<T>[] {
  return entries.filter((e) => [e.title, ...(e.also ?? [])].some((text) => text.toLowerCase().includes(query)))
}
