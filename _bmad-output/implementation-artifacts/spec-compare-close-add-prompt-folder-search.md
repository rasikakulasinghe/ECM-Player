---
title: 'Compare §7: "add to a patient?" on close, and Choose folders… search'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_commit: '311fa95d87a48150bb4d27aa10290d275b5d00e5'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/resource docs/ECM Player — User Introduction.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §7: a This-PC file picked for compare should be *borrowed* — "When you close compare, the app asks whether to add the file to a patient (and, if you like, to a playlist)" — but today it joins the library silently on pick and stays. And "Choose folders…" (let the search box look in your own folders) doesn't exist.

**Approach:** Files newly added through the compare chooser (Browse, drop, or a folder-search hit) are registered as borrowed in main. Closing compare asks about the borrowed files that were shown on the right: Add (to a chosen patient, optionally a playlist) or Don't add (library row removed, file untouched). Borrowed files never shown are released silently. "Choose folders…" stores ticked folders; while typing, the chooser also lists matching media files from them, labelled ON THIS PC; picking one borrows it.

Decisions (user, 2026-12-01): build both goals in one change; declining removes the borrowed row (disk file untouched) unless it was already in the library before the pick or has saved notes/bookmarks/drawings.

## Boundaries & Constraints

**Always:** Never touch the file on disk. Release deletes only a recording that is in the borrowed registry AND has no video_notes, no `marks(kind='file', ref_id)`, no annotations row, no playlist_items row; such a recording is kept instead and the user told. Remove a visit/patient only if the borrow created it and it is now empty. The registry persists (setting `borrowed_recordings`, JSON) so a quit/crash with compare open is released at next startup under the same rules. Folder search: async fs, depth ≤ 4, ≤ 20 000 entries visited, ≤ 50 hits, skip dot/`$`-prefixed dirs, only media `classify(ext) !== 'other'`, exclude paths already in the library. Hits obey Hide patient names (mask applied before matching, like E-51) and the Images/Videos filter; hidden when Echo/Cath is set (study type unknown). All new calls go through `PreloadApi`.

**Never:** No network. No change to §11 Add Videos (its imports are never borrowed). No "new patient" creation in the prompt — existing patients only. No eviction of thumbnail cache.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Decline | borrowed file shown on right, compare closed, "Don't add" | row removed; its created visit/patient removed if empty; tree reloads | IPC failure → toast, rows stay |
| Add | same, "Add" with patient P + playlist L | visit moved to P (only if borrow-created and all its recordings borrowed, else stays), added to L, unregistered | toast on failure |
| Has saved data | decline but a note/bookmark/drawing exists | kept, toast "Kept … it has notes, bookmarks or drawings" | — |
| Already in library | picked file existed before | not borrowed, no prompt | — |
| Never shown | borrowed, chooser cancelled or other file chosen | released silently on chooser cancel (compare closed) or compare close | — |
| Swapped to left | borrowed file now the main recording at close | not prompted, unregistered (kept) | — |
| Startup leftovers | registry non-empty at launch | released under the same rules | logged locally, never blocks startup |
| Search no folders | query typed, no folders chosen | library results only | — |
| Stale search | query changed while walking | older result ignored | walk errors → no hits |

</frozen-after-approval>

## Code Map

