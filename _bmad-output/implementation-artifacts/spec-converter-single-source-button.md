---
title: 'Converter: one source selection button'
type: 'feature'
created: '2026-12-07'
status: 'done'
baseline_commit: 'afcee5b1fc457c5e1256fe4b95626718b151e4b4'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Converter's Source section has five buttons, its file dialog and folder walk accept different video types, and DICOM is read only through a DICOMDIR.

**Approach:** One "Add source…" button offering "Files…" and "Folder or DICOM CD…". Both accept every video type, pictures and DICOM, with or without a DICOMDIR.

## Boundaries & Constraints

**Always:**
- Video types: avi, mp4, mov, mkv, webm, wmv, mpg, mpeg, m4v, flv, 3gp, ts, mts, m2ts, vob, ogv. Pictures accepted today stay accepted.
- A folder holding both DICOM and ordinary videos: videos are added directly and the series picker opens for the DICOM part.
- Loose DICOM (no DICOMDIR) is grouped by patient and series in the same picker as a CD; nothing DICOM is added without ticking.
- "Copy the disc to this PC first" applies only to DICOMDIR series and is hidden when there are none.
- A picked file already in the library keeps its visit, so its copy still appears in the app as CONVERTED.
- Patient names stay masked when Hide patient names is on; messages about skipped files show counts, not names or paths.
- All main/renderer calls go through `window.api`.

