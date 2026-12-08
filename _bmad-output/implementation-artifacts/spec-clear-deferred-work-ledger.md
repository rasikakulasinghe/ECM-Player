---
title: 'Clear the deferred-work ledger'
type: 'bugfix'
created: '2026-12-08'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: 'ba1567e25c53fa84d2cfc68346cc53b49649a4f2'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The ten entries in `deferred-work.md` are open: a disc copy cannot be cancelled, the projector ignores playback speed, some HEVC files may play black, PC sleep may fail a conversion, on-screen name masking has no check, and the installed app has packaging gaps.

**Approach:** Fix all ten in one change. The two unverified ones (HEVC, sleep) are fixed defensively.

## Boundaries & Constraints

**Always:**
- Follow AGENTS.md (`window.api`, sender checks, projector preload, masking, pure-logic tests, Electron-free modules for tested logic).
- While a disc copy runs, ✕ and backdrop stay blocked; the footer Cancel becomes "Stop copying". Stopping keeps the picker open with ticks intact and shows no error.
- Stopping must respond at once, even when a disc read is hung; the partial copy is removed when that read returns (else at quit or startup).
- Playback speed applies to both compare sides, on the main window and the projector.
- Exe version details come from electron-builder's `appInfo` (product name, author, version, copyright).

**Never:** Do not change `signAndEditExecutable: false`. No new runtime dependency. No component or Electron tests. No other CODE-REVIEW-FIXES D items. No change to the proxy or DICOM encode timeouts.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Copy progress | Disc copy running | Picker shows percent of bytes copied | N/A |
| Stop copy | "Stop copying" pressed, including during the completeness check | No sources added, partial removed, series still read from the disc | N/A |
| Quit while copying | Window closed | "Work is still running" prompt; quitting aborts the copy | Leftovers removed at startup |
| Speed | Speed 0.5×, projector open, compare open | All four videos run at 0.5× | N/A |
| HEVC Main 10 | Machine decodes Main only | Transcoded to the H.264 proxy | N/A |
| HEVC Rext | Any machine | Transcoded | N/A |
| Sleep | PC sleeps over 5 min mid-conversion | Job continues after waking | A real stall still fails after 5 awake minutes |

</frozen-after-approval>

## Code Map

- `src/main/ipc/converter.ts:144-166` -- `converter:copyDiscToTemp` uses un-abortable `cp`; startup `rm` is fire-and-forget; `copiesInProgress`, `removeDiscCopies`
- `src/main/cacheWrite.ts` `copyOrDiscard`; `src/main/ipc/export.ts:19` `isTransferActive`; `src/main/index.ts:146` `isWorkRunning`, `:280` `before-quit`
- `src/renderer/src/lib/dicomSelection.ts:80-113` `itemsForSelection` (tested); `components/Converter/DicomPickerModal.tsx`
- `src/shared/types.ts` -- `PreloadApi` (converter, playback), `ProjectorSyncPayload`
- `components/Stage.tsx:1785` `buildSync`, `:1818` sync effect deps, `:2152` the only `playbackRate` setter
- `components/ComparePanel.tsx:325` `getMirror` (right video, no rate set); `lib/compareRules.ts` `planLinkedFollow`
- `ProjectorWindow.tsx:135,291` mirror effects; `lib/projectorMirror.ts` `stillPayload`, `frozenPayload`, `awayPayload`
- `lib/hevcSupport.ts`; `src/main/playableSource.ts` `needsTranscode`/`playsAsIs`; `src/main/ffmpeg.ts:71-190` `probe`, `videoCodec` cache, `ensurePlayable`; `ipc/playback.ts`; both preloads
- `src/main/ffmpegProgress.ts:59` `createStallWatchdog` (one `setTimeout`), used by `watchedRun.ts`
- `lib/usePatientMask.ts`, `components/Masked.tsx` -- the masking wrappers
- `build/afterPack.cjs` -- icon only; `resedit@1.7.2` is hoisted from electron-builder

## Tasks & Acceptance

