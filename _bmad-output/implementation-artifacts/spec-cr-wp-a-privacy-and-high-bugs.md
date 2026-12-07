---
title: 'CODE-REVIEW-FIXES: WP-A privacy (CR-1 to CR-11) and High bugs (CR-12 to CR-15)'
type: 'bugfix'
created: '2026-12-07'
status: 'done'
baseline_commit: '37a3b198a06d0d7ddd4da29a30c649a806aa06b9'
route: 'dispatch'
review_loop_iteration: 0
context: ['{project-root}/AGENTS.md', '{project-root}/CODE-REVIEW-FIXES.md']
---

<frozen-after-approval>

## Intent

Fix CR-1 to CR-15 from `CODE-REVIEW-FIXES.md`. Other work packages are in `deferred-work.md`.
The user approved using subagents for this run.

Decisions:
- CR-9: with Hide patient names on, a one-word name of any length is masked as a whole word.
- CR-14: replace the broken JPEG-LS option with a truly lossless MKV copy built from the DICOM pixels (not a DICOM file; label it accordingly).
- Keep the full spec (CR-1 to CR-15), accepting it is slightly over the size guideline.

</frozen-after-approval>

## Code Map

All paths are under `src/`; `C/` is `renderer/src/components/`.

- `C/SearchEverything.tsx:108-176` -- file and playlist titles and matching use raw names; store `patients` are already masked
- `C/Converter/index.tsx:518,563` -- job label and message unmasked; `usePatientMask` already at `:53`
- `C/Playlists/ExportModal.tsx:258,380,431` -- destination paths and preview names; `exportMask` exists near `:135`
- `C/Import/index.tsx:194,218,276,284` -- folder, bad-file path, imported ID
- `C/SettingsModal.tsx:416-474` -- recent export/import folder text, title, chip label
- `main/dicom.ts` `readDicomDir` -- error texts carry `rootPath` and series description
- `preload/projector.ts`, `renderer/src/ProjectorWindow.tsx:79-140` -- projector loads the whole patient tree
- `main/ipc/projector.ts` -- `fromMain` guards; `main/index.ts` -- app startup
- `shared/patientMask.ts:49,156` -- one-word rule; `exportMasker` masks the joined path
- `renderer/src/App.tsx:123` -- `?` handled before `isTypingTarget` (`:154`)
- `C/Converter/DicomPickerModal.tsx:52-82` -- copy is read, then originals are added
- `main/ipc/converter.ts:31-44,151` -- `removeIdleDiscCopies` keeps only copies that queued jobs read
- `main/converterSources.ts:165-181` `restoreSeries` -- rereads `dicomRoot` after a restart
- `main/converter.ts:147,262`, `main/ffmpeg.ts:190,241-298`, `main/ffmpegExec.ts:101`, `main/cacheWrite.ts:236` -- lossless format; DICOM is first encoded to H.264 CRF 18 yuv420p
- `C/SidePanel/Bookmarks.tsx:66-88` -- lookup loop for missing recordings

## Tasks & Acceptance

**Execution:**
- [x] `C/SearchEverything.tsx` -- mask file and playlist titles and match the masked text -- CR-1
- [x] `C/Converter/index.tsx` -- mask `sourceLabel` and `message` -- CR-2, CR-11
- [x] `C/Playlists/ExportModal.tsx` -- mask destination paths; preview names use `exportMask` when hiding -- CR-3
- [x] `C/Import/index.tsx` -- `mask()` the folder, bad-file paths and IDs -- CR-4
- [x] `C/SettingsModal.tsx` -- mask folders; chip label falls back to the whole path -- CR-5
- [x] `main/dicom.ts` -- generic error texts with no path or series description -- CR-11
- [x] `shared/types.ts`, `preload/projector.ts`, `preload/index.ts`, `main/ipc/projector.ts`, `ProjectorWindow.tsx`, new pure header builder with test -- `headerFor(recordingId, hideNames)` replaces `getPatientTree`; typed `ProjectorApi` with `satisfies` -- CR-6, CR-7
- [x] `main/index.ts`, `renderer/index.html` -- permission handler that allows only `fullscreen`; remove the stale CSP TODO -- CR-8
- [x] `shared/patientMask.ts` and test -- mask one-word names of any length as whole words, update the comment; mask export paths per segment -- CR-9, CR-10
- [x] `renderer/src/App.tsx` -- ignore `?` in typing targets; Ctrl+H unchanged -- CR-12
- [x] `C/Converter/DicomPickerModal.tsx`, `C/Converter/index.tsx`, `renderer/src/lib/dicomSelection.ts` and test, `shared/types.ts`, `main/converterSources.ts` and test, `main/ipc/converter.ts` -- convert from the copy; disable the header close button while copying -- CR-13
- [x] `main/dicom.ts`, `main/ffmpeg.ts`, `main/ffmpegExec.ts` and test, `main/cacheWrite.ts`, `main/converter.ts`, `main/converterStop.ts`, `shared/types.ts`, `C/Converter/index.tsx` -- format `lossless-mkv`, label "Lossless archive (MKV)" -- CR-14
- [x] `resource docs/ECM Player — User Introduction.md` §17 -- describe the lossless MKV copy
- [x] `C/SidePanel/Bookmarks.tsx` -- look each missing id up once -- CR-15
- [x] `CODE-REVIEW-FIXES.md` -- tick fixed items and note the CR-8 and CR-14 corrections

