---
title: 'Arrow-key tablist navigation for main tabs and Settings sections'
type: 'bugfix'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `TabBar.tsx` and `SettingsModal.tsx`'s section tabs use `role="tablist"`/`role="tab"` but implement none of the keyboard pattern: no Left/Right/Home/End and no roving tabIndex (every tab is its own Tab stop). Settings also has no `role="tabpanel"` linked to its tabs.

**Approach:** Add a pure helper, `lib/tablistKeys.ts` `onTablistKeyDown(e, ids, current, select)`, with automatic activation: Left/Right wrap, Home/End jump, and focus follows the selection. Attach it to both tablists and give their tabs a roving `tabIndex` (0 on the selected tab, -1 elsewhere). Settings tabs get ids plus `aria-controls`, and its content area becomes `role="tabpanel"` labelled by the selected tab. TabBar's content panels live in `App.tsx` and are left unlinked.

</frozen-after-approval>

## Implementation Notes
- `lib/tablistKeys.ts` `onTablistKeyDown(e, { ids, current, tabElementId, activation, select })`: starts from the focused tab; moves focus by element id; ignores modified keys; guards empty/unknown; `preventDefault` + `stopPropagation` on handled keys so Stage's window shortcuts (frame step/seek) don't also fire.
- **Deviation from the frozen Approach:** the main TabBar uses **manual** activation (arrows move focus; Enter/Space selects), because switching main tabs unmounts the Player and loses unsaved drawings. Settings keeps automatic activation. A mouse click on a TabBar tab blurs it, so arrows go back to frame stepping.
- TabBar tabs: `id=main-tab-<id>` + `aria-controls`; App.tsx's content wrapper is `role="tabpanel"` (`main-tabpanel`). Settings tabpanel gets `tabIndex={0}` (the shortcuts panel has no focusable content).

## Spec Change Log

- BH1/BH2/BH3 → TabBar switched to manual activation and handled keys stop propagation. KEEP: roving tabIndex, Settings auto activation.

## Review Triage Log

- BH1 arrow on a focused tab also steps a frame (bubbles to Stage's window listener) -- medium, patched (stopPropagation).
- BH2 auto activation lets arrows leave the Player and lose drawings -- high, patched (manual activation + blur after mouse click).
- BH3 Settings tablist arrows seek the video behind the modal -- medium, patched (stopPropagation).
- BH4 modifier keys hijacked (Shift+←/→ seek) -- medium, patched.
- BH5 focus by DOM index -- low, patched (element ids).
- BH6 unknown current / empty ids -- low, patched.
- BH7 TabBar lacked tabpanel wiring -- low, patched.
- BH8 ledger not updated -- false: done at commit.
- BH9 Settings tabpanel not focusable for scrolling -- low, patched (`tabIndex={0}`).
- BH10 comment reflow / per-keydown ids -- low, patched (module constants).
- BH11 no test for the helper -- deferred into the Vitest item (next).