**Never:** Keep no "Patient…" or "Playlist…" buttons. Do not change what the library scans or imports (`mediaTypes.ts`). No new DICOM transfer syntaxes. No network calls.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Videos | Files or folder with wmv/mpg/ts etc. | Added directly | N/A |
| DICOM CD | Folder with DICOMDIR, or the DICOMDIR file picked | Series picker; referenced files not listed twice | Missing files listed as today |
| Loose DICOM | `.dcm` or extensionless files with `DICM` marker | Series picker, instances in instance-number order | Unreadable or non-image DICOM counted as skipped |
| Mixed | DICOM plus videos | Videos added, picker opens | Cancelling picker keeps the videos |
| Nothing usable | No supported file | Toast "No videos, pictures or DICOM found" | N/A |
| Huge folder | Walk cap reached | What was found is used | Toast says the list is incomplete |
| Restart | Interrupted batch with loose series | Resume converts it | Missing files give the job an error |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/Converter/index.tsx` -- Source buttons (~l.291-326); `pickFiles`/`pickFolder`/`pickDicom`/`addFromPatient`/`addFromPlaylist`/`extToKind` go; `addSources` stays; lossless preset tooltip says "add a DICOM CD first".
- `src/renderer/src/components/Converter/DicomPickerModal.tsx` -- reads the DICOMDIR itself from `rootPath`; must take scan results instead. `togglePatient` does nothing for the empty-ID "?" group (common in loose files).
- `src/main/ipc/converter.ts` -- `selectSourceFiles`, `selectSourceFolder`, `selectDicomRoot` to replace; keep `readDicomDir`, `copyDiscToTemp`.
- `src/preload/index.ts` (~l.200), `src/shared/types.ts` (~l.186, ~l.657) -- `ConverterSourceItem`, bindings.
- `src/main/converter.ts` -- `listFolderMedia` (replace); `materializeSource` re-reads only a DICOMDIR after restart; `link` comment mentions Patient/Playlist.
- `src/main/dicom.ts` -- `findDicomDir` (root or one level down), `readDicomDir`, `seriesInstanceFiles` map.
- `src/main/folderWalk.ts` -- `walkFiles` returns `truncated`.
- `src/main/recordings.ts` -- `getRecordingByPath` (case-insensitive on Windows).

## Tasks & Acceptance

**Execution:**
- [x] `src/main/converterSources.ts` (new, Electron-free) and `.test.ts` -- Converter extension sets, `DICM` marker check, grouping of instance headers into ordered series; test the matrix cases that are pure.
- [x] `src/main/dicom.ts` -- read loose instance headers (up to pixel data) into series, skipping non-images and files or series a DICOMDIR already covers; allow registering a series' file list.
- [x] `src/shared/types.ts`, `src/preload/index.ts`, `src/main/ipc/converter.ts` -- replace the three select calls with `selectSources('files' | 'folder')` returning media items, DICOM series, DICOM disc root, skipped count and truncated flag. Add `dicomFiles?: string[]` for loose series.
- [x] `src/main/converter.ts` -- remove `listFolderMedia`; register `dicomFiles` before decoding when the map is empty.
- [x] `src/renderer/src/components/Converter/index.tsx` -- the single button with its two choices, disabled while reading; toasts; remove the dead pickers.
- [x] `src/renderer/src/components/Converter/DicomPickerModal.tsx` -- take scan results as props; copy only disc series; fix the "?" group tick box.
- [x] `resource docs/ECM Player — User Introduction.md` -- update §17 steps (PDF not regenerated).

**Acceptance Criteria:**
- Given the Converter tab, then Source shows exactly one button, offering "Files…" and "Folder or DICOM CD…".
- Given a CD with "Copy the disc to this PC first" ticked, when series are added, then they convert from the copy as before.
- Given the "Files…" dialog, then extensionless DICOM files can be seen and picked.

## Implementation Notes

- 2026-12-07 (planning): the user agreed to subagents for this task's review.
- 2026-12-07 (implementation): done inline, no implementation subagent. Header reading is in `src/main/dicomHeader.ts` (Electron-free, so tested), not `dicom.ts`.
- A loose series' key is derived from its patient, series and file list, so a later pick never replaces an entry already listed.
- Manual checks in the running app not run (native file dialogs).

## Spec Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| B1+E1+O1+O2 later pick replaces a loose series with the same UID | medium | patch | Key was the Series UID and `addSources` overwrites by key; key now derives from the files. |
| B2+E5 picker merges patients sharing an ID | medium | patch | `groupKey` used the ID alone; now ID and name. |
| B3+E2 unindexed files of a disc series dropped uncounted | low | reject | Spec task says to skip series the DICOMDIR covers; needs a stale index to matter and a fix adds branches. |
| B4 unreadable file not counted | medium | patch | `isDicomFile` swallowed read errors; now counted as skipped. |
| B4 unreadable folder does not mark the list incomplete | low | reject | Existing `walkFiles` behaviour; rare. |
| B5+E4 header cap 16 MiB, not 64 | low | patch | Growth factor skipped the cap; direct correction. |
| B6 listing reads 256 KiB per file | low | patch | First read is now 16 KiB. |
| B6 no progress or cancel while reading | low | reject | Needs new UI and IPC. |
| B7 file lists in the persisted queue | low | reject | Written per job state change only; the spec design stores them there. |
| B8 DICOM copy reports the patient folder as unwritable | medium | defer | Message and destination for DICOM predate this change. |
| B9+E7 disc copy includes everything beside the DICOMDIR | low | defer | Copying the whole folder predates this change. |
| B10 copy box stays when only loose series are ticked | low | reject | Matches the intent; the box names the disc only. |
| B11 only one DICOMDIR honoured | low | reject | Other discs are still read as loose files. |
| B12 Escape drops keyboard focus | low | patch | Focus returns to Add source. |
| B13+V1 library visit matching untested | medium | patch | Moved to `attachVisits` and tested. |
| V2+V3+V4 picker mapping, masking and copy choice untested | medium | patch | Moved to `lib/dicomSelection.ts` and tested. |
| E3 instances sharing one SOP UID collapse | medium | patch | Duplicate check now includes the instance number. |
| E6 viewer pictures on a CD are added | low | reject | Intent says pictures and videos are added directly; they can be removed from the list. |
| E8 DICOM without preamble neither listed nor counted | low | reject | Design Notes exclude it; counting all extensionless files would count non-DICOM. |
| E9 loose files registered on every run | low | patch | Now only when unknown, as the task says. |

## Design Notes

The Windows dialog cannot pick files and folders together, hence two choices under one button. The copy root is the folder containing the DICOMDIR, not the chosen folder, so a mixed folder does not copy its videos. Loose series carry their file list in the source item so a restarted batch needs no rescan. DICOM without the 128-byte preamble is not detected.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all pass

**Manual checks:**
- In the running app, add a video folder, a DICOMDIR folder and a loose DICOM file; each converts.
