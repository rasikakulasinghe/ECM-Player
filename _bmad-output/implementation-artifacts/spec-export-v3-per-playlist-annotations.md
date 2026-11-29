---
title: 'Export v3: self-contained playlist folders and annotations'
type: 'feature'
created: '2026-11-30'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §14 asks for two things the package doesn't do:
- "A file in two playlists is copied into each playlist's folder, so every folder is complete on its own." Today a file is copied once into a shared `media/<patient>/` tree.
- "3 · Your data" should include **annotations** (pictures saved with drawings). Today none are exported, so on the other computer those pictures can't be re-edited.

Tags and per-recording view settings don't exist in the app yet, so they stay out.

**Approach:** Package format v3.
- **Export:**
  - Files go under `media/<playlist>/<patient>/<kind>/<id>_<file>`, with each playlist copied separately and same-named playlists given "(2)".
  - A new manifest map, `mediaPatients`, gives each media file's patient folder, so Import no longer parses the path.
  - Notes and bookmarks are written for every copy, since each copy is its own recording after import.
  - With the new **Annotations** switch (default on), `annotations.json` lists each copy's `shapesJson` and points at a copied `annotations/<id>.png` base, which is checksummed.
- **Import:** reads `mediaPatients`, falling back to the v2 path layout. It skips `annotations/` paths in the media loop, and recreates annotations with a fresh base in userData via `createAnnotation`.
- **UI:** the Export dialog's package preview shows the new layout.

</frozen-after-approval>

## Implementation Notes
- Export: per-playlist `media/<playlist>/<patient>/<kind>/…` copies (playlist folders de-duplicated case-insensitively; `slug` now makes dot-only, trailing-dot/space, control-char and reserved Windows names safe); `mediaPatients` maps each file to its exported patient id; notes/bookmarks/annotations written per copy; `annotations.json` + checksummed `annotations/<id>.png` bases (counted in files/bytes; missing bases reported in summary.txt; folder created only when needed); manifestVersion 3 with `includes*` flags.
- Import: refuses manifests newer than v3; matches patients by `mediaPatients` id, falling back to the v2 path layout; annotation bases excluded from the media loop and progress; annotations recreated only when listed+checksummed, hash-verified, path `annotations/<name>.png`, and shapes parse to a valid array; `ImportRunResult.annotations` shown in the summary.
- Export dialog: Annotations switch and updated package preview. Ledger narrowed to tags/view settings (features that don't exist yet).

## Review Triage Log

- BH1 case-only playlist name collision -- medium, patched.
- BH2 `..`/reserved playlist names escape or break -- medium, patched.
- BH3 mediaPatients by label, not id -- medium, patched.
- BH4 no manifestVersion check -- medium, patched.
- BH5 bases not counted -- low, patched.
- BH6 annotations not reported on import -- low, patched.
- BH7 shapes not validated / doc comment -- low, patched.
- BH8 bases unverified, weak path check -- low, patched.
- BH9 annotation text vs Hide patient names -- rejected (text is burned into the exported picture anyway).
- BH10 missing base unreported / empty folder -- low, patched.
- BH11 progress counts bases -- low, patched.
- BH12 preview incomplete -- low, patched.
- BH13 Windows path length -- low, rejected.
- BH14 no v3/v2 tests -- rejected (fs/DB-bound).
