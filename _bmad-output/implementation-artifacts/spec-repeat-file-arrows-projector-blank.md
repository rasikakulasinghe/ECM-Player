---
title: 'Previous/next file arrows beside Repeat, and a projector blank toggle'
type: 'feature'
created: '2026-12-03'
status: 'done'
baseline_commit: 'dd2f2cf64c762ddd68385c4897d18c210c6141f7'
route: 'dispatch'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** With Repeat on, a video loops forever and the user must go to the file list to move on. Blanking the projector is only reachable with the K key.

**Approach:** Show previous/next file arrows just right of the Repeat button while Repeat is on, and a blank-projector toggle just left of the top bar's projector button while the projector window is open. Both match the existing theme and icon style.

## Boundaries & Constraints

**Always:**
- Arrows walk the current patient's files in file-list order, respecting its study-type and file-kind filters; videos, pictures and other listed files all count.
- During Play all, arrows walk the playlist queue instead and keep Play all running.
- At the first/last file the matching arrow is greyed out; no wrap-around.
- Play/pause state carries to the new video. Pictures and unpreviewable files are passed through: the last video's state applies to the next video reached by arrows.
- Arrows stay usable (not dimmed) on pictures, unpreviewable files and while a file is preparing, though the rest of the play bar is disabled there.
- In Compare, arrows change the left side only and skip the file shown on the right.
- Switches go through `selectRecording`, so the unsaved-drawings prompt applies; cancelling it changes nothing.
- Blank button exists only while the projector window is open, sits left of the projector button, shows a screen-with-slash icon, turns amber while blanked, and stays in step with K.

**Never:** No keyboard shortcut for the arrows. No change to the projector window's UI or preload. No change to how clicking a list file, the Play all banner, or "after video ends" behave.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Next while playing | Repeat on, video playing | Next listed file opens and plays | Preparing fails: existing error panel; arrows still work |
| Next while paused | Repeat on, video paused | Next file opens paused | N/A |
| Through a picture | Playing video → picture → video, by arrows | Final video plays | N/A |
| List click after picture | Arrow onto picture, then click a video in the list | Opens paused, as today | N/A |
| Ends | First file | Previous disabled | N/A |
| Current file filtered out | Selected file hidden by a filter | Arrows go to the nearest visible file before/after its place | None visible that way: disabled |
| Play all | Queue at item 3 of 7 | Next opens item 4; on item 7 Next is disabled | N/A |
| Compare | Next file is the right-side one | It is skipped | None left: disabled |
| Repeat off | Any | No arrows | N/A |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/Transport.tsx` -- play bar; Repeat button is the last child (`.stage-tool`, 18px stroke-2 SVG). `disabled` includes `isImage`.
- `src/renderer/src/components/Stage.tsx` -- `loop` local state (:132); `<Transport>` (:2842); per-recording reset sets `playing` false (:252-301); `togglePlay` (:419); `handleLoadedMetadata` (:459). New files open paused.
- `src/renderer/src/components/FileListPanel.tsx` -- order is `patient.assessments.flatMap(a => a.recordings)` (:303); `kind`/`studyType` filters are local state (:263).
- `src/renderer/src/state/store.ts` -- `selectRecording(recording, patientId, onSelected)` (:560), `playQueue`, `playQueueNext/Prev` (:936; Next on the last item ends Play all), `projectorOpen`/`projectorBlank`/`toggleProjectorBlank` (:1101).
- `src/renderer/src/components/TitleBar.tsx` -- projector button `.nav-toggle` (:136).
- `src/renderer/src/styles/theme.css` -- `.nav-toggle` (:320), `--warning` (:28), `.play-bar.is-disabled` dims the whole bar with opacity (:763).
- `src/renderer/src/lib/projectorMirror.ts` -- `blankToggle`, already tested; reuse via the store.

## Tasks & Acceptance

**Execution:**
- [x] `src/renderer/src/lib/fileStep.ts` -- new pure module: file-list filter predicate, previous/next targets (list, filtered-out current, compare exclusion, queue ends), carried play intent -- testable logic
- [x] `src/renderer/src/lib/fileStep.test.ts` -- cover every matrix row that is pure logic
- [x] `src/renderer/src/state/store.ts`, `src/renderer/src/components/FileListPanel.tsx` -- move the two filters into the store and use the shared predicate -- Stage needs the same visible list
- [x] `src/renderer/src/components/Stage.tsx` -- compute targets; step via `selectRecording` or `playQueuePrev/Next`; remember play intent only once the switch happens, apply it when that video's metadata loads
- [x] `src/renderer/src/components/Transport.tsx` -- when `loop`, render Previous file / Next file buttons right of Repeat, `.stage-tool` style, matching skip icons, `aria-label` and `title`
- [x] `src/renderer/src/components/TitleBar.tsx` -- blank button (`aria-pressed`, title naming K) when `projectorOpen`
- [x] `src/renderer/src/styles/theme.css` -- amber pressed variant of `.nav-toggle`; disabled-bar dimming that spares the arrows; keep forced-colors cues working
- [x] `resource docs/ECM Player — User Introduction.md` -- describe the arrows (§3) and blank button (§13)

**Acceptance Criteria:**
- Given Repeat on, when it is turned off, then both arrows disappear.
- Given unsaved drawings, when an arrow is pressed and the prompt is cancelled, then the file and play state stay as they were.
- Given the projector window is closed (by button, U, or its own close), then the blank button is gone and a reopened window starts unblanked.
- Given the projector open, when K is pressed, then the button's amber state follows.

## Implementation Notes

## Spec Change Log

## Review Triage Log

| Finding | Verdict | Route | Evidence |
|---------|---------|-------|----------|
| Filters not reset on patient change / persist across tabs | low | rejected | Old local state also survived patient changes; the tab-switch persistence is disclosed in Design Notes. |
| Arrows hidden unless Repeat on | false | rejected | That is the requested behaviour. |
| Carry not applied in Compare (left state in ComparePanel) | false | rejected | The left video is Stage's own `videoRef`/`playing`; only the right side is in ComparePanel. |
| `play()` rejection unhandled | low | patch | Added `.catch`. |
| Carry kept when `play` false / never spent | low | patch | `carryOnLoad` spends it on load whatever its value. |
| Carry set after the reset effect (deferred guard) | false | rejected | `onSelected` runs inside `doSelect` before `selectedRecording` is set, so the effect sees the carry's id. |
| `play` captured at press time across the unsaved prompt | low | rejected | Video state cannot change meaningfully while the modal prompt is open; fix adds complexity. |
| Queue reload opens a different item than computed | low | rejected | Rare; fix adds parameters. |
| Hook order (early return before new hooks) | false | rejected | Stage has one `return` at the end (line 2301). |
| Blank not reset on close | false | rejected | `projectorOpenPatch(false)` already clears it. |
| Hard-coded amber hover colour | low | rejected | Cosmetic. |
| Double-press / dim selector / disabled-reason title | low | rejected | No demonstrated harm; the dim selector matches the bar's direct children. |
| No test for carry lifecycle (verification gap) | medium | patch | Extracted `carryOnLoad` with tests, plus a null-studyType test. |
| No test for store `onSelected` pass-through, shared filter wiring | low | defer | Needs a store refactor; repo tests pure logic only. |

## Design Notes

Filters moving to the store means they now survive a tab switch. Subagent review was approved by the user for this run.

## Verification

**Commands:**
- `npm test` -- expected: all pass
- `npm run typecheck` -- expected: no errors

**Manual checks:**
- Run the app: Repeat on shows arrows; step across a video, picture and video; projector open shows the blank button and it blanks the window.
