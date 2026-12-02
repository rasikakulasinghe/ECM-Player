---
title: 'WP-4: Electron hardening and untrusted input'
type: 'bugfix'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

Fix BUG-REVIEW WP-4: A-16 (openExternal allow-list, will-navigate/window-open guards, CSP, sandbox), A-44 (sender checks, reduced projector preload), A-43 (frame/pngData validation), V-12 (DICOMDIR traversal), A-56 (remove `annotations:update`).

</frozen-after-approval>

## Implementation Notes

- `navGuard.ts` (tested): `isAllowedExternalUrl` (https/mailto), `isOwnPage`. Used by both windows' `will-navigate` and the main window's open handler; projector denies all window opens.
- `sandbox: true` on both windows. New `src/preload/projector.ts` (settings.get, library.getRecording/getPatientTree, playback.preview/cancelPreview, projector.onSync); `electron.vite.config.ts` builds two preload entries. Projector window loads `preload/projector.js`.
- CSP injected into `index.html` for the production build only (Vite plugin `ecm-csp`; dev HMR needs inline scripts).
- `window:*` and `projector:toggle|setBlank|sync` ignore senders other than the main window.
- `captureInput.ts` (tested) `assertFrame`/`assertPngData` in the three capture handlers.
- `dicom.resolveReferencedFile`: `isSafeRelativePath` + split on both separators + `isOutside`.
- Removed `annotations:update` (handler, preload binding, `PreloadApi`).
- Verified: typecheck, tests, `electron-vite build` (two preload bundles, CSP in built index.html). Not run in a live window: sandbox + reduced preload should be checked by opening the app and the projector once.
- Review: Blind Hunter skipped.