- `src/main/diskImport.ts` -- `importFilesIntoLibrary`/`visitForFolder`: report which rows were newly inserted and whether the visit/patient was created (needed for borrow).
- `src/main/borrowed.ts` (new) -- Electron-free, takes `Db` (`dbWrap.ts`): registry read/write on `settings`, `releaseBorrowed`, `keepBorrowed`. Pattern: `importDedupe.ts`.
- `src/main/folderSearch.ts` (new) -- pure walker with injected `readdir`; word match on lowercased relative path.
- `src/main/ipc/library.ts` -- `importFiles`/`addPaths` take `{ borrow?: boolean }`; new `releaseBorrowed`, `keepBorrowed`, `searchFolders`, `defaultSearchFolders` handlers.
- `src/main/index.ts` ~174 -- startup housekeeping: release registry leftovers.
- `src/main/ipc/settings.ts` + `src/shared/types.ts` `AppSettings`/`AppSettingsUpdate` -- `compareSearchFolders: string[]` (`compare_search_folders`, JSON via `parseJson`).
- `src/shared/types.ts` `PreloadApi.library`, `src/preload/index.ts` -- new bindings.
- `src/renderer/src/lib/compareBorrow.ts` (new) -- pure `planCompareClose({ borrowed, shown, leftId })` → `{ prompt, release, keepSilently }`; pure `filterFolderHits(hits, query, media, study, mask)`.
- `src/renderer/src/state/store.ts` 858-901 -- `compareBorrowedIds`, `compareShownIds`, `compareKeepPrompt`; hook into `toggleCompare` close (after `guardRightDrawings`), `closeCompareChooser` (compare not open → release all), `chooseCompareRecording` (mark shown).
- `src/renderer/src/components/CompareChooser.tsx` -- `addPcFiles` passes borrow and reports added ids to the store; This PC section gets "Choose folders…"; search shows a folder-hits group below library results (click → `addPaths([path], {borrow:true})`).
- `src/renderer/src/components/CompareKeepDialog.tsx` (new), `CompareFoldersDialog.tsx` (new) -- modeled on `CompareDiscardDialog.tsx` (`useModalDialog`); mount keep dialog in `App.tsx` beside it.

## Tasks & Acceptance

**Execution:**
- [x] `src/main/diskImport.ts` -- return `added: { recordingId, createdVisitId | null, createdPatientId | null }[]` alongside existing fields.
- [x] `src/main/borrowed.ts` + `borrowed.test.ts` -- registry + release/keep rules from Boundaries; sql.js tests per I/O matrix.
- [x] `src/main/folderSearch.ts` + `folderSearch.test.ts` -- walker limits, skip rules, matching.
- [x] `src/shared/types.ts`, `src/preload/index.ts`, `src/main/ipc/library.ts`, `src/main/ipc/settings.ts`, `src/main/index.ts` -- wire API, setting, startup release.
- [x] `src/renderer/src/lib/compareBorrow.ts` + test -- close plan and hit filter.
- [x] `src/renderer/src/state/store.ts` -- borrow state and close/cancel hooks; reload patients after release/keep.
- [x] `CompareChooser.tsx`, `CompareKeepDialog.tsx`, `CompareFoldersDialog.tsx`, `App.tsx` -- UI.
- [x] `_bmad-output/implementation-artifacts/deferred-work.md` -- drop the §7 leftovers entry.

**Acceptance Criteria:**
- Given compare closes with two borrowed files shown, when the keep dialog opens, then each file has its own Add tick and patient select (default: its current patient; disabled when its visit pre-existed), plus one optional playlist select; Esc/backdrop counts as "Don't add" for all.
- Given Choose folders… is opened, then it lists Desktop, Documents, Downloads, Videos, Pictures (existing ones) plus earlier-added folders with ticks and an "Add a folder…" button; Save persists only ticked folders.
- Given folders are chosen and the user types, then matching files appear under "In your folders" with ON THIS PC, and clicking one adds it (borrowed) and picks it.

## Design Notes

Borrow is a flag on the existing import calls so §11 Add Videos is untouched. Keeping the registry in main (not the renderer) is what lets startup clean up after a quit mid-compare. Moving to another patient rewrites the folder visit's `patient_id`, so it is only allowed when that visit was borrow-created and holds only borrowed recordings; otherwise the file stays with the patient its folder already belongs to.

## Verification

**Commands:**
- `npm test` -- expected: all pass, new borrowed/folderSearch/compareBorrow tests included
- `npm run typecheck` -- expected: no errors

## Implementation Notes

- Store field is `compareBorrowed: BorrowedRecording[]` (id + whether its visit was borrow-created) rather than bare `compareBorrowedIds`, so the keep dialog knows when the patient select must be disabled.
- `registerBorrowed` makes a later borrow into a borrow-created visit inherit that visit/patient, so whichever file is released last removes the then-empty visit.
- A borrow-created patient is also kept if it has a patient bookmark (deleting it would leave the mark dangling).
- A folder-search hit, once picked, switches the chooser to This PC with the query cleared, so the new row is visible and picked even when the query only matched a parent folder name.
- A Browse/drop that finishes after compare and its chooser have both closed is released at once (`addCompareBorrowed`).

