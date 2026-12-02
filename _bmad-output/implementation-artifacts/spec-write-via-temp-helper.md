---
title: 'writeFileViaTemp: one tested helper for capture and in-place re-save writes'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

The capture/annotated-picture `.part` flow and the in-place re-save temp registration in `ipc/library.ts` had no test. Move both into one helper in `partFiles.ts` and test it. Behaviour is meant to stay the same.

</frozen-after-approval>

## Implementation Notes

- `partFiles.writeFileViaTemp(final, temp, bytes)`: register temp, write, rename over final; on failure the temp is removed/unregistered and the original error rethrown (so `writeNewPicture`'s `UNWRITABLE_CODES` fallback still sees `err.code`).
- Tests (real temp folders): only the final file remains and nothing stays registered; an in-place overwrite through a hidden temp; a failing rename leaves no temp and no registration.
- Review: Blind Hunter skipped.