**Execution:**
- [x] `src/main/discCopy.ts` + test -- abortable recursive copy with byte progress; rejects at once on abort, exposes when cleanup is safe
- [x] `src/main/ipc/converter.ts`, `src/main/index.ts` -- use it; add `converter:cancelDiscCopy` and progress events (main window only); result `null` when cancelled; await the startup sweep; count a copy as running work; abort before quit cleanup
- [x] `src/shared/types.ts`, `src/preload/index.ts`, `lib/dicomSelection.ts` + test, `DicomPickerModal.tsx` -- cancel and progress wiring per the matrix
- [x] `src/shared/types.ts`, `Stage.tsx`, `ComparePanel.tsx`, `ProjectorWindow.tsx`, `lib/projectorMirror.ts` + test -- carry speed in the sync payload; set `playbackRate` on every video, again after a source loads; resync when the setting changes
- [x] `lib/hevcSupport.ts`, `src/shared/types.ts`, both preloads, `ipc/playback.ts`, `ffmpeg.ts`, `playableSource.ts` + test -- report Main and Main 10 support separately; decide by probed profile; unknown profile counts as Main
- [x] `src/main/ffmpegProgress.ts` + test -- count idle interval ticks instead of one long timeout, so slept time is not counted
- [x] `src/main/maskingCallSites.test.ts` -- parse renderer `.tsx` with the TypeScript API; fail when a path or file-name value reaches JSX text, `title`, `aria-label`, `alt` or `placeholder` without `Masked` or a mask call; explicit allowlist with a reason each; fix any real leak it finds
- [x] `build/afterPack.cjs` -- also write version-info strings
- [x] `package.json`, `package-lock.json` -- add `resedit@^1.7.2` to `devDependencies`
- [x] `src/main/index.ts` -- `app.setAppUserModelId('com.ecmplayer.app')`
- [x] `AGENTS.md` -- pitfall: the app icon and exe details depend on `build/afterPack.cjs`
- [x] `deferred-work.md`, `CODE-REVIEW-FIXES.md` -- remove the fixed entries; mark D-4 fixed

**Acceptance Criteria:**
- Given an unmasked `{r.fileName}` added to a component, when `npm test` runs, then it fails naming the file and line.
- Given `npm run dist:dir`, when the built exe's properties are read, then product is "ECM Player", company is the package author, and the icon is unchanged.

## Implementation Notes

- `deferred-work.md` held nine entries, not ten; all nine are fixed and removed.
- `converter:cancelDiscCopy` takes an optional finished-copy path, to remove a copy stopped during the completeness check.
- `copyOrDiscard` (and its tests) had no other caller and was removed.
- Quit waits up to 3 s for a stopped copy to release its files.
- The masking check judges values by name; a value passed on under a neutral prop name is not followed. One allowlist entry (projector header, masked in main).
- The Build and Deploy Guide was updated, as it said the exe details stay Electron's.
- D-4 is marked FIXED without a sha: add it when committing.

## Spec Change Log

## Review Triage Log

Layers: BH = blind hunter, EC = edge case hunter, VG = verification gap.

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| BH: late disc re-read undoes a retried copy | false | reject | `restoreSeries` (`converterSources.ts`) reads the copy again when the series map points elsewhere, before a job runs |
| BH: close prompt does not mention disc copies | low | patch | `isWorkRunning` now includes copies; the text did not |
| BH: user guide not updated | low | patch | Guide lines on speed and disc copy said nothing of the new behaviour |
| BH: incomplete copy left on disk | low | defer | Behaviour from before this change; removed at next copy or quit |
| BH, EC: repeated stops exhaust file I/O threads | medium | patch | Each hung read holds one of 4 libuv threads |
| BH: no sign the completeness check is running; no progress semantics | low | reject | Short step with Stop still working; fix adds state and a callback |
| BH, EC: other named HEVC profiles treated as Main | low | patch | `Scc` is a named profile that passed as Main |
| BH: masking guard accepts any call containing "mask" | false | reject | Every mask-named call in the renderer is a masking function; no `unmask`/`isMasked` exists |
| BH, EC, VG: masking guard misses neutral names, state, toasts, destructuring | medium | patch + defer | `folderName`/`patientName` added; the rest recorded in the ledger |
| BH: ledger emptied while fixes unproven | false | reject | Intent says fix the unverified ones defensively; manual checks are listed under Verification |
| BH: D-4 marked FIXED without sha | low | patch | Sha added in a `docs:` commit after the code commit |
| BH: finished-copy removal ignores the source list | false | reject | Its only callers pass a copy whose series were never added |
| EC: double-click on "Stop copying" closes the picker | medium | patch | The button turns into "Cancel" as soon as the stop answers |
| VG: delete guard of `cancelDiscCopy` untested | medium | patch | No test imports `ipc/converter` |
| VG: probed profile could stop reaching the HEVC decision | medium | patch | `ProbeResult.profile` was optional |
| VG: renderer HEVC query untested | medium | patch | No test imported `hevcSupport` |
| VG: close and quit handling unverified | low | defer | Electron wiring, which the repo does not unit-test |
| VG: live projector payload could omit speed | medium | patch | `speed` was optional everywhere |
| VG other: close prompt text | low | patch | Same as the BH row above |

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all pass
- `npm run dist:dir` then `(Get-Item "dist/win-unpacked/ECM Player.exe").VersionInfo` -- expected: ECM Player details

**Manual checks:**
- Not provable here: HEVC on a Main-only decoder, real PC sleep, a second taskbar icon when pinned, a scratched disc.
