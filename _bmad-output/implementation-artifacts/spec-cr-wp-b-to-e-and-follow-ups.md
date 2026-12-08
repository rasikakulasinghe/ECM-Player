---
title: 'CODE-REVIEW-FIXES: WP-B to WP-E (CR-16 to CR-67) and WP-A follow-ups'
type: 'bugfix'
created: '2026-12-07'
status: 'done'
baseline_commit: '25237180aa13090dd462b56b2fb9b1e9bd4c5037'
route: 'dispatch'
review_loop_iteration: 0
context: ['{project-root}/AGENTS.md', '{project-root}/CODE-REVIEW-FIXES.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** CR-16 to CR-67 in `CODE-REVIEW-FIXES.md` and the follow-ups in `deferred-work.md` are still open.

**Approach:** Fix them in four batches (WP-B, WP-C, WP-D, WP-E with follow-ups), each verified and committed before the next. The review file gives each item's defect and fix; the Code Map below overrides it where they differ.

The user chose "Everything" as scope and approved subagents.

## Boundaries & Constraints

**Always:** Follow AGENTS.md (temp-then-rename, transactions, `window.api`, projector preload, patient masking, pure-logic tests). Database changes are additive only.

**Never:** D-1 to D-6, including disc-copy cancel (its follow-up is D-4). Merging or deleting existing duplicate recording rows. A UNIQUE case-insensitive index (it would stop startup on existing duplicates). Component or Electron tests.

</frozen-after-approval>

## Code Map

Paths are under `src/`; `R/` is `renderer/src/`, `C/` is `renderer/src/components/`. Review line numbers are as of `81c7c8b`.

Corrections to the review:
- CR-18: needs its own depth flag; `truncated` is also the stop condition.
- CR-19: `ensurePlayable`, `main/ffmpeg.ts:138`. Transcode any codec Chromium can't play. HEVC: the renderer checks decoder support and passes it with the preview request (projector preload too).
- CR-28: Stage fullscreen/canvas errors are not IPC; leave them. Also `FileListPanel.tsx:191`.
- CR-32: mostly false; a simple busy ref is enough.
- CR-33: `onEnded` `queueNext`/`queueRandom` also need the check. Keep a pending flag and advance once unblocked.
- CR-35: `outputStem` needs `isDicom`.
- CR-36: the suggested loop never ends. Test each candidate before reserving it, ignoring the job's own name.
- CR-41: these dialogs don't use `useModalDialog`; copying its press-started-on-backdrop check is enough.
- CR-42: no-op move only in Stage `endTextDrag` (`useSideDrawing.ts` guards it). Drop zero-size shapes, incl. one-point pen, in both.
- CR-43: still allow saving an annotated picture with everything erased; laser strokes don't count.
- CR-45: close compare.
- CR-46: fix in `shownRecordingId` (`R/lib/projectorMirror.ts`); a null id in `main.tsx` would render the full App.
- CR-47: no schema change: skip the probe when the row's `thumb_path === thumbCachePath(file)` and the file exists (key covers path, size, mtime). Async listing needs an in-flight guard on `library:scan`; `findPatientFolders` tests change.
- CR-48: new `library:thumbnailsRepaired` event; renderer must not miss it if sent before it subscribes; batch the UPDATEs.
- CR-49: `CREATE INDEX IF NOT EXISTS` at the END of `migrateSchema` (rebuilds drop indexes); index `parent_group_id` alone too.
- CR-50: non-unique NOCASE index; scan looks up `getRecordingByPath` before inserting.
- CR-51: async tree loads can resolve out of order; use `R/lib/latestRequest.ts`.
- CR-52: reuse `R/state/restorePlaylist.ts` with non-refreshing actions; one summary toast naming the failures.
- CR-53: `decodeSeries` (`main/dicom.ts:199`); both frame loops are synchronous, so they must yield for cancel to work. `-progress pipe:1` read from `.child.stdout`; the stall watchdog (5 minutes, job fails) has its own AbortController.
- CR-55: `activateOnKey` must also stop propagation (Stage ignores `defaultPrevented`) and require `e.target === e.currentTarget`.
- CR-56/67: key-aware: checkbox/radio keep Space (radio arrows too), range keeps arrows. Duck-type instead of `instanceof HTMLElement`.
- CR-57: live region stays mounted. CR-58: Restore label needs a maximize-state call, main window only.
- CR-59: pass the raw string; inject `existsSync`. CR-60: test with directory junctions. CR-62: `main/projectorHeader.ts` exists; test only the renderer's hide fallback and stale-header guard, under another name.

## Tasks & Acceptance

**Execution:**

Batch 1, WP-B:
- [x] `C/SearchEverything.tsx`, `C/SidePanel/{Lists,Search}.tsx`, `C/FileListPanel.tsx`, `C/Playlists/*`, `C/{ResumeDialog,SidePanel/VideoNotes}.tsx` -- CR-16, 17, 30, 31, 39, 40, 41
- [x] `main/{folderWalk,ffmpeg,import,dbFile,converter,converterName,converterStop}.ts`, `main/ipc/{library,videoNotes,settings}.ts` -- CR-18, 19, 22-27, 35-38
- [x] `C/Import`, `C/Converter`, `R/state`, `R/App.tsx`, dialogs -- CR-21, 28, 29, 32, 34
- [x] `C/Stage.tsx`, `R/ProjectorWindow.tsx`, `R/lib/*`, `shared/types.ts` -- CR-20, 33, 42-46

Batch 2, WP-C:
- [x] `main/{scan,dbSchema,index,thumbRepair}.ts`, `main/ipc/{library,playlists}.ts`, `main/{dicom,import}.ts` -- CR-47 to 51
- [x] `R/state/*`, `main/{ffmpegExec,converter,dicom}.ts` -- CR-52, 53

Batch 3, WP-D:
- [x] `R/lib/` (`isTypingTarget`, shared `activateOnKey`), rows, toast, progress bars, icon buttons -- CR-54 to 58

Batch 4, WP-E and follow-ups:
- [x] New pure modules with tests -- CR-59 to 67
- [x] `C/Import`, `C/Converter/DicomPickerModal.tsx`, `R/lib/dicomSelection.ts`, `shared/{types,patientMask}.ts` -- mask incoming names (see Design Notes)
- [x] `vitest.ffmpeg.config.ts`, `package.json` script `check:ffmpeg`, a check file -- run bundled ffmpeg on known DICOM pixels, intermediate and final stages
- [x] `main/ffmpegExec.ts` -- pad odd-sized DICOM frames to even for H.264
- [x] `main/index.ts` plus pure `allowPermission`, DICOM error-text tests -- the checks that are testable
- [x] `AGENTS.md` -- correct the projector note
- [x] `CODE-REVIEW-FIXES.md`, `deferred-work.md` -- tick items with shas, note corrections, remove closed follow-ups

**Acceptance Criteria:**
- Given any item CR-16 to CR-67, when its failing scenario in the review file is repeated, then the defect does not occur.
- Given a database from the current version, when the app starts, then it opens with the new indexes and no row is changed or removed.
- Given an unchanged library, when rescanned, then no known file with a thumbnail is probed.
- Given thumbnails need repair, then the window appears without waiting.
- Given an odd-sized uncompressed DICOM series, when converted to H.264, then it succeeds with no source pixel lost.
- Given a DICOM or package patient not in the library, when Hide patient names is on (even if turned on after adding), then that name does not show in the picker, Import dialog or Converter rows.

## Implementation Notes

- The `AGENTS.md` projector note was corrected by the orchestrating session. It sits inside the managed `bmad:context` block, so a context refresh may rewrite it.
- JPEG series are padded too, in 4:4:4, because `pad` on 4:2:0 input rounds an odd width down.
- Black padding shares 4:2:0 colour with the last column or row, so a colour series loses saturation there; brightness is kept.
- `readDicomDir` parsing moved to `main/dicomDir.ts` so its error texts could be tested.
- The ffmpeg check allows more error beside the padding than inside the picture.

## Spec Change Log

## Review Triage Log

Layers: VG = verification gap, BH = blind hunter, EC = edge case.

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| VG1 rescan upsert untested | medium | patch | Filed evidence: no test imports `scan.ts`. |
| VG2 encode cancel/stall wiring untested | medium | patch | Filed evidence: no test imports `ffmpeg.ts`. |
| VG3 codec transcode use untested | medium | patch | Filed evidence: only `needsTranscode` is asserted. |
| VG4 reserved-name rename untested | medium | patch | Filed evidence: the loop is a closure in `convertJob`. |
| VG5 `check:ffmpeg` runs nowhere | medium | patch | Filed evidence: only the script line names it. |
| VG6 blocked picture advance lost under Repeat | medium | patch | `dwellApplies` has no repeat input; `advanceStillWanted` drops on repeat. |
| VG7 thumbnail repair leaves stale metadata | medium | patch | `repairMissingThumbnails` stores the new key's path without probing; the rescan skip trusts it. |
| BH1 Space after a click reloads the row | high | patch | `activateOnKey` stops propagation, so Stage never gets Space; rows had no key handler before. |
| BH2 same as VG6 | medium | patch | Same code. |
| BH3 raw series description in label | medium | patch | `toSourceItems` masks only the title in `label`, which `outputStem` uses. |
| BH4 placeholder filter leaves real names | medium | patch | Words are filtered one by one in `incomingPatients`. |
| BH5 error toasts unmasked | medium | patch | `showToast` stores the message as-is and `App.tsx` renders it. |
| BH6 projector ignores playback speed | low | defer | Real, but only Stage sets `playbackRate`; the main mirror had the gap before this change. |
| BH7 folder name shown during package check | medium | patch | The mask learns names only from `verifyResult`. |
| BH8 same as VG5 | medium | patch | Same script. |
| BH9 HEVC checked for one profile | maybe-false (medium) | defer | Needs a Main10 or range-extension file on a Main-only decoder. |
| BH10 thumbnail-less videos reprobed | low | reject | Meets the criterion as written; fixing it needs a schema change. |
| BH11 case-insensitive fix only in scan | low | reject | Other inserts follow a case-blind lookup or write new files; a case-variant duplicate is unlikely. |
| EC1 same as BH1 | high | patch | Same code. |
| EC2 P acts behind a dialog | medium | patch | `isTypingTarget` now lets `p` through from a checkbox, and the P handler has no modal check. |
| EC3 Rescan joins a running scan | false | reject | Both Rescan buttons are disabled while `scanning`; another root queues. |
| EC4 failed set-aside of damaged `.tmp` stops startup | low | reject | Needs a damaged `.tmp`, no main file and a failing rename; the main file's set-aside behaves the same. |
| EC5 sleep trips the stall timer | maybe-false (medium) | defer | Needs a sleep over 5 minutes during a conversion; no `powerMonitor` handling exists. |
| EC6 same as BH9 | maybe-false (medium) | defer | Same check. |
| EC7 older tree load discarded when newer fails | low | reject | `getPatientTree` failing is rare and the fix adds state. |
| EC8 restore hides partly skipped folder | low | patch | The action throws only when nothing was added. |
| EC9 same as BH4 | medium | patch | Same code. |
| EC10 queue saved earlier has no masked label | low | reject | Only a batch interrupted before the upgrade; shown as it was before. |
| EC11 same as BH7 | medium | patch | Same code. |

## Design Notes

- Incoming names: dialogs extend the mask list while open, skipping placeholders such as "Anonymous", with a neutral label (never a DICOM ID). Converter items carry a masked label beside the real one, so no extra names are stored.
- Odd sizes: padding adds a black edge row or column; cropping would lose pixels. Lossless output is not padded.
- Screen masking call sites stay without automated checks; that follow-up remains recorded.

## Verification

**Commands:**
- `npm test` -- all pass
- `npm run typecheck` -- no errors
- `npm run build` -- succeeds
- `npm run check:ffmpeg` -- all pass
