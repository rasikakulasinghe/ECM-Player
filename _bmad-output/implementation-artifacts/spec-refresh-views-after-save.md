---
title: 'Refresh file list and playlist after a capture or annotation save'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `FileListPanel.tsx` and `PlaylistTree.tsx` never refetch recordings after a save. They render thumbnails as `toFileUrl(thumbPath)` with no cache-busting, so a new capture doesn't appear and an annotated picture re-saved in place keeps its stale thumbnail until the patient tree is reloaded.

**Approach:** Add a store action, `refreshAfterLibrarySave()`, that bumps a `thumbVersion` counter, reloads the patient tree and refreshes the open playlist. Failures are swallowed, since the save itself succeeded. Call it after every successful save in `Stage.tsx`: frame capture, compare-pane capture, combined compare frame and annotated frame. Both views append `?v=${thumbVersion}` to thumbnail URLs, so an overwritten thumbnail at the same path is re-read.

</frozen-after-approval>

## Implementation Notes
- Store: `thumbVersion` + `refreshAfterLibrarySave({ bustThumbs? })` — reloads patients and (if open) the active playlist independently (`Promise.allSettled`, local `console.warn` on failure); bumps `thumbVersion` only for an in-place overwrite (new captures have new paths).
- `Stage.tsx`: one `onLibrarySaved(message, overwroteInPlace)` helper used by all four save paths; Stage's local `imageCacheBust` replaced by the store `thumbVersion` (one mechanism). ComparePanel image, FileListPanel and PlaylistTree thumbnails use it too.
- `lib/fileUrl.ts` `toFileUrl(path, version?)`: appends `?v=` when non-zero and now escapes `?`/`#` in paths; tested (`fileUrl.test.ts`). Suite 8 files / 30 tests.

## Review Triage Log

- BH1 every save re-fetched every thumbnail -- low, patched (bump only on in-place overwrite).
- BH2 Projector/Compare stale after in-place overwrite -- medium; Compare patched, Projector deferred (separate renderer/store).
- BH3 two cache-busting mechanisms -- low, patched (unified on `thumbVersion` + `toFileUrl` version param).
- BH4 one refresh failure skips the other, silently -- low, patched.
- BH5 duplicated success callbacks / indentation -- low, patched (`onLibrarySaved`).
- BH6 no unit test for the store action -- rejected (store needs `window.api` mocking; logic is trivial).
- BH7 library-link failure reported as success -- medium, pre-existing, deferred.
- BH8 `selectedRecording` stale after reload -- low, rejected.
- BH9 `?`/`#` in paths break URLs -- low, patched in `toFileUrl`.
