---
title: 'SideRail Setup button ARIA wiring'
type: 'bugfix'
created: '2026-11-28'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The "Setup" button in `SideRail.tsx` follows the same interactive-toggle pattern as the 4 rail items (toggles an overlay via `openSettings()`) but has none of their ARIA wiring — no `aria-expanded`, `aria-controls`, or `aria-haspopup` linking it to the Settings modal it opens.

**Approach:** Add `aria-haspopup="dialog"`, `aria-expanded={settingsOpen}`, and `aria-controls` (pointing at a new exported id on `SettingsModal`'s panel) to the Setup button, matching the pattern the 4 rail items already use for `SidePanel`.

</frozen-after-approval>

## Implementation Notes

- `src/main/../SettingsModal.tsx`: exported `SETTINGS_MODAL_ID` and put it on the modal's panel div.
- `src/renderer/src/components/SideRail.tsx`: subscribed to `settingsOpen`, added `aria-haspopup="dialog"`, `aria-expanded={settingsOpen}`, `aria-controls={settingsOpen ? SETTINGS_MODAL_ID : undefined}` on the Setup button.
- Typecheck: `npx tsc --noEmit -p tsconfig.web.json` passes clean.

## Review Triage Log

- Deferred-work ledger entry that named this gap wasn't removed after the fix — expected: this ledger is append-only by this project's established convention (entries are never edited/removed in-place). **rejected** (not a defect).
- `aria-haspopup`/`aria-controls` now point at `SettingsModal`'s panel, which itself still lacks `role="dialog"`/`aria-modal`, and the Setup button has no `id` for the panel to label back via `aria-labelledby` (asymmetric vs. the 4 rail items/`SidePanel` pair) — real, but giving `SettingsModal` full dialog semantics (role, labelledby, focus management) is the same scope as the already-logged `SettingsModal`/`AddVideosModal`/`ExportModal` deferred entry, not a simple addition here. **defer** (logged, with a pointer back to the existing entry).
- `settingsOpen` is global store state and Settings can also be opened via the `?`/Ctrl+H shortcut, so the Setup button's `aria-expanded` reflects the panel's open state regardless of which control opened it — correct ARIA usage (aria-expanded describes the controlled region's state, not trigger provenance), consistent with how a toggle button is expected to behave when multiple triggers exist. **rejected** (not a defect).

