---
title: 'Images-folder setting and read-only fallback for saved pictures'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §5 makes two promises for pictures, and neither is implemented:
- "If you prefer all pictures in the patient's images folder, turn that on in Settings › General."
- "Recordings on a CD always save into the images folder, because a CD cannot be written to."

The only related setting, `alwaysSaveCaptures`, is dead and mislabeled ("save without asking"). Every save writes unconditionally next to the source.

**Approach:** Decision (user, 2026-11-29): the images folder is `<visit folder>/images`. The library has no patient-level folder; each root subfolder is one visit.
- **Setting:** replace `alwaysSaveCaptures` with `saveCapturesToImagesFolder` (key `save_captures_to_images_folder`, default off, so the guide's default stays next to the video). It gets a correctly worded Settings › General row.
- **Save path:** in `src/main/ipc/library.ts`, a shared `writeNewPicture(recording, suffix, data)` is used by all four new-picture writes (capture, compare, first-time annotations). It picks the preferred folder (beside the video, or `<visit>/images` when the setting is on). On an unwritable result (EACCES/EPERM/EROFS/ENOENT) it falls back to `<visit>/images`, then `<data folder>/images`. Rows are inserted at save time (AD-8) and rescans never prune, so pictures in `images` subfolders stay tracked even though the scan doesn't descend into them.

</frozen-after-approval>

## Implementation Notes
- Setting `saveCapturesToImagesFolder` (`save_captures_to_images_folder`, default off) replaces the dead `alwaysSaveCaptures`; Settings › General row reworded to match behaviour.
- `writeNewPicture` (library.ts) used by capture, compare, and both first-time annotation writes; folder order from the pure, tested `pictureFolderCandidates` (`src/main/pictureFolders.ts`): preferred → `<visit>/images` → `<data folder>/images` → `<app data>/images`. Falls back on EACCES/EPERM/EROFS/ENOENT/ENOSPC/EBUSY or no free filename; creates a fallback folder only if its parent exists (never recreates a moved visit folder); deletes a partially written file; a fallback adds the `saved-elsewhere` warning (toast names the folder).
- Scan now also reads `<visit>/images`, and no longer lists the root `images` folder as skipped.
- Out of scope: in-place re-save of an existing annotated picture (must overwrite that exact file).

## Review Triage Log

- BH1 recursive mkdir could recreate a deleted visit folder -- medium, patched.
- BH2 pictures in `<visit>/images` invisible to rescans -- medium, patched (scan reads it).
- BH3 root `images` listed as skipped; no last resort -- low, patched (excluded; app-data fallback).
- BH4 fallback not reported -- medium, patched (`saved-elsewhere`).
- BH5 partial file left after failed write -- low, patched.
- BH6 incomplete fallback codes -- low, patched.
- BH7 Settings text inaccurate -- low, patched.
- BH8 in-place re-save has no fallback -- rejected (out of scope; same-file overwrite).
- BH9 unused locals / stray blank line -- low, patched.
- BH10 old setting key left in DB -- low, rejected (inert).
- BH11 no tests -- patched (candidate ordering).
