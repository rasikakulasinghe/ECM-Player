---
title: 'WP-3: PHI leaks under Hide patient names / De-identify'
type: 'bugfix'
created: '2026-12-02'
status: 'done'
baseline_commit: '69bcfd9a2826c83d13bcff924c4847ddf3eff558'
route: 'dispatch'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/BUG-REVIEW.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** With Hide patient names on, patient names still show on screen or leave the app: free-text notes in a "names hidden" export (A-11), import conflict names (A-51), playlist and group names in banners, lists, modals, the converter and toasts (A-52), the "New playlist from folder" name field (A-53), image `alt` text (A-54), the status-bar root folder (A-55), and short names such as "YU LI" outside `id_code_NAME_date` form (E-65).

**Approach:** Apply the existing helpers at each site: `namer.text` in `export.ts`, and `mask()` / `<Masked>` / `maskForDisplay` in the renderer. Extend `segmentHasName` / `maskText` for short multi-word names. Real paths and names stay unmasked in data used to open, convert or export files.

## Boundaries & Constraints

**Always:** Follow AGENTS.md: `window.api` only, pure-logic unit tests only, masking via `src/shared/patientMask.ts`. Run `npm run typecheck` and `npm test`.

**Never:** No change to stored playlist names or paths. No change to IPC signatures or `PreloadApi`. No network calls. Do not fix A-9 / E-12 (WP-6).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Export, names hidden | Video or file-bookmark note "Bonaka – repeat echo" | Written as "Patient – repeat echo" in `notes` and `bookmarks` | N/A |
| Export, names shown | Same note | Written unchanged | N/A |
| Short two-word name | Patient "YU LI", segment "YU follow-up" | Masked, even outside `id_code_NAME_date` form | N/A |
| One 2-letter name | Segment "Ann" vs "Annotations" | Whole word only, so "Annotations" is kept | N/A |
| Playlist named after a patient | Banner, list, modal, converter, toast | Masked while hide is on, raw when off | N/A |
| New-from-folder | Folder `05001_26_BONAKA_20260101` | Name field pre-filled masked; folder path used to open stays real | N/A |

</frozen-after-approval>

## Code Map

- `src/main/export.ts` (~301-315) -- video-note and file-bookmark notes written raw; `namer.text` exists (`exportNaming.ts`).
- `src/shared/patientMask.ts` (:47 `namePatterns`) -- `MIN_WORD` 4, single words need 3+; `exportMasker` (~:113) already masks 2+ letter words. Tests in `patientMask.test.ts`.
- `renderer/src/lib/usePatientMask.ts`, `components/Masked.tsx` -- hook, `maskForDisplay`, `<Masked>`.
- `components/Import/index.tsx` (~265-282) -- `c.localName`, `c.importedName`; `mask` already in scope (:40).
- `components/PlayAllBanner.tsx:24`; `Playlists/index.tsx` (~188, 226, 334); `Playlists/ExportModal.tsx:304`; `Converter/index.tsx:289`; `state/store.ts` (~744-766 toasts) -- raw playlist names.
- `Playlists/NewFromFolderDialog.tsx` (:26, :81, :231) -- name state from `basenameOf`.
- `Stage.tsx:2214`, `ComparePanel.tsx:598`, `FileListPanel.tsx:543` -- `<img alt>` raw file name.
- `App.tsx:179-180` -- status bar root folder.

## Tasks & Acceptance

**Execution:**
- [ ] `src/main/export.ts` -- mask `notesOut` and `bookmarksOut` notes with `namer.text` when names are hidden -- A-11
- [ ] `src/shared/patientMask.ts` + `patientMask.test.ts` -- mask bounded 2+ letter words of multi-word names outside conventional names; keep 1-word names whole-word -- E-65
- [ ] `components/Import/index.tsx` -- mask conflict names and the "Merge into" label -- A-51
- [ ] `PlayAllBanner`, `Playlists/index.tsx`, `ExportModal`, `Converter/index.tsx`, `state/store.ts` -- mask playlist/group names, toasts via `maskForDisplay` -- A-52
- [ ] `NewFromFolderDialog.tsx` -- pre-fill the name with the masked basename when hidden, folder path unchanged -- A-53
- [ ] `Stage.tsx`, `ComparePanel.tsx`, `FileListPanel.tsx`, `App.tsx` -- masked `alt` and masked root folder -- A-54, A-55
- [ ] `BUG-REVIEW.md` -- mark items `**FIXED (<sha>)**` in a separate `docs:` commit afterwards

**Acceptance Criteria:**
- Given hide is on, when I export with notes, then no patient name appears in `notes` or `bookmarks`.
- Given hide is on, when I look at the banner, playlist views, converter, import dialog, name field, status bar or a toast, then no patient name is shown.
- Given hide is off, then all text is shown as before.

## Implementation Notes
