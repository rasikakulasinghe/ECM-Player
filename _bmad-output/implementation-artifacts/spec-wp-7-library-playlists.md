---
title: 'WP-7: Library, scan, recordings and playlists'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Fix BUG-REVIEW WP-7 (A-20/E-19/E-20, A-60, A-33, A-41, E-77..E-79, A-32, A-38, A-39, A-19/E-23, E-24). E-80 is not done (see notes).

</frozen-after-approval>

## Implementation Notes

- `nameParse.ts` (tested): `parseName` moved out of `scan.ts` (still re-exported) and rejects impossible dates/times (E-78).
- `scan.ts`: re-scan keeps old fps/frame count/duration/codec/thumbnail when the new probe returns nothing, and adopts an orphan row into its visit (A-20/E-19/E-20); `images`, `Converted`, `_Imported` are not reported as skipped (A-41).
- `recordings.insertCaptureRecording`: a reused capture path resets kind, source, study type, time, thumbnail and probe fields (A-60). `library:deleteCapture` deletes the file bookmarks in the same transaction (A-33).
- E-77: unreadable visit folder no longer fails the tree. E-79: NaN/Infinity resume position ignored.
- A-32: Bookmarks panel looks up bookmarked recordings that are not in the patient tree and can open them.
- A-38: `library:getPatientTree` uses three queries instead of N+1, and caches each visit folder's other-files list by folder mtime. (The suggested `getPatientForRecording` for the projector is not added.)
- A-39: `folderWalk.ts` (tested): async walk capped at depth 12 / 50,000 files, abortable; used by `listFolderMedia` and `previewFolder` (both now async).
- A-19/E-23: `playlistTree.wouldCreateCycle` (tested) refuses moving a group into itself or a descendant; drop payload must be a whole number other than the target. E-24: relinking a linked folder rewrites descendant linked sub-folder paths (`rewritePathPrefix`, tested).
- E-80 NOT done: the branch that attaches an already-known (linked-folder-only) recording to a newly created visit never registers that visit with the borrow, so "Don't add" leaves the visit/patient. A fix needs a borrow entry that removes only the visit, not the recording; recorded in the ledger.
- Review: Blind Hunter skipped.
