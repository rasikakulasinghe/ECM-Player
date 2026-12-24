/** Hidden and system folders (`.git`, `$RECYCLE.BIN`): never scanned, linked, searched, counted or played (F17, N23). */
export function isHiddenFolder(name: string): boolean {
  return name.startsWith('.') || name.startsWith('$')
}
