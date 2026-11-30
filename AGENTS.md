<!-- bmad:context -->
<!-- Verified 2026-11-30 against a7a7cd4. Managed by bmad-project-context; edits inside this block are replaced on refresh. Keep anything you want preserved outside the markers. -->

## ECM Player

Cardiac video review desktop app: browse patient folders, play/transcode recordings, bookmark and annotate, and organize playlists. Electron (electron-vite) + React 18 renderer, TypeScript throughout, zustand for renderer state. Intended behaviour is the user guide, `resource docs/ECM Player — User Introduction.md` (specs and commits cite its sections as "guide §N"; PDF alongside). Architecture decisions ("AD-N") are in `_bmad-output/planning-artifacts/architecture/architecture-ECM-Player-2026-11-28/ARCHITECTURE-SPINE.md`; specs and the deferred-work ledger are in `_bmad-output/implementation-artifacts/`.

## Policy

- Never add telemetry, analytics, or any network call that could transmit patient or assessment data off the device — it stays in the local SQLite file only.

## Where things are

- Main process: `src/main/` — `db.ts` (SQLite), `ffmpeg.ts` (probe/transcode/thumbnail), `scan.ts` (library import), `ipc/*.ts` (one file per IPC domain, registered in `ipc/index.ts`).
- Renderer: `src/renderer/src/` — components in `components/`, state in `state/store.ts`.
- Shared contract: `src/shared/types.ts` — also where the renderer-to-main API surface (`PreloadApi`) is declared.

## Running and verifying

- `npm test` (Vitest) does not typecheck — also run `npm run typecheck` before calling work done.

## Conventions that differ from defaults

- Renderer never calls `ipcRenderer` directly — all main↔renderer calls go through `window.api` (`src/preload/index.ts`), typed by `PreloadApi` in `src/shared/types.ts`. Adding a call means updating that type, the preload binding, and the handler in `src/main/ipc/`.
- DB is sql.js (WASM), not better-sqlite3 — this machine has no native (node-gyp) build toolchain. It's an in-memory database persisted to disk after every write (`src/main/db.ts`); don't swap it for a native driver.
- Tests are unit tests of pure logic only: colocated `src/**/*.test.ts`, `node` environment, no jsdom/React Testing Library/Electron. To test UI behaviour, extract the logic into a pure module (as in `src/renderer/src/lib/`) and test that.

<!-- /bmad:context -->
