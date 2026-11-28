- source_spec: `_bmad-output/implementation-artifacts/spec-remaining-mockup-polish.md`
  summary: TabBar.tsx and SideRail.tsx's active-state styling signals selection via color (plus a bottom-border/font-weight cue) only, same underlying pattern as the aria-pressed gap fixed for FileListPanel's pill/filter buttons in this spec, but using different ARIA semantics (`aria-current="page"` for SideRail's nav rail; TabBar is also tab-like).
  evidence: Found during investigation for the accessibility/interaction-consistency goal of spec-remaining-mockup-polish.md; named out of scope there to keep that spec's footprint to exactly what the original review findings called out (FileListPanel pills + SettingsModal tabs).

- source_spec: `_bmad-output/implementation-artifacts/spec-remaining-mockup-polish.md`
  summary: `src/main/scan.ts`'s main library-scan path (`scanLibrary`) still has its own separate, inline probe+thumbnail implementation (`scan.ts:143-179`) rather than the new shared `probeAndThumbnail()` helper this spec extracted into `recordings.ts` — a 4th duplicate site beyond the 3 this spec named. It already behaves slightly differently (a thumbnail failure there is reported as a "probe failed" skip even though probing itself succeeded, since it isn't wrapped in its own `.catch` the way `probeAndThumbnail` is), so the two implementations can keep drifting.
  evidence: Review finding (Verification Gap) on spec-remaining-mockup-polish.md — confirmed `scan.ts` was never one of the 3 sites this spec's Code Map named (`ensureRecordingForFile`, `insertRecordingForAssessment`, `importRecordingFile`); pre-existing duplication, not introduced by this story, outside its named scope.

- source_spec: `_bmad-output/implementation-artifacts/spec-remaining-mockup-polish.md`
  summary: No automated test asserts the Converter queue retention invariant added in this spec — that `trimFinishedJobs()` in `src/main/converter.ts` never prunes `error`-status jobs, only `done`/`skipped`/`canceled` ones beyond the most recent 50. A future edit to `FINISHED_STATUSES` or the pruning logic could silently start dropping failed conversions from the visible/resumable queue with nothing to catch it.
  evidence: Review finding (Verification Gap) on spec-remaining-mockup-polish.md, consistent with this project's pre-existing, previously-accepted convention of no test framework anywhere in its history.

- source_spec: `_bmad-output/implementation-artifacts/spec-remaining-mockup-polish.md`
  summary: No automated test verifies the Undo/restore round-trip this spec added (`restorePlaylistFromSnapshot`/`restorePlaylistItems` in `src/renderer/src/state/store.ts`) faithfully recreates a deleted playlist's full nested structure (groups, linked folders, recordings, ordering) from a snapshot.
  evidence: Review finding (Verification Gap) on spec-remaining-mockup-polish.md, consistent with this project's pre-existing, previously-accepted convention of no test framework anywhere in its history. Distinct from the specific silent-item-drop bug in `restorePlaylistItems` that this spec's review pass fixed directly (unmatched item shapes now recorded in `failures`).

- source_spec: `_bmad-output/implementation-artifacts/spec-remaining-mockup-polish.md`
  summary: `NewFromFolderDialog.tsx` (new in this spec) has no `role="dialog"`/`aria-modal`, no initial focus placement on open, and no Escape-to-close handling — the same category of accessibility gap this spec's menu-focus work fixed for `MoreToolsMenu.tsx`/the Playlists context menu, but modals weren't named in this spec's accessibility problem statement.
  evidence: Review finding (Blind Hunter) on spec-remaining-mockup-polish.md — real gap, but this spec's frozen Intent scoped the accessibility goal specifically to "menus ... and toggle-style buttons," never mentioning dialogs/modals, so it's routed here rather than patched into this spec.