**Acceptance Criteria:**
- Given Hide patient names is on, when search, Converter, Export, Import or Settings shows a name or path, then no library patient name appears, and searching a real name finds nothing.
- Given the setting is toggled while the projector is open, then its header never shows a real name while hiding is on.
- Given a text field has focus, when `?` is typed, then it is entered.
- Given "Copy the disc to this PC first", when series are added, then jobs read the copy.
- Given a second disc is copied, then copies still in the source list are kept.
- Given a restart removed the copy, when the batch is resumed with the disc in the drive, then it converts from the disc.
- Given a DICOM series and Lossless archive, then the copy is an `.mkv` whose decoded frames equal the source pixels (after the MONOCHROME1 inversion and bit-depth scaling the viewer already applies).
- Given a saved batch with the old `dicom-jpegls` format, when restored, then it runs as `lossless-mkv`.
- Given a bookmark whose recording is gone, then it is looked up once.

## Implementation Notes

- `dicomPixels.ts` (not in the task list) had to change: `lutyuv` converts `gray16le` to YUV, so 10/12-bit frames came out white in the existing H.264 path as well; `lut` clips at 65280. `geq` with nearest interpolation is exact.
- Export and Import also mask their error and progress texts, which carry file names and paths.
- CR-13: the picker also rejects a copy holding fewer instances of a series than the disc lists; `restoreSeries` rereads the copy when the series map points elsewhere.
- Verified on synthetic data: decoded pixels equal for 8/10/12/16-bit gray (MONOCHROME1 and 2), RGB and JPEG series; a CDP smoke test of the built app covered search, `?`, permissions, projector header and a lossless job.

## Review Triage Log

| Finding (reviewer) | Verdict | Route | Evidence |
|---|---|---|---|
| BH: rejected incomplete copy still converted | high | patch | readDicomDir(copy) repoints the series map; restoreSeries rereads only when empty |
| BH, EC, VG: restoreSeries falls back on unrelated missing files | low | reject | needs a rescan plus a missing file elsewhere; only reads the disc instead; fix needs a new item field |
| EC: partly lost copy with no disc converts short | low | reject | needs outside deletion inside the temp copy; fix adds a guard and field |
| EC: duplicate series UID fails the copy check | low | patch | Map keeps the last count; one-line correction |
| BH: no cancel for disc copy | medium | defer | pre-existing, D-4 |
| BH: copies pile up, rejected copy stays | low | reject | kept copies are the spec design; removed at quit |
| BH, VG, EC: note and bookmark text unmasked in search | medium | patch | filters raw n.note and m.note; acceptance criterion says real names find nothing |
| BH: one-letter name masks drive letters | low | reject | the frozen CR-9 decision is any length |
| BH, EC: new patients not masked in Import and picker | medium | defer | mask knows library patients only, pre-existing |
| BH: mask(importedId) leaves bare ID | false | reject | the app mask shows IDs by design (Patient #id) |
| BH, VG: copyError unmasked | medium | patch | raw filesystem error rendered |
| BH: CR-6 sender checks and full Recording | low | reject | optional in CR-6; header and tree removal done |
| BH: CR-7 covers one file; AGENTS.md note | low | defer | agent-context edit |
| BH, EC: bookmark lookup failure cached | low | patch | forget the id on rejection |
| BH: header blank after failed headerFor | low | reject | needs a main-process read error; retry adds complexity |
| BH: no permission check handler | low | reject | CR-8 asks for the request handler, which covers camera and microphone |
| BH: disabled Scale slider unreachable, no hint | low | reject | slider is hidden under the lossless preset; harmless |
| VG: lossless wiring untested | medium | patch | gap filed with demonstration |
| VG: CR-13 call site untested | medium | patch | gap filed with demonstration |
| VG: kept disc copies untested | medium | patch | gap filed with demonstration |
| VG: bookmark lookup rule untested | low | patch | gap filed with demonstration |
| VG: headerFor handler untested | medium | patch | gap filed with demonstration |
| VG: masked search matching untested | medium | patch | gap filed with demonstration |
| VG: "?" guard untested | low | patch | gap filed with demonstration |
| VG: no ffmpeg round trip | medium | defer | outside pure-logic tests |
| VG: screen masking and permission unchecked | low | defer | no component or Electron tests |

## Design Notes

- Real paths stay unmasked in data used to open, convert or export.
- CR-6: the projector shows a header only if it was fetched for the current hide setting. No sender checks on read calls.
- CR-8: a production CSP already exists in `electron.vite.config.ts` (A-16); do not add another.
- CR-13: items built from a copy keep the original root as a fallback for `restoreSeries`; `copyDiscToTemp` takes the roots still in the source list so they are not removed.

- CR-14: uncompressed series encode with FFV1 (`rgb24` as `bgr0`); JPEG series stream-copy their frames. The final step stream-copies, so scale and quality do not apply and are disabled. DICOM sources only; "Same as input" stays H.264. The encoder probe checks `ffv1`.

## Verification

**Commands:**
- `npm test` -- expected: all pass
- `npm run typecheck` -- expected: no errors
- `npm run build` -- expected: succeeds
