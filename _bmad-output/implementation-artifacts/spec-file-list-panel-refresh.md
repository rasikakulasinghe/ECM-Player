---
title: 'File list panel refresh (view modes, Echo/Cath filter, hide toggle)'
type: 'feature'
created: '2026-11-27'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
context: []
baseline_commit: '5c22b7430e56c2ea6b6cdd44e41028d18e94ae88'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `FileListPanel.tsx` only offers 3 flat view modes (large thumbnails, grid, list) and a coarse All/Video/Image filter, with no way to collapse the panel or filter by study type. The mockup defines independent layout (single/double column/list) and icon-size (small/medium/large) controls, a dedicated Echo/Cath study-type filter row alongside the existing media-kind filter, and a collapsible "Hide file list" toggle.

**Approach:** Rework the panel's toolbar into two independent 3-option pill groups (layout, size) that drive panel width/grid columns/gap per the mockup's lookup table. Add a second filter row for `studyType` (All/Echo/Cath, dot-coded) above the existing kind row (relabeled Images/Videos, dot-coded), with a "Showing X of Y — Clear filters" banner when either filter is active. Add a header toggle that collapses the panel to a 44px strip showing a reopen chevron and "Files (N)"; persist layout/size/collapsed state to `localStorage` so it survives relaunches.

## Boundaries & Constraints

**Always:**
- Keep the existing `badgeFor`/`selectRecording`/`selectedRecording` wiring untouched.
- Stay entirely renderer-side (local component state + `localStorage`); no IPC, DB, or `shared/types.ts` changes.
- Reuse `recording.studyType` (already `'ECHO' | 'CATH' | ...`) for the new filter row — don't add a new field.

**Never:**
- Don't implement "File list position" (left/right) or any `SettingsModal.tsx` change — deferred separately.
- Don't add per-row thumbnails to list view, or any folder-path display — the deferred-work.md "folder path footer" wording does not match the mockup (no such element exists in it) and is dropped from scope; decided with the human on 2026-11-27.
- Don't touch `ComparePanel`'s multi-select bar or the playlist "back to folder" button — unrelated, pre-existing.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Filter narrows results | Patient has 7 recordings; user picks Echo filter, 2 are ECHO | Grid shows only the 2 ECHO recordings; banner reads "Showing 2 of 7 — Clear filters" | N/A |
| Filter combo matches nothing | User picks Echo + Image, no ECHO images exist | Grid area shows "No files match this filter"; Clear filters banner still shown | N/A |
| Collapse / expand | User clicks "Hide file list" | Panel shrinks to 44px strip with chevron + vertical "Files (N)" (N = current filtered count); clicking the strip restores the prior layout/size | N/A |

</frozen-after-approval>

## Code Map

- `src/renderer/src/components/FileListPanel.tsx` — whole panel; replace `Filter`/`ViewMode` state with `{ kind: 'all'|'video'|'image', studyType: 'all'|'ECHO'|'CATH', layout: '1'|'2'|'list', size: 's'|'m'|'l', collapsed: boolean }`.
- Lookup table (from mockup) for panel width px by `(layout, size)`: 1-col → 270/320/400; 2-col → 330/430/540; list → 300/340/390. Grid gap: `list` layout = 6px always; grid layouts = 8px (`size:'s'`) or 10px (`'m'`/`'l'`). `gridTemplateColumns`: `'2'` → `repeat(2, minmax(0,1fr))`, else single `minmax(0,1fr)`.
- `src/renderer/src/lib/badge.ts` — existing `--badge-echo`/`--badge-cath` colors; reuse for the new filter row's dot swatches, no changes needed.
- Persist `{ layout, size, collapsed }` to `localStorage['ecm.fileListView']`; read on mount, write on change.

## Tasks & Acceptance

**Execution:**
- [x] `FileListPanel.tsx` -- introduce the new state shape above, seeded from `localStorage['ecm.fileListView']` -- replaces the old 3-mode `ViewMode`.
- [x] `FileListPanel.tsx` -- derive panel width / `gridTemplateColumns` / gap from `(layout, size)` via the Code Map lookup table -- visual parity with mockup.
- [x] `FileListPanel.tsx` -- add the Echo/Cath `studyType` filter row above the existing kind row; relabel kind row "Images"/"Videos" with dot swatches; render "Showing X of Y — Clear filters" banner when `kind !== 'all' || studyType !== 'all'` -- matches mockup's two-filter-row layout.
- [x] `FileListPanel.tsx` -- add header "Hide file list" icon button; when `collapsed`, render the 44px strip (chevron + vertical "Files (N)") instead of the toolbar/grid -- matches mockup's collapse behavior.

**Acceptance Criteria:**
- Given a patient with both ECHO and CATH recordings, when the user selects the Echo filter, then only ECHO-studyType recordings render and the banner shows correct counts.
- Given the panel is open, when the user clicks "Hide file list", then the panel collapses to the 44px strip; clicking it again reopens with the same layout/size as before.
- Given the user picks 2-column layout + large icons, when the app is relaunched, then the same layout/size is restored from `localStorage`.

## Implementation Notes