- source_spec: `_bmad-output/implementation-artifacts/spec-siderail-nav-aria-current.md`
  summary: No `aria-controls`/`aria-owns` links each `SideRail.tsx` rail item to the `SidePanel` region it opens, and `SidePanel/index.tsx` itself has no role, landmark, heading, or live region when its content mounts/unmounts — opening or closing the side panel stays silent to assistive tech.
  evidence: Review finding (Blind Hunter) on spec-siderail-nav-aria-current.md — real and pre-existing (SidePanel/index.tsx untouched by that spec); that spec's frozen Intent committed only to fixing SideRail's mismatched tablist/tab roles, not to wiring the trigger-content association, so a full fix spans a second file and a broader panel-semantics decision.

- source_spec: `_bmad-output/implementation-artifacts/spec-siderail-nav-aria-current.md`
  summary: `SideRail.tsx` rail items (and the unrelated "Setup" item) are `div[role="button"]` with hand-rolled `onKeyDown` Enter/Space activation instead of native `<button>` elements, duplicating keyboard-activation logic that a real button gets for free.
  evidence: Review finding (Blind Hunter) on spec-siderail-nav-aria-current.md — pre-existing pattern predating that spec, left alone to keep its footprint to the ARIA-role/attribute fix it was scoped for.

- source_spec: `_bmad-output/implementation-artifacts/spec-siderail-nav-aria-current.md`
  summary: `*.tsbuildinfo` files (`tsconfig.node.tsbuildinfo`, `tsconfig.web.tsbuildinfo`) are tracked in git and keep showing up as modified/diffed on every local build, but `.gitignore` has no `*.tsbuildinfo` entry.
  evidence: Review finding (Blind Hunter) on spec-siderail-nav-aria-current.md — both files were already modified in the working tree before that spec's work began; unrelated repo-hygiene chore, not that spec's concern.

- source_spec: `_bmad-output/implementation-artifacts/spec-siderail-nav-aria-current.md`
  summary: `TabBar.tsx` and `SideRail.tsx` now intentionally use two different ARIA vocabularies for visually similar active-state controls — `role="tablist"`/`role="tab"`/`aria-selected` for `TabBar` vs. `nav`/`role="button"`/`aria-current`+`aria-expanded` for `SideRail`. Correct per each component's actual behavior (`TabBar.setTab` always leaves exactly one selected; `SideRail.togglePanel` can deselect all), but worth flagging so a future pass doesn't "fix" one to match the other incorrectly.
  evidence: Review finding (Blind Hunter) on spec-siderail-nav-aria-current.md — not a defect, a documentation note to prevent a future regression.

- source_spec: `_bmad-output/implementation-artifacts/spec-sidepanel-aria-controls-landmark.md`
  summary: Opening/closing `SidePanel` via a `SideRail.tsx` rail item moves no focus and announces nothing live — a keyboard/screen-reader user only discovers the new `role="region"` landmark by separately invoking landmark/rotor navigation after activating the toggle.
  evidence: Review finding (Blind Hunter) on spec-sidepanel-aria-controls-landmark.md — real, but that spec's frozen Intent explicitly scoped the fix to the landmark + `aria-controls` link and named live-announcement/focus-management as a further enhancement not pursued there.

- source_spec: `_bmad-output/implementation-artifacts/spec-sidepanel-aria-controls-landmark.md`
  summary: The "Setup" button in `SideRail.tsx` follows the same interactive-toggle pattern as the 4 rail items (toggles an overlay via `openSettings()`) but has none of their ARIA wiring — no `aria-expanded`, `aria-controls`, or `aria-haspopup` linking it to the Settings modal it opens.
  evidence: Review finding (Blind Hunter) on spec-sidepanel-aria-controls-landmark.md — real, same bug class as the rail items, but the Settings button and modal were untouched by both this spec and the prior spec-siderail-nav-aria-current.md, so out of each one's named scope.

- source_spec: `_bmad-output/implementation-artifacts/spec-gitignore-tsbuildinfo.md`
  summary: Whether BMAD tooling output under `_bmad-output/` (planning-artifacts, implementation-artifacts specs) belongs in this repo's git history at all is undecided — it currently sits untracked and unaddressed, so it keeps showing as clutter in `git status` for whoever picks this up next.
  evidence: Review finding (Blind Hunter) on spec-gitignore-tsbuildinfo.md — real question surfaced while fixing the adjacent `.gitignore`/`tsbuildinfo` tracking issue, but deciding whether to track, ignore, or relocate an entire output tree is a bigger call than that chore's named scope, and only the human can say whether these artifacts should be versioned.