## Spec Change Log

## Review Triage Log

| # | Source | Finding | Verdict | Evidence | Route |
|---|--------|---------|---------|----------|-------|
| 1 | verification-gap | `importFilesIntoLibrary` `added` (created visit/patient) untested | medium | Pre-verified: no test reaches diskImport; the decline/add cleanup depends on it | patch |
| 2 | verification-gap | `isBorrowOption` untested (§11 imports must never borrow) | medium | Pre-verified: if loosened, Add Videos rows would be released at startup with tests green | patch |
| 3 | verification-gap, blind | Store's shown/decline/visitCreated logic untested | medium | Pre-verified: `chooseCompareRecording` shown-append and `resolveCompareKeep` partition have no tests | patch |
| 4 | verification-gap, blind, edge | `resolveCompareKeep`: release throwing skips keep, so ticked files stay registered | high | store.ts: release and keep share one try with release first; startup `releaseAllBorrowed` then removes the added files | patch |
| 5 | blind, edge | Playlist add fails partway; toast wording | low | "Added" is pushed only after keep succeeds and the failure toast is appended; spec asks only for "toast on failure" | reject |
| 6 | verification-gap, edge | keepSilently failure only `console.warn` | medium | store.ts settleCompareBorrows: entry stays registered and the main recording is released at next startup with no message | patch |
| 7 | blind, edge | `keepBorrowed` recomputes borrowedIds from the shrinking `entries`, so a sibling is wrongly `stayed` | medium | borrowed.ts: an earlier request removes A from `entries`, so B's `inVisit.every(borrowedIds.has)` fails | patch |
| 8 | blind | Two files in one created visit given different patients; the last one wins while the first is reported moved | medium | borrowed.ts moves the whole visit once per request | patch |
| 9 | blind, edge | A second settle overwrites an open keep prompt | medium | store.ts: settleCompareBorrows `set({ compareKeepPrompt })` runs after awaits with no merge; reachable by reopening and closing during loadPatients | patch |
| 10 | blind | Insert and register not atomic across a crash | low | Window is only the import itself; outcome equals pre-change behaviour; a fix needs transactional rework | reject |
| 11 | blind | 50-hit cap applied before the renderer's media/mask filter | low | Real but needs a new IPC parameter; spec places filtering in the renderer | reject |
| 12 | blind, edge | Stale folder walks never cancelled | low | Bounded at 20 000 entries and debounced; a fix adds a cancel channel | reject |
| 13 | blind | Entry budget spent one root at a time | low | Spec sets one ≤20 000 total; interleaving adds complexity | reject |
| 14 | blind, edge | Library exclusion is case-sensitive on Windows | low | library.ts exact `file_path = ?`; direct one-clause fix (`COLLATE NOCASE`) | patch |
| 15 | blind | No searching or limit indicator | low | UX nicety; adds state | reject |
| 16 | blind | Folder hits outside the listbox | low | Hits are focusable buttons; keyboard rework is out of proportion | reject |
| 17 | blind | Query cleared before the add finishes | low | On failure pcError still shows under This PC; rare | reject |
| 18 | blind | Pre-existing loose row gets a visit that is never cleaned up | low | Pre-existing attach path in diskImport, not introduced here | reject |
| 19 | blind | `compare_search_folders` and word matching parsed twice | low | No named divergence today | reject |
| 20 | blind | Esc = Don't add is destructive; masked patient ids | false | Frozen AC states Esc/backdrop counts as "Don't add"; `mask` is the existing masking helper | reject |
| 21 | edge | Prompted file reopened between close and prompt | low | Only during a short await before the modal mounts | reject |
| 22 | edge | Insert throws after visit created leaves empty visit | low | Same as pre-change visitForFolder behaviour | reject |
| 23 | edge | Folder-search effect depends on count, not the folder list | low | CompareChooser.tsx dep is `.length`; direct fix is to depend on the joined list | patch |
| 24 | edge | Kept toast omits playlists | false | Toast text is the frozen matrix wording | reject |