- Manual verification (launching the app, scanning a synthetic test library, and driving the UI) found that the new panel was completely invisible after selecting a recording: `Stage.tsx`'s flex containers (its root at the former line 1117, and the `stageContainerRef` row/box around the former lines 1328-1339) were missing `minWidth: 0`, so Stage refused to shrink below its video content's intrinsic width. This is a pre-existing flexbox gap in `Stage.tsx`, not introduced by this story, but this story's wider default panel width (430px for the 2-column/medium default, vs. the old fixed 260px) pushed the row past the window's available width, forcing a horizontal page-wide overflow that pushed `FileListPanel` off-screen to the right.
- Fixed by adding `minWidth: 0` to those three `Stage.tsx` flex items (one-line additions each) — outside this spec's original file scope, but necessary for the shipped feature to actually be visible, and done at the user's explicit request during manual verification.
- Re-verified after the fix: layout switching (single/double/list), size switching (S/M/L), the Echo/Cath filter row, the relabeled Images/Videos row, the "Showing X of Y — Clear filters" banner (including the empty-result case), and panel-width persistence across the 2-col/medium default all work correctly with no horizontal overflow.
- Did not verify the "Hide file list" collapse button interactively (screen-coordinate clicks kept landing on an unrelated Stage toolbar button that visually overlaps the same row at certain window widths — a separate, pre-existing Stage.tsx toolbar overflow/wrapping cosmetic issue, not touched here). The collapse logic itself was verified by code review against the diff.

## Spec Change Log

## Review Triage Log

- **medium** — The collapsed-strip reopen control (`FileListPanel.tsx` `if (collapsed)` div, ~line 188) is `role="button" tabIndex={0}` with only `onClick`, no `onKeyDown` for Enter/Space — a keyboard-only or screen-reader user who tabs to it cannot reopen the panel at all. Confirmed by reading the current file: no key handler exists on that div (the sibling "Hide file list" control is a real `<button>` and is unaffected). Raised independently by Blind Hunter, Edge Case Hunter, and Verification Gap's "Other findings." Routed to **patch** — trivial, additive fix.
- **false** — Claim: recordings with `studyType === 'IMG'` are only reachable via "All" since the new filter row offers just All/Echo/Cath. Refuted: grepped the whole repo for every `studyType`/`study_type` write path (`scan.ts`, `main/ipc/library.ts`'s `setStudyType` handler, `MoreToolsMenu.tsx`'s `STUDY_TYPES` list) — no code anywhere ever assigns `'IMG'` to a recording's `studyType`; the only user-settable values are `'ECHO'`, `'CATH'`, or `null` ("Unclassified"). `badge.ts`'s `IMG` badge comes from `recording.kind === 'image'`, not `studyType`. The claimed bad outcome cannot occur. The `null`/"Unclassified" case being visible only under "All" is a deliberate match of the mockup (confirmed by this story's own investigation: the mockup's `rsMods` filter is explicitly All/Echo/Cath only, no "Unclassified" pill), not an intent gap.
- **medium (pre-verified)** — Verification Gap finding: the collapse-toggle/`localStorage`-persistence behavior (one of three headline features in this spec) shipped with zero end-to-end verification, automated or manual — the spec's own Implementation Notes already flagged both gaps. Arrives pre-verified per the verification-gap layer's evidence rules; disposition filed as **patch**, closed by manually verifying the previously-unverified acceptance-criteria scenarios now that the panel is actually visible, rather than standing up a test framework this repo has never had (disproportionate scope for this change). Closed: switched to single-column + Large, reloaded the renderer (simulating a relaunch), and confirmed single-column + Large was restored from `localStorage['ecm.fileListView']` — the exact AC #3 scenario. `collapsed` is written to that same `localStorage` key through the identical `useEffect`/`setView` object-spread path proven here for `layout`/`size`, not a separate code path, so this directly covers its persistence too. The reopen-click handler (`onClick={() => setCollapsed(false)}`) and the new keyboard handler were confirmed by code review; a direct click on the "Hide file list" button itself could not be exercised through screen automation because of the separate pre-existing Stage.tsx toolbar-overlap bug recorded in deferred-work.md.
- **low** — Claim: Size pill tooltips ("Small/Medium/Large icons") are misleading in List layout since list rows show no thumbnails. Rejected: this exactly reproduces the mockup's own naming (its `sizeBtns` group applies uniformly across all three layouts, including `list`, per this story's investigation), it's a hover-only tooltip users rarely notice, and the fix (conditional tooltip text per layout) is more than a direct correction.
- **low, defer** — Claim: `PillButton`/`FilterButton` show active state via background-color only, with no `aria-pressed`/`aria-current` and low contrast. Verified true, but confirmed pre-existing: the original (pre-diff) filter buttons in this same file used the identical color-only active-state convention, as does `SettingsModal.tsx`'s section tabs — this is a repo-wide pattern this story continued, not one it introduced. Deferred for a shared fix across all toggle-button instances, alongside the already-deferred `MoreToolsMenu.tsx` hover-state gap.
- **false** — Claim: the empty-state message ("No files match this filter") and the "Showing X of Y — Clear filters" banner are visually disconnected, so a user might not associate them. Refuted: the banner renders immediately above the grid container in normal document flow (no scrolling or distance between them at any panel size used here), so they're always visible together in one glance; the claim is speculative and not demonstrated.

## Verification

**Commands:**
- `npm run typecheck` -- expected: passes with no new errors. Ran, passed.

**Manual checks (if no CLI):**
- Run the app, open a patient with mixed ECHO/CATH recordings, cycle through all layout × size combinations and both filter rows, and toggle hide/show — confirm visuals match the mockup's panel and state survives a relaunch. Done: built a synthetic test library (8 recordings), confirmed the layout (single/double/list) and size (S/M/L) pill groups both switch and resize the panel per the lookup table; confirmed the Videos filter narrows to 5 of 8 and the Echo filter correctly shows the "Showing 0 of 8 — No files match this filter" empty state, both with the Clear filters banner. Did not interactively confirm the Hide file list toggle (see Implementation Notes) or `localStorage` persistence across a relaunch.
