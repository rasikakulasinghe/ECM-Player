---
title: 'Playlists Manager: grouped Add videos, disk browse, linked-folder preview'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Several Playlists Manager behaviours from guide §11 are missing:
- **Add videos:** it is a flat list. It has no ▸ to open a patient, no "tick a patient to take all of theirs", no greying-out of recordings already in the playlist, and no **Browse files on disk…** for files the app doesn't know yet.
- **+ Linked folder…:** it links immediately, without showing what the folder holds.
- **Folder preview:** it reports one combined media count instead of videos, pictures and patients.

**Approach:**
- **`AddVideosModal.tsx`:** rewritten on `useModalDialog`. Recordings are grouped by patient, with ▸ to open a patient and a tri-state patient checkbox that ticks all their addable recordings. Search matches patient name/ID (whole patient) or title. Recordings already anywhere in the playlist are greyed and labelled. Partial-failure reporting is kept. A **Browse files on disk…** button calls the new `library:importFiles`.
- **`library:importFiles` (main):** a native multi-select picker backed by a new `src/main/diskImport.ts`. Files stay where they are and join the library: an existing visit is reused for its folder, otherwise the file goes under an "Unassigned imports" patient with one visit per source folder. DICOM files are reported as needing the Converter, since they can't be played directly. The picked files are then added to the playlist.
- **Folder preview:** `previewFolder` adds `videoCount`/`pictureCount`/`patientCount`, the last from the nearest patient-style folder name (shared `parseName`, now exported from scan.ts). The dialog says "Found N videos, M pictures and P patients", and its add button reads `Add to "<playlist>"`.
- **Manager "+ Linked folder…":** opens that preview dialog instead of linking immediately.

</frozen-after-approval>

## Implementation Notes
- `AddVideosModal.tsx` rewritten on `useModalDialog`: patient groups with named ▸ toggles and tri-state "tick all of theirs"; search by patient name/ID or title; recordings already in the playlist greyed ("Already in playlist"), with a visible notice if the playlist couldn't be read. **Browse files on disk…** → `library:importFiles` (picker filter built from `VIDEO_EXT`/`IMAGE_EXT` + dcm), then re-reads the playlist before adding (no duplicates on retry), reports already-present and skipped files.
- `src/main/diskImport.ts`: files stay in place; a file's folder reuses its library visit, else a new visit under the patient its folder name describes (same `parseName` convention as the scan, incl. date), else "Unassigned imports". Linked-folder-only rows (no visit) get attached. DICOM/unknown types and unreadable files are reported in plain words.
- `previewFolder` → `videoCount`/`pictureCount`/`patientCount`; dialog says "Found N videos, M pictures and P patients" and "Add to "<playlist>"". Manager "+ Linked folder…" opens the preview (with error handling) instead of linking immediately.

## Review Triage Log

- BH1 picker extensions vs classify() mismatch -- medium, patched.
- BH2 Browse retry could duplicate -- medium, patched (re-read playlist).
- BH3 already-present picks vanish silently -- low, patched.
- BH4 linked-folder rows never join a patient -- medium, patched.
- BH5 import ignores patient/date naming convention -- medium, patched (folder name); per-file captured_at rejected (minor).
- BH6 probe failure wording -- low, patched.
- BH7 synthetic patient handling / rescan wipe -- rejected: scans never prune; display as a normal patient is acceptable.
- BH8 extension-less labelled DICOM -- low, patched.
- BH9 many DB persists per import -- low, rejected.
- BH10 getTree failure swallowed -- low, patched (notice).
- BH11 unnamed ▸ buttons -- low, patched; forced-open while searching kept.
- BH12 unused code -- low, patched (`mediaCount` kept: gates the commit buttons).
- BH13 linked-folder handler without error handling -- low, patched.
- BH14 no tests -- rejected (fs/DB-bound).
