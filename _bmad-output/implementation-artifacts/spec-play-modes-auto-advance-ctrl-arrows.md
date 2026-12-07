---
title: 'Play modes: Ctrl+arrow file stepping and auto-advance when Repeat is off'
type: 'feature'
created: '2026-12-07'
status: 'done'
baseline_commit: 'eebfe9235c65d4751d417e6046b069013141fe9c'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** With Repeat on, moving to another file needs the mouse. With Repeat off, a finished video just stops. In Compare the videos do not loop by default.

**Approach:** With Repeat on, Ctrl + Left / Right open the previous / next file. With Repeat off, a finished video is followed by the next file in the patient folder, configurable in Settings › Playback. Compare loops both sides by default.

## Boundaries & Constraints

**Always:**
- Ctrl + Left / Right act only while Repeat is on, exactly like the on-screen arrows (same targets, play/pause carry, Play all queue, Compare left side). Left / Right and Shift + arrow are unchanged.
- "After a video ends" stays in Settings with Stop / Loop / Next / Random; its default becomes **Next**. A stored choice is kept.
- Next walks the whole patient folder in file-list order, across visits, respecting the list filters. Random picks a random other file from the same set.
- A video opened by auto-advance starts playing from the beginning.
- New Playback setting "Pictures during auto-advance": Skip, 3, 5, 8, 10 s; default 5 s. A picture reached by auto-advance stays that long (countdown shown), then the chain continues. Unpreviewable files are always skipped.
- Next stops after the last file; no wrap-around.
- Opening Compare turns Repeat on and loops both sides. R can turn it off; then nothing auto-advances in Compare. Closing Compare restores the earlier Repeat state.
- Switches go through `selectRecording`, so the unsaved-drawings prompt applies.
- Play all keeps its own queue and picture duration.