- source_spec: `_bmad-output/implementation-artifacts/spec-new-from-folder-dialog-a11y.md`
  summary: `NewFromFolderDialog.tsx` has no focus trap/containment (Tab/Shift+Tab can still move focus to controls behind the overlay — nothing marks the rest of the app `inert`/`aria-hidden`, and there's no focus-cycling), no `aria-live`/`role="status"`/`role="alert"` on its async "Scanning folder…"/media-count/error text, and no `aria-busy` or button-text feedback while `busy` is true.
  evidence: Review finding (Blind Hunter) on spec-new-from-folder-dialog-a11y.md — all real, but none were caused or exposed by this spec's named fix (role="dialog"/aria-modal/aria-labelledby, initial focus, Escape-to-close); a full focus trap in particular is a bigger feature (likely needs a shared helper if applied to every modal in the app) rather than a simple correction.

- source_spec: `_bmad-output/implementation-artifacts/spec-new-from-folder-dialog-a11y.md`
  summary: Sibling modals `AddVideosModal.tsx`, `ExportModal.tsx`, and `SettingsModal.tsx` (same accessibility-gap category as `NewFromFolderDialog.tsx` before this spec) still lack `role="dialog"`/`aria-modal`/`aria-labelledby`/Escape-to-close, and rely on a visible "✕" icon button instead — keyboard/AT behavior now differs dialog-to-dialog within the same app area.
  evidence: Review finding (Blind Hunter) on spec-new-from-folder-dialog-a11y.md — real, same bug class as the fix just applied, but this spec's frozen Intent named only `NewFromFolderDialog.tsx` (the file the original deferred-work entry called out); the other three are untouched by it and would each need their own review of layout/close-button conventions before patching.

- source_spec: `_bmad-output/implementation-artifacts/spec-siderail-setup-button-aria.md`
  summary: `SideRail.tsx`'s Setup button now has `aria-haspopup="dialog"`/`aria-controls` pointing at `SettingsModal`'s panel (`SETTINGS_MODAL_ID`), but — on top of the already-logged gap that `SettingsModal.tsx` itself lacks `role="dialog"`/`aria-modal` (see the entry above for this file plus `AddVideosModal.tsx`/`ExportModal.tsx`) — the association is one-directional: the Setup button has no `id` for `SettingsModal` to reference back via `aria-labelledby`, unlike the 4 rail items/`SidePanel` pair which label each other bidirectionally (`sideRailItemId` / `SidePanel`'s `aria-labelledby`).
  evidence: Review finding (Blind Hunter) on spec-siderail-setup-button-aria.md — real, but giving `SettingsModal` full dialog semantics (role/aria-modal/labelledby/focus management, matching the `NewFromFolderDialog.tsx` precedent) is the same larger scope as the entry already logged for it above, not a simple addition to this spec's named `aria-expanded`/`aria-controls`/`aria-haspopup` fix.

- source_spec: `_bmad-output/implementation-artifacts/spec-siderail-native-buttons.md`
  summary: `SideRail.tsx`'s 5 rail/Setup items are now native `<button>` elements, which (unlike the `div[role="button"]` they replaced) are form controls subject to the CSS Forced Colors spec — in Windows High Contrast mode, Chromium overrides their author `background`/`color` with system colors, which would wipe out the active-item tint (`rgba(47,163,191,.12)`/`--accent-light`) and the Setup button's `background: 'transparent'`.
  evidence: Review finding (Blind Hunter) on spec-siderail-native-buttons.md — real and caused by this change (the prior `div` markup was unaffected by forced colors), but whether to override with `forced-color-adjust: none` is a genuine accessibility trade-off (forcing custom colors back can itself work against users who rely on forced-colors mode) that needs testing in that mode to decide correctly, which isn't available in this environment; the active state also still has a non-color cue (`aria-current`, bold label) so no information is fully lost either way.
