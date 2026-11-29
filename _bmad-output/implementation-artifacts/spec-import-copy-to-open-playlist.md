---
title: 'Import: Copy files to, view-settings toggle, Open playlist'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §15 asks Import for three things it lacks:
- **Copy files to:** "keep the suggested folder or pick another. Keep this folder after importing; the videos stay there." Import always copies into a fixed `<data folder>/_Imported/<exportId>` with no choice.
- **Apply view settings from the export:** shown, and "off when the export has no view settings".
- **Open playlist:** on the done summary. The done step only offers Done.

**Approach:**
- **Copy files to:** `ImportResolutions` gains `copyTo`, and `runImport` keeps files in `<copyTo>/<exportId>`. The default stays `<data folder>/_Imported/<exportId>` and is shown via a new `import:defaultCopyTo`; `import:selectCopyTo` is a folder picker. The resolve step shows the folder (masked) with **Change…** and the "keep this folder" note.
- **View settings:** exports don't carry view settings yet (the remaining §14 "Your data" work), so the toggle is shown off and disabled with that reason.
- **Open playlist:** `ImportRunResult` gains `playlistIds` (created or merged, in export order). The done step offers **Open playlist**, which goes to the Playlists tab on the first one.

</frozen-after-approval>

## Implementation Notes
- Main: `importDestRoot(exportId, copyTo, packageFolder)` — chosen folder must exist, be writable, and not be the package or inside it; default unchanged. `defaultImportCopyTo()` + `import:defaultCopyTo` / `import:selectCopyTo` IPC/preload. `ImportRunResult.playlistIds` (de-duplicated).
- UI (resolve step): "Copy files to" (masked, incl. tooltip; placeholder while loading) with Change… (disabled while busy, errors shown) and Use default; reset on every open. "Apply view settings from the export" shown off/disabled with an honest reason. Done step: Open playlist ("Open the first playlist" when several).
- Ledger: §14-15 entry narrowed to the Export Contents / Your data / per-playlist-copies work.

## Review Triage Log

- BH1 chosen folder persists between imports -- medium, patched.
- BH2 unmasked tooltip -- low, patched.
- BH3 no way back to the default -- low, patched.
- BH4 no write check -- medium, patched (writability; free space rejected — low).
- BH5 destination inside the package -- low, patched.
- BH6 package record lacks destination -- low, rejected.
- BH7 duplicate playlist ids -- low, patched.
- BH8 Open playlist ambiguous with several -- low, patched (label).
- BH9 blank box while loading / on failure -- low, patched.
- BH10 Change… while busy / unhandled rejection -- low, patched.
- BH11 view-settings note implies a check -- low, patched.
- BH12 deleted folder only errors after starting -- low, rejected (clear error, back to the same step).
- BH13 no tests -- rejected (fs/Electron-bound).