**Never:** No auto-advance in Compare. No countdown on a picture the user opened by hand. No change to the projector window or its preload.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Auto next | Repeat off, mode Next, video ends | Next patient video opens and plays | Preparing fails: error panel, chain ends |
| Through pictures | video, picture, picture, video | Each picture for the set time, then the video plays | N/A |
| Skip pictures | Setting Skip | Next video opens directly | N/A |
| Last file | Nothing after (or only skipped files) | Stays on the current file | N/A |
| Interrupted | During countdown: user picks a file, turns Repeat on, enters Draw, opens Compare, or changes tab | Countdown cancelled | N/A |
| Dialog open | A modal dialog is open when the video ends or countdown expires | No switch | N/A |
| Stop / Loop mode | Video ends | Stays / replays, as today | N/A |
| Ctrl+arrow, Repeat on | Video playing | Next file opens and plays | At first/last: nothing |
| Ctrl+arrow, Repeat off | Any | As today (steps a frame) | N/A |
| Key held | Ctrl+arrow auto-repeat | One step per press | N/A |
| Compare linked | Right shorter or longer than left | Both restart when the left loops | N/A |
| Compare unlinked | Both videos | Each loops on its own | N/A |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/Stage.tsx` -- `loop` state (:136); `<video onEnded>` (:2433), where 'next'/'random' do nothing without a play queue; keydown handler (:1809, check its deps list :1939 so `stepFile` is not stale); `stepTargets`/`stepFile`/`stepCarryRef` (:425-454); Play all picture dwell timer (:2153); `<ComparePanel>` (:2866); `<Transport>` (:2890).
- `src/renderer/src/lib/fileStep.ts` -- pure targets and play carry; extend with auto-advance choice.
- `src/renderer/src/components/ComparePanel.tsx` -- right `<video>` (:554) has no loop; `planLinkedFollow` (`lib/compareRules.ts` :111) already restarts the right side when the left loops, so native loop applies only when unlinked.
- `src/renderer/src/state/store.ts` -- `selectRecording`; settings defaults (:65); `toggleCompare` / `chooseCompareRecording` (:1007-1040).
- `src/main/ipc/settings.ts` (:32-57), `src/shared/types.ts` (:117) -- settings read/write.
- `src/renderer/src/components/SettingsModal.tsx` -- `SHORTCUTS` (:9), `PICTURE_DURATIONS` (:58), Playback groups (:300-340).

## Tasks & Acceptance

**Execution:**
- [x] `src/shared/types.ts`, `src/main/ipc/settings.ts`, `src/renderer/src/state/store.ts` -- add `autoAdvancePictureSeconds` (0 = Skip, default 5); default `afterVideoEndsMode` to 'next'
- [x] `src/renderer/src/lib/fileStep.ts` + `fileStep.test.ts` -- pure choice of the auto-advance target (next / random, picture skip, unpreviewable skip, end of list) and tests for the matrix
- [x] `src/renderer/src/components/Stage.tsx` -- Ctrl+arrow handling; auto-advance on end; cancellable picture countdown; Repeat on/restore around Compare
- [x] `src/renderer/src/components/ComparePanel.tsx` -- loop the right video when Repeat is on and unlinked
- [x] `src/renderer/src/components/SettingsModal.tsx` -- new picture setting; Ctrl + ← / → shortcut row
- [x] `resource docs/ECM Player — User Introduction.md` -- §3, §7, Settings and shortcut tables

**Acceptance Criteria:**
- Given a fresh install, when a video ends with Repeat off, then the next patient file opens without any setting change.
- Given unsaved drawings, when auto-advance or Ctrl+arrow would switch and the prompt is cancelled, then the file stays.
- Given Repeat off before Compare, when Compare closes, then Repeat is off again.

## Implementation Notes

- Repeat moved from Stage state to the store (`repeat`, `repeatBeforeCompare`) so Compare can set and restore it. Leaving the Player tab still turns it off, except while comparing.
- `selectionSeq` in the store tells an auto-advance selection from any later pick.
- Compare also holds Play all (video end and picture dwell), per "no auto-advance in Compare".
- A video end reached by hand (stepping, or a drag or seek to the end) does not move on.
- Auto-advance also holds while text is being typed, a stroke is in progress, or another patient's folder is open.
- The Repeat button is usable on pictures so a countdown can be stopped by mouse.
- Implemented directly in the main session (fresh context); subagents are used for review only.

## Spec Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| VG1 store applies Repeat open/restore untested | medium | defer | Only the helper is tested; the store has no test harness. |
| VG2 `selectionSeq` bump order unpinned | medium | defer | Same harness gap; covered only by running the app. |
| VG3 chain cancel effect untested | medium | patch | `chainAfter` extracted and tested. |
| VG4 paused-seek flag untested | medium | patch | `seekedByHand` extracted and tested. |
| VG5 Compare dwell hold untested | medium | patch | `dwellApplies` extracted and tested. |
| VG-other / EC4 drag to end while playing switches mid-drag | medium | patch | `Transport` keeps its drag ref, so a switch would scrub the new file. |
| BH1 video ending in Draw mode switches | low | reject | Matrix limits the Draw cancel to countdowns; drawings are guarded by the prompt. Told to the user. |
| EC2 switch mid-stroke loses it | medium | patch | An unfinished stroke is not counted as unsaved. |
| BH2 switch interrupts note typing | medium | patch | The notes list is per recording, so the focused row disappears. |
| BH3 zoom/brightness do not hold the countdown | low | reject | The matrix lists the cancelling actions. |
| EC1 Repeat button disabled on pictures | medium | patch | Only the R key could stop a countdown. |
| EC3 advance jumps back from another patient's folder | medium | patch | `goToPatient` changes the patient without changing the recording. |
| BH4 / EC7 Play all stays on a video that ended in Compare | low | reject | Needs R off in Compare during Play all; Next recovers; fix adds state. |
| BH5 guide §12 says Compare stops Play all | low | defer | No code ever stopped it; mismatch predates this change. |
| BH6 stepping to the end advances Play all | low | patch | Check moved ahead of the queue branch. |
| BH7 / EC6 Loop mode: left replays, right stops with Repeat off | low | reject | Matrix keeps Loop "as today"; right never looped before. |
| EC5 ended right video not restarted by Repeat | low | reject | Needs unlinking on a held frame; Play restarts it, as on the left. |
| BH8 dialog ends chain, guide silent | low | patch | Guide line added. |
| BH9 guide omits arrows in Compare | low | patch | Guide line added. |
| BH10 Settings label lacks Repeat condition | low | patch | Label extended. |
| BH11 stateful behaviour untested | low | patch | Chain, seek and dwell rules extracted; store wiring deferred with VG1. |

## Design Notes

The new default also makes Play all advance after videos on installs that never touched the setting. Replaces the earlier "no keyboard shortcut for the arrows" rule. Subagent review was approved by the user for this run.

## Verification

**Commands:**
- `npm test` -- expected: all pass
- `npm run typecheck` -- expected: no errors

**Manual checks:**
- Run the app: Repeat off chains video → picture → video; Repeat on, Ctrl+arrows step; Compare loops both sides.
