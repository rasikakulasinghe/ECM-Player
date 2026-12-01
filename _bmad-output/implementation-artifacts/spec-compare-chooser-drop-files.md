---
title: 'Compare chooser accepts files dragged from Windows Explorer'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_commit: '908320b05ae864ce09ffadcba673bd1a1c3705a4'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §7 says that for a file not in the app yet you can "drag a file from Windows Explorer onto the window" of the compare chooser. Today the chooser ignores drops. The drop bubbles up to App's handler, which reads `File.path`. Electron 33 removed `File.path`, so that handler gets `undefined` and does nothing. As a result the guide §15 "drag the export folder onto the ECM Player window" Import route is broken too.

**Approach:** Expose Electron's `webUtils.getPathForFile` through `window.api`, so the renderer can turn a dropped `File` into its disk path. Add a `library:addPaths` IPC that runs the dropped paths through the same `importFilesIntoLibrary` that "Browse this PC…" uses. The chooser accepts the drop anywhere on its window, switches to **This PC**, lists the added files with the ON THIS PC label, and selects the first one. App's Import drop switches to the same path helper.

## Boundaries & Constraints

**Always:** Dropped files join the library exactly as picked files do, and stay where they are on disk. The chooser stops the drop from propagating, so a drop on the chooser never opens Import. Only drags that carry files (`dataTransfer.types` includes `Files`) show the drop highlight or are accepted. Skipped files (wrong type, DICOM, unreadable) show in the existing This PC error line, masked like today. The main handler checks its input: an array of absolute path strings. A path that is not a regular file, such as a dropped folder, is reported as skipped ("<name>: drop files, not folders") and never walked.

**Never:** Do not walk dropped folders recursively. Do not add the "add to a patient/playlist?" prompt on close or "Choose folders…" for search; both stay in the ledger. Do not change `importFilesIntoLibrary`'s behaviour, the Browse dialog, or other drop targets (playlist tree, Lists panel). Do not call `ipcRenderer` from the renderer.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| One video dropped | Chooser on Suggested, search typed, drop `C:\x\a.mp4` | Search cleared, section = This PC, `a.mp4` listed with ON THIS PC and selected; preview starts | N/A |
| Several files | Drop `a.mp4`, `b.png` | Both listed first in drop order, ahead of earlier This PC picks (no duplicates); `a.mp4` selected | N/A |
| Mixed with bad | Drop `a.mp4`, `scan.dcm`, folder `D:\visit` | `a.mp4` added and selected; error line names `scan.dcm` (convert first) and `visit` (drop files, not folders) | N/A |
| Already in library | Drop a file the library already has | Existing recording listed under This PC and selected; no new row | N/A |
| Internal drag | Non-file drag (text) over chooser | No highlight; drop ignored | N/A |
| IPC fails | Main throws | Error line shows the cleaned IPC message | Chooser stays open |
| Import drop | Chooser closed, drop export folder on main window | Import dialog opens with that folder | No path → nothing happens |

</frozen-after-approval>

## Code Map

- `src/preload/index.ts` -- `window.api`; add a top-level `getPathForFile(file)` using `webUtils` from `electron`, and `library.addPaths(paths)` invoking `library:addPaths`. The `importFiles` binding is at ~l.73.
- `src/shared/types.ts` -- the `PreloadApi` `library` block is at ~l.500; add `addPaths` and top-level `getPathForFile`.
- `src/main/ipc/library.ts` -- the `library:importFiles` handler is at ~l.221. Add `library:addPaths` next to it: validate the input, `statSync` each path, put non-files and missing paths into `skipped`, pass the rest to `importFilesIntoLibrary`, and merge the skipped lists.
- `src/main/diskImport.ts` -- `importFilesIntoLibrary(paths)`; reuse it unchanged.
- `src/renderer/src/components/CompareChooser.tsx` -- `browsePc` (~l.141) holds the add/merge/pick/error logic. Factor it into a shared `addPcFiles(fetch)` used by Browse and the drop. Put the drop handlers and a `dragOver` highlight on the panel div (~l.185). `pcRecordingIds` drives the ON THIS PC label.
- `src/renderer/src/lib/compareChooser.ts` -- pure helpers; add `mergePcIds(prev, added)` (added first, in order, deduped) and `isFileDrag(types)`.
- `src/renderer/src/App.tsx` -- `onDrop` (~l.125) reads `file.path`; switch it to `window.api.getPathForFile`.

## Tasks & Acceptance

