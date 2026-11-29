---
title: 'Three-step first-run tips pointing at the main controls'
type: 'feature'
created: '2026-11-29'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Guide §1 (Pictures 1–2): "The first time you open the app, three short tips point to the main controls. Click **Next** to read them or **Skip tips** to close them. You can see them again in Settings › General." Today it's one static banner line with a "Got it" button.

**Approach:** Add a new `FirstRunTour.tsx`, rendered in App instead of the banner: three non-modal callouts (`role="dialog"`, labelled and described) anchored to live controls through `data-tour` attributes on the Search everything button, the side menu and the file list. Each draws a highlight ring around its control and has Tip N of 3, Next / Skip tips (Done on the last), and Escape to skip. Positions follow resizes, and a step whose control isn't on screen is skipped. Finishing or skipping sets `firstRunTips` off. Settings › General "Show tips again" re-enables it, switches to the Player and closes Settings so the tips are visible.

</frozen-after-approval>

## Implementation Notes
- `FirstRunTour.tsx` (replaces the banner): three always-present Player-screen anchors — Search everything, side menu, Import/Export (`data-tour` attributes) — so it's always "Tip N of 3". Highlight ring + card; target tracked in an effect (MutationObserver, resize, scroll); placement from the pure, tested `lib/placeCard.ts` (below → right → left, measured, on screen). Hidden while any modal dialog is open; never takes focus; Escape dismisses from anywhere while shown; save failures toast.
- Store `tipsReplay`/`replayTips()` — Settings › "Show tips again" restarts at tip 1 (and closes Settings, switching to the Player). Settings row description updated.
- Spec deviation: the third tip points at Import/Export rather than the file list (the file list isn't rendered until a patient is chosen, so on a true first run that tip would be lost).

## Spec Change Log

- Review BH2/BH3/BH12 → anchors changed to always-present controls. KEEP: three tips, Next / Skip tips, replay from Settings.

## Review Triage Log

- BH1 dead code in App -- low, patched.
- BH2 file-list tip never shows on first run -- medium, patched (Import/Export tip instead).
- BH3 DOM read during render; stale step list -- medium, patched (effect + observers).
- BH4 highlight drift on layout changes -- low, patched.
- BH5 bad placement near left edge / tall targets -- medium, patched (`placeCard`, tested).
- BH6 tour floats above modals -- medium, patched (hidden while a modal is open; z-index lowered).
- BH7 focus stolen, not restored -- low, patched (no focus taken).
- BH8 Escape only inside the card -- low, patched.
- BH9 "Show tips again" doesn't restart -- low, patched (replay nonce).
- BH10 checkbox/button mismatch -- low, rejected.
- BH11 Import/Export tip dropped -- low, patched.
- BH12 index/step-list desync -- resolved by fixed steps.
- BH13 no tests -- patched for placement.
- BH14 finish errors ignored -- low, patched.
