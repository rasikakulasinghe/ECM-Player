---
title: 'Tell the user when a save succeeded but its library bookkeeping did not'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `src/main/ipc/library.ts`'s save handlers swallow bookkeeping failures after writing the file, so the renderer reports full success:
- `saveCapture`/`saveCompareFrame` swallow `insertCaptureRecording` failures, so the capture never appears in the list.
- The in-place annotated re-save swallows `updateAnnotationShapes` failures, so `shapes_json` goes stale and the pending-edits marker stays on.
- A first-time annotation swallows `createAnnotation`/base failures, so the picture silently can't be re-edited.

**Approach:** Introduce a shared `SaveResult { path, warning? }` type for all three IPC calls. Each swallowed failure now returns the saved path plus a plain-language warning: "Saved, but it could not be added to the library", "…the drawings could not be recorded for re-editing", or "…it cannot be re-edited later". `Stage.tsx`'s `onLibrarySaved` appends the warning to the success toast. Saves never fail because of bookkeeping.

</frozen-after-approval>

## Implementation Notes
- Reworked after review: `SaveResult { path, warnings?: SaveWarning[] }` with codes `'not-in-library' | 'not-re-editable' | 'shapes-not-recorded'` (shared types; preload casts updated; ProjectorSyncPayload doc comment restored). Handlers collect every applicable warning (an unlinked first-time annotation reports both not-in-library and not-re-editable), log the swallowed error locally (`console.error`, never sent anywhere), and unlink a base that no row will reference.
- Renderer: `SAVE_WARNING_TEXT` maps codes to copy; warnings show as "<Saved…> — <reasons>." for 8 s (`showToast` gained an optional duration). On `shapes-not-recorded`, Stage does not reload the (stale) annotation, so the just-drawn shapes stay in memory and the pending marker stays on until a successful save.

## Review Triage Log

- BH1 preload casts not updated -- low, patched.
- BH2 doc comment displaced from ProjectorSyncPayload -- low, patched.
- BH3 "Saved … Saved, but" repetition -- low, patched (codes → reason copy).
- BH4 2.5 s toast too short for warnings -- medium, patched (8 s).
- BH5 reloading stale shapes after shapes-not-recorded drops new drawings on next edit -- medium, patched.
- BH6 only the first failure reported; thumbnail failure silent -- low, patched for multiple warnings; thumbnail staleness rejected (cosmetic).
- BH7 free-text warning, no codes -- low, patched.
- BH8 duplicated strings -- low, patched (codes).
- BH9 swallowed errors not logged -- low, patched (local console only).
- BH10 stale comments -- low, patched.
- BH11 orphaned base on failure paths -- low, patched (best-effort unlink; startup sweep as backstop).
- BH12 no tests -- rejected (Electron-bound handlers).
- BH13 long single-line returns -- low, patched.