**Execution:**
- [x] `src/renderer/src/lib/compareChooser.ts` -- add `mergePcIds` and `isFileDrag` -- testable merge and filter.
- [x] `src/renderer/src/lib/compareChooser.test.ts` -- test merge order, dedupe (including duplicates within `added`), and `isFileDrag`.
- [x] `src/shared/types.ts`, `src/preload/index.ts`, `src/main/ipc/library.ts` -- add `getPathForFile` and `library.addPaths` end to end, with validation in main.
- [x] `src/renderer/src/components/CompareChooser.tsx` -- add the drop target with a highlight, the shared add logic, a stop on propagation, and the This PC hint text that mentions dragging.
- [x] `src/renderer/src/App.tsx` -- switch the Import drop to `getPathForFile`.

**Acceptance Criteria:**
- Given the compare chooser is open, when the user drags files from Explorer over it, then the window shows a drop highlight that goes away on leave or drop.
- Given the user dropped a file on the chooser, when they press Compare side by side, then compare opens with that file on the right, exactly as for a Browse pick.
- Given the chooser is closed, when the user drops an export folder on the main window, then the Import dialog opens with that folder filled in.

## Implementation Notes

- Subagent implemented all tasks. The backdrop also catches drag events, so a drop just outside the window can't reach Import.
- After implementation, the handler's folder/missing sorting moved into the pure `src/main/droppedPaths.ts` (`isPathList`, `partitionDroppedPaths`, later async `pathKind`) so the matrix's "Mixed with bad" row has a test (`droppedPaths.test.ts`).
- Matrix rows that are UI or IPC glue (the drop switching to This PC, internal drag, IPC failure, the Import drop) can't be unit tested under the pure-logic test policy. Their pure parts (`mergePcIds`, `isFileDrag`, `partitionDroppedPaths`) are tested; the rest is a manual check.

## Spec Change Log

## Review Triage Log

| # | Layer | Finding | Verdict | Route / evidence |
|---|-------|---------|---------|------------------|
| 1 | blind | Backdrop `onDragOver` stops propagation without `preventDefault`, so a file dropped on the backdrop navigates the window to it | high | patch. Root `onDragOver` never runs, nothing cancels dragover, Chromium opens the file, and there is no will-navigate guard in main |
| 2 | blind | Backdrop `onDrop` is dead code | medium | patch. Same root as #1 |
| 3 | blind, edge, vg | `isPathList` doc says non-empty but accepts `[]` | low | patch. Comment-only fix |
| 4 | blind | `statSync` in the main handler can block on slow or offline network paths | medium | patch. Async `stat` from fs/promises |
| 5 | blind | Error line not in drop order | low | reject. Spec sets no order; the folder and unreadable notes listed first are still clear |
| 6 | blind | Drive-root test only checks the suffix | low | patch. Assert the full string |
| 7 | blind, vg | Stat-to-kind mapping and handler composition untested | medium | patch. Move into `pathKind` and test it on a real temp dir |
| 8 | blind, edge | Overlapping drops/Browse race; a late result after reopen leaks into the new session; no busy feedback | medium | patch. `pcBusy` plus an open-generation guard |
| 9 | edge | Late import result replaces a newer user selection | low | reject. Selecting the first dropped file is the specified behaviour (matrix); the busy indicator (#8) makes the wait visible |
| 10 | blind | Drop result isn't announced to screen readers | low | patch. `role="status"` on the error line |
| 11 | edge | Items with no disk path are dropped silently | medium | patch. Report them in the error line |
| 12 | blind | Unknown patient's folder name may show unmasked in the error line | low | reject. Same masking as file names from `importFilesIntoLibrary` today; the user dropped the item themselves |
| 13 | blind | `addPaths` lets the renderer add any absolute path, with no cap | low | reject. The renderer is first-party; IPC sender checks and hardening are tracked in the Electron hardening ledger entry (A-4) |
| 14 | blind | Spec bookkeeping, BUG-REVIEW note, manual checks | false | Handled by step 5 (present/commit); not a code defect |
| 15 | edge | Tests use Windows paths and fail on POSIX | low | reject. Windows-only app with no CI; tests run on Windows |
| 16 | vg | Drag-depth counter and drop wiring not extracted or tested | low | reject. UI glue under the pure-logic test policy; covered by the manual check in Verification |

## Design Notes

`dragenter`/`dragleave` fire for every child element, so track the highlight with an enter/leave depth counter (or clear it on `dragleave` only when `relatedTarget` is outside the panel) to keep it from flickering. Call `preventDefault` in `dragover` only for file drags, so the cursor shows "copy" only when the drop is accepted.

## Verification

**Commands:**
- `npm test` -- expected: all pass, including new compareChooser cases
- `npm run typecheck` -- expected: no errors

**Manual checks (if no CLI):**
- In `npm run dev`, open Compare and drop an .mp4 from Explorer. It is listed under This PC with ON THIS PC and is selected. Drop an export folder on the main window: Import opens.
