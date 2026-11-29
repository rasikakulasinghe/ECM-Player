---
title: 'Hide patient names everywhere in the app'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** User guide §13: with Settings › General › "Hide patient names" on, names become "Patient #" plus the ID everywhere in the app, and folder names that contain a patient's name are hidden too ("echo" or "images" stay). Today the toggle only pre-checks the Export and Converter de-identify boxes; nothing is masked.

**Approach:** Add a pure, tested `lib/patientMask.ts`:
- `maskedPatientName(id)`
- `segmentHasName`: verbatim ignoring case/spacing/punctuation, or all name words; too-short names never match
- `maskText`: per path segment, keeping separators
- `maskPatientNames`

The store keeps `rawPatients` and exposes `patients` masked while the setting is on, re-deriving on load and on every settings update. Every view that reads `patients` (file list, title, search, bookmarks, lists, converter, add-videos) is covered at the source. Real paths and names in data used to open, convert or export files are never altered.

A `usePatientMask()`/`maskForDisplay()` helper masks displayed paths and folder names: save toasts, linked-folder names in playlists, New-from-folder, Relink, Converter output paths and Settings' imported folders. The Projector, a separate renderer, reads the setting itself. The DICOM picker masks DICOM patient names. File names themselves are not masked; the guide names only patient names and folders.

</frozen-after-approval>

## Implementation Notes
- `lib/patientMask.ts` (tested, 9 cases): fails closed — full name in either order, ignoring case/accents/spacing/punctuation, or any distinctive name word (4+ letters, whole word; one-word names whole-word only, so "Ann" ≠ "Annotations"). `maskText` replaces only the matched span per path segment (keeps dates/suffixes/extensions; falls back to the whole segment if accent folding shifts offsets).
- Store: `rawPatients` + masked `patients`, re-derived in `loadPatients`, `loadSettings`, `updateSettings`.
- Display masking (`<Masked text>` component — live; `maskForDisplay()` for strings/attributes; `usePatientMask()` hook): file names in file list, playlist tree, Add videos, Resume, Search Everything, side Search, Video notes, Compare, Stage header; paths in save toasts, linked-folder names/meta/tooltips, New-from-folder, Relink (dead path + candidates), Converter sources/destination/output, Settings root + imported packages.
- Projector follows the setting live (`hidePatientNames` in the sync payload) and masks its header name and file name. DICOM picker numbers patients ("Patient 1…") instead of showing DICOM IDs (usually MRNs).

## Review Triage Log

- BH1 "Patient #<id>" shows an ID export treats as identifying -- rejected: guide §13 specifies "Patient #" and the ID in-app; Export keeps its own switch.
- BH2 single-word names substring-match ordinary folders -- medium, patched.
- BH3 surname-only / partial names not hidden -- medium, patched (distinctive single words).
- BH4 several path displays unmasked -- medium, patched.
- BH5 file names never masked -- medium, patched.
- BH6 projector ignores live toggles; file name unmasked -- medium, patched.
- BH7 DICOM picker exposed MRN-style IDs -- medium, patched (ordinals).
- BH8 `rawPatients` in global state invites leaks -- low, rejected (documented on the field).
- BH9 whole-segment replacement loses context -- low, patched (span replacement).
- BH10 missing tests (accents, UNC, empty name) -- patched for the pure helper; store/hook tests rejected (window.api-bound).
