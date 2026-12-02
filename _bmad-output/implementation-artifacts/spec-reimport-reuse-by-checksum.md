---
title: 'Re-import: reuse an earlier imported copy when its checksum matches'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Importing a fresh export of a teaching set that was already imported (new export id) must not copy every file again and create duplicate recordings: reuse the earlier imported file whose SHA-1 equals the package checksum. User decision on 2026-11-30 (ledger).

</frozen-after-approval>

## Implementation Notes

- `importDedupe.pickReusableCopy` (tested): among library files with the same name, the first under `_media/<same relative path>` that exists and hashes to the manifest checksum.
- `runImport` uses it before `copyViaPart`; a reused row keeps the visit it is already in (`insertImportedRecording` returns it unchanged, not counted as added). Notes and bookmarks still attach to it and dedupe (`insertNoteIfNew`, `insertFileMarkIfNew`).
- Only files laid out the same way (`media/<playlist>/<patient>/...`) are matched; a re-ordered export that renames paths copies again.
- Review: Blind Hunter skipped.
