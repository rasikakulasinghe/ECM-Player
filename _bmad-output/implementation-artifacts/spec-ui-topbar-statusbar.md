---
title: 'UI-1 two-row top bar and UI-8 status bar'
type: 'feature'
route: 'oneshot'
status: 'done'
date: '2026-12-02'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human revises">

## Intent

BUG-REVIEW UI-1 (title strip + navigation row) and UI-8 (status bar text), per the user guide.

</frozen-after-approval>

## Implementation Notes

- `TitleBar.tsx`: row 1 (28 px, drag region): logo, ECM Player, tagline, window buttons. Row 2 (`--navbar-height` 46 px): tabs, search straight after the Converter tab, Import…/Export…, divider, gear. Every control in row 2 is `no-drag`.
- `TabBar.tsx`: 26 px icon tiles, accent-filled when active, 2 px underline kept.
- `App.tsx` (UI-8): left side shows the selected recording's visit folder (masked via `Masked`), else the data folder; "ecm-player.sqlite connected" moved to the dot's tooltip; player hint is `Space play · ←/→ frame · C capture · Ctrl+D compare · Ctrl+K search · ? shortcuts`.
- Verified by launching the built app (empty temp profile, remote debugging): renders, sandboxed preload API present, settings dialog opens, screenshot checked. UI-9 comparison with the guide pictures not done.
- Review: Blind Hunter skipped.
