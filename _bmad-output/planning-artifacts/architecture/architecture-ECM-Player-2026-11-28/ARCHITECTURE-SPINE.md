---
name: 'ECM Player'
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: 'strict two-process layered Electron app (main = domain/persistence, renderer = presentation/state, IPC is the only crossing)'
scope: 'Whole ECM Player app: Electron main/renderer architecture, IPC boundary, SQLite(sql.js) persistence, and the full feature surface shown in the UI mockup (library, playlists manager, converter, settings, search everything, bookmarks/marks, video notes, annotations, tags, patients/groups, linked folders, import/export, relink, resume, projector/compare).'
status: final
created: '2026-11-28'
updated: '2026-11-28'
binds: []
sources: ['AGENTS.md', 'resource docs/ECM Player mockup design.html', 'src/shared/types.ts', 'src/main/db.ts', 'src/renderer/src/state/store.ts']
companions: []
---

# Architecture Spine — ECM Player

## Design Paradigm

**Strict two-process layered Electron app.** The main process is the entire domain + persistence layer: SQLite (via sql.js), the filesystem, ffmpeg/dicom tooling, and every IPC handler. The renderer is presentation + client state only: React components plus exactly one zustand store. `window.api` (the `PreloadApi` contract in `src/shared/types.ts`, bound in `src/preload/index.ts`) is the *only* crossing between the two — the renderer never calls `ipcRenderer` directly and never touches Node/fs APIs. A secondary window (the Projector) is a thin mirror of the same renderer-side state, synced one-way from the main Stage via the same IPC bridge, not a third process with its own domain logic.

```mermaid
flowchart LR
    subgraph Renderer["Renderer process (presentation + state)"]
        UI["React components"] --> Store["one zustand store\n(state/store.ts)"]
        Store --> API["window.api\n(PreloadApi)"]
        Projector["Projector window\n(mirror only)"]
    end
    subgraph Main["Main process (domain + persistence)"]
        IPC["ipc/*.ts handlers\n(one file per domain)"] --> DB[("SQLite via sql.js")]
        IPC --> FS["Filesystem\n(scan, export, import, captures)"]
        IPC --> Media["ffmpeg / dicom-parser"]
    end
    API -->|invoke| IPC
    IPC -->|push events\n(onProgress/onSync)| API
    API -.->|pushSync| Projector
```

## Invariants & Rules

### AD-1 — Two-process boundary; `window.api` is the only crossing

- **Binds:** all
- **Prevents:** a component reaching for `ipcRenderer` or a Node API directly, which would silently bypass the typed contract and make the renderer untestable/unsandboxable independent of main.
- **Rule:** `[ADOPTED]` Every renderer→main call goes through `window.api`, typed by `PreloadApi` in `src/shared/types.ts`. Adding a call means updating `PreloadApi`, the preload binding, and the main-process handler together — never just one of the three. Every `BrowserWindow` (main window, Projector, and any future secondary window) is created with `contextIsolation: true` (the Electron default — never set to `false`) and `nodeIntegration: false`; `sandbox: false` is permitted only because the preload script itself needs Node APIs to build `window.api` — it does not relax context isolation. A new window copies an existing window's `webPreferences` block (or a shared factory function), never hand-rolls one.

### AD-2 — One IPC domain file per feature area

- **Binds:** all main-process features
- **Prevents:** two features' handlers landing in the same file (coupling unrelated domains) or one feature's handlers scattering across files (no single place to find them).
- **Rule:** `[ADOPTED]` Each feature area owns one `src/main/ipc/<domain>.ts` exporting `registerXHandlers()`, called once from `ipc/index.ts::registerAllIpcHandlers()`. Tags and Annotations (new, see AD-9/AD-10) each get their own domain file; a new feature never folds its handlers into an existing unrelated domain file.

### AD-3 — One renderer store; no shadow state

- **Binds:** renderer
- **Prevents:** a component keeping its own copy of server-owned data (e.g. a local `useState` mirroring `playlists`) that can drift from the store's copy.
- **Rule:** `[ADOPTED]` All client state — settings, patient tree, marks, video notes, tags, playlists/playlist tree, play queue, compare, resume prompt, modal-open flags — lives in the single zustand store (`state/store.ts`). Components read via `useAppStore` and call store actions; they never hold their own copy of anything the store already owns.

### AD-4 — Write-then-refetch; ephemeral UI state is exempt

- **Binds:** renderer store actions, any new persisted entity (Tags, Annotations)
- **Prevents:** an optimistic local patch of server-owned data silently diverging from what main/the DB actually persisted (two independently-built features could easily choose differently here — one optimistic, one not).
- **Rule:** Every store action that mutates persisted data calls `window.api` to mutate, then reloads the canonical state from main — never a speculative local patch. This is *not* a ban on local interaction state: an in-progress draw stroke, cursor position, or drag — anything that never touches the DB mid-interaction and is what gets mirrored live to the Projector — is transient render state, not server-owned data, and stays local until the user commits it (e.g. a capture/annotation save), at which point that commit follows this rule.

### AD-5 — sql.js, not a native driver; explicit persist-after-write

- **Binds:** `src/main/db.ts`, all persistence
- **Prevents:** reintroducing a native (node-gyp) dependency this machine can't build, or assuming SQLite writes are durable without the explicit export step.
- **Rule:** `[ADOPTED]` The DB stays sql.js (pure WASM, in-memory), exported and written to `userData/ecm-player.sqlite` via `persist()` after every mutating call. Never swapped for better-sqlite3 or another native driver.

### AD-6 — Fully air-gapped: zero outbound network calls, ever

- **Binds:** all
- **Prevents:** any future "harmless" network call (a version-check ping, crash telemetry, an update check) that would require proving, case by case, that it carries no patient/assessment data.
- **Rule:** The app makes no outbound network calls of any kind, in any process. AGENTS.md's "never transmit patient/assessment data off device" is strengthened here to an absolute: no network calls at all. Updates ship as a new installer, run manually by IT — there is no auto-update check.

### AD-7 — Plain error strings; no cross-cutting error taxonomy

- **Binds:** all IPC calls
- **Prevents:** a half-built global error-code convention (some handlers typed, most not) that's worse than no convention at all.
- **Rule:** `[ADOPTED]` IPC failures surface as a plain `Error.message` string, shown in a toast. There is no global error-code envelope. A screen that genuinely must branch on error kind (e.g. Relink, which already distinguishes "missing" from a normal failure via its own result shape) does so with a dedicated, local IPC result shape for that one case — never by inventing a shared error-code taxonomy other features are expected to adopt.

### AD-8 — A capture is a `recordings` row at save time, not after the next scan

- **Binds:** `library` ipc domain, `recordings` table, Tags, Annotations
- **Prevents:** a capture being untaggable, unbookmarkable, and unable to carry an Annotation until an unrelated `library:scan` happens to run and discover the PNG on disk.
- **Rule:** `saveCapture`, `saveAnnotatedFrame`, and `saveCompareFrame` insert a `recordings` row (`kind='image'`) in the same operation as writing the PNG, giving the capture a stable id immediately. This is a behavior change from today's disk-only write — the next scan must treat an already-tracked capture file as a no-op, not a duplicate import.

### AD-9 — Tags attach via one polymorphic join table, directly to domain entities (never through `marks`)

- **Binds:** Tags, `patients`, `recordings`, `video_notes`
- **Prevents:** (a) a separate join table per taggable entity (`mark_tags`, `video_note_tags`, …), forking the "how do I tag X" pattern every time a new taggable thing is added; (b) coupling Tags' lifecycle to Bookmarks' — if tags targeted a `marks` row, tagging an unbookmarked item would force either auto-creating a bookmark or inventing a tags-without-a-mark escape hatch, and un-bookmarking would have to decide whether it's also allowed to destroy that row's tags. Two features would end up silently co-owning one row.
- **Rule:** `tags(id, name, color)` + `tag_links(tag_id, target_kind, target_id)`, where `target_kind` is `'patient' | 'recording' | 'video_note'` — the same entities `marks.kind`/`ref_id` already targets, plus `video_note` for frame-level granularity. Tags attach directly to the patient/recording/video_note itself, independent of whether that item happens to be bookmarked; the UI may still only expose a "tag" action from the Bookmarks or Video Notes panel, but the data underneath never requires a `marks` row to exist. An `annotations` row is tagged by tagging its owning `recording` (AD-10 makes annotations 1:1 with a picture recording, so there's no separate `'annotation'` target_kind to maintain). Each entity's own delete handler (`marks.remove`, `videoNotes.remove`, `recordings` deletion via cascade) must delete its `tag_links` rows in the same operation — SQLite's declared foreign keys can't span a polymorphic column, so this cleanup is an application-level rule, not a DB-level `ON DELETE CASCADE`. Deleting a tag deletes every `tag_links` row referencing it. No `tag_links` row may outlive either side it names.

### AD-10 — Annotations are a persisted per-picture entity

- **Binds:** Annotations, `recordings` (kind='image'), export/import counts
- **Prevents:** annotations staying permanently baked into a PNG's pixels with no structured data behind them — which is what today's `saveAnnotatedFrame` does, and is why the mockup's "Annotations" export count (distinct from "Pictures") can't be produced today.
- **Rule:** `annotations(id, recording_id UNIQUE REFERENCES recordings(id) ON DELETE CASCADE, shapes_json, created_at, updated_at)` — at most one row per picture (`kind='image'`) recording, keyed to the capture's id from AD-8. It is optional, not automatic: `saveCapture` and `saveCompareFrame` insert their `recordings` row per AD-8 but never an `annotations` row — a plain capture or compare-save is a Picture, not an Annotation. An `annotations` row is created only the first time the user commits drawn shapes onto a picture (via `saveAnnotatedFrame`, called either at initial capture or later while viewing an existing picture). Editing an *already-annotated* picture's shapes updates that same `annotations` row in place (new `annotations:update(recordingId, shapesJson)` IPC call) and re-renders the same recording's PNG at its existing path — it never mints a second `recordings` row for the same picture. Live drawing on a *video* (not yet captured) stays ephemeral per AD-4; it only becomes a persisted Annotation when the user saves it as a capture.

### AD-11 — Converter concurrency is main-process-internal, projector-aware

- **Binds:** `converter` domain, `projector` domain (both main-process)
- **Prevents:** today's queue (`main/converter.ts`) is unconditionally sequential with no concurrency infrastructure at all — this AD is the target to build *toward*, not a guard on existing behavior. Without it, one builder adds parallelism with no projector awareness, another adds a projector-aware check with no defined interface to read it, and the two never agree on what happens when the projector opens mid-batch.
- **Rule:** The converter's job scheduler runs up to `min(2, floor(os.cpus().length / 2))` concurrent transcode jobs when the Projector window is closed, and exactly 1 when it is open. `main/ipc/projector.ts` exports a synchronous `isProjectorOpen(): boolean` getter (its open/closed state stops being a private unexported closure variable); the converter scheduler calls this getter only at the moment it is about to dequeue and start a new job — never the reverse, and never via a push event. The projector opening while jobs are already running does not pause or cancel any in-flight job; it only stops a second job from *starting* until either the first finishes or the projector closes.

### AD-12 — Packaging: electron-builder, Windows NSIS, no auto-update

- **Binds:** build/release process
- **Prevents:** shipping only via `electron-vite dev`/`preview` with no real install story, or silently adding electron-builder's auto-update feature (which would contradict AD-6).
- **Rule:** `electron-builder` (pinned `^26.18.0`) produces a Windows NSIS installer. Auto-update is explicitly disabled/unused — updates are a new installer, run manually by IT.

### AD-13 — `persist()` writes the SQLite file atomically

- **Binds:** `src/main/db.ts::persist()`
- **Prevents:** a crash or power loss mid-write leaving the sole store of all clinical bookmarks, notes, and annotations truncated or corrupted — today's `persist()` calls `writeFileSync` directly on the live file, with no recovery path.
- **Rule:** `[ASSUMPTION]` `persist()` writes the exported bytes to a temp file in the same directory, then atomically renames it over `ecm-player.sqlite` — never a direct in-place write to the live file. Flagged `[ASSUMPTION]` because it wasn't raised in coaching; it's a strict improvement with no real trade-off, so it's fixed here rather than deferred, but confirm before building.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Naming (DB ↔ TS) | DB columns `snake_case`; `PreloadApi`/store/TS fields `camelCase`; each domain's `src/main/*.ts` owns a `toX(row)` converter (e.g. `recordings.ts::toRecording`) — never hand-map the same row shape in two places. |
| IDs | `patients.id` is `TEXT` (externally/DICOM-derived); every other entity is `INTEGER PRIMARY KEY AUTOINCREMENT`. |
| Dates/times | Stored and transported as ISO `TEXT`; no `Date` objects cross the IPC boundary. |
| Error shape | Plain `Error.message` string (AD-7); no error-code envelope. |
| State & mutation | Write-then-refetch (AD-4); ephemeral interaction state stays local and untyped by the store's persisted-entity contract. |
| Config | A single `settings(key, value)` table behind the typed `AppSettings`/`AppSettingsUpdate` surface — a new setting is a new `AppSettings` field, never a bespoke table. |
| Network / telemetry | None, anywhere, ever (AD-6). |
| Auth | None — single local user per workstation, no login, no multi-tenant concept. |

## Stack

Two entries below (Electron, zustand) carry a governance flag because they were specifically raised and deferred during this architecture pass (see Deferred). The rest are accurate current pins but were **not individually audited for staleness** as part of this pass — several are in fact also behind current latest (electron-vite, TypeScript, Vite, React); that's a routine dependency-currency sweep, not an architectural decision, and is called out once under Deferred rather than flagged row-by-row here.

| Name | Version |
| --- | --- |
| Electron | `^33.4.11` *(governed: ~12 majors behind current 45.x — explicitly deferred, see Deferred)* |
| electron-vite | `^2.3.0` |
| electron-builder | `^26.18.0` *(new — packaging, AD-12; verified current latest)* |
| React / react-dom | `^18.3.1` |
| TypeScript | `^5.7.3` |
| Vite | `^5.4.21` |
| zustand | `^4.5.7` *(governed: one major behind 5.1.0 — explicitly deferred, see Deferred)* |
| sql.js | `^1.11.0` *(verified: the `sql-wasm-inline.js` build variant exists in the installed package — use it to avoid packaging/unpacking a separate `.wasm` asset under NSIS)* |
| dicom-parser | `^1.8.21` |
| ffmpeg-static / ffprobe-static | `^5.2.0` / `^3.1.0` |

## Structural Seed

```text
src/
  main/                  # domain + persistence (owns all I/O)
    db.ts                # sql.js wrapper, schema, migrate()
    scan.ts, ffmpeg.ts, dicom.ts, converter.ts, export.ts, import.ts, recordings.ts, playlists.ts
    ipc/                 # one file per domain (AD-2)
      library.ts, playback.ts, marks.ts, videoNotes.ts, settings.ts,
      playlists.ts, export.ts, converter.ts, projector.ts,
      tags.ts            # new (AD-9)
      annotations.ts      # new (AD-10)
      index.ts            # registerAllIpcHandlers()
  preload/
    index.ts              # window.api bindings, mirrors PreloadApi exactly
  renderer/src/
    components/           # presentation only, no business logic
    state/store.ts        # the one zustand store (AD-3)
  shared/
    types.ts               # PreloadApi + every shared entity shape
```

```mermaid
erDiagram
    patients ||--o{ assessments : has
    assessments ||--o{ recordings : contains
    recordings ||--o| annotations : "may have (kind=image)"
    recordings ||--o{ video_notes : "frame-anchored"
    playlists ||--o{ playlist_items : tree
    playlist_items }o--o| recordings : references
    playlist_items }o--o{ playlist_items : "parent_group_id (self)"
    marks }o--|| patients : "kind=patient"
    marks }o--|| recordings : "kind=file"
    tags ||--o{ tag_links : assigns
    tag_links }o--|| patients : "target_kind=patient"
    tag_links }o--|| recordings : "target_kind=recording"
    tag_links }o--|| video_notes : "target_kind=video_note"
```

## Capability → Architecture Map

| Area | Lives in | Governed by |
| --- | --- | --- |
| Library browsing, scan, patient tree | `main/scan.ts`, `main/ipc/library.ts`, `components/FileListPanel.tsx` | AD-1, AD-2, AD-8 |
| Captures (still frame / annotated frame / compare frame) | `main/ipc/library.ts` | AD-8, AD-10 |
| Playback / Stage / Transport / draw overlay | `components/Stage.tsx`, `components/Transport.tsx` | AD-1, AD-4 |
| Compare | `components/ComparePanel.tsx` | AD-1, AD-3 |
| Projector mirror window | `ProjectorWindow.tsx`, `main/ipc/projector.ts` | AD-1, AD-4, AD-11 |
| Bookmarks ("marks") | `main/ipc/marks.ts`, `components/SidePanel/Bookmarks.tsx` | AD-3, AD-4, AD-9 |
| Video notes | `main/ipc/videoNotes.ts`, `components/SidePanel/VideoNotes.tsx` | AD-3, AD-4, AD-9 |
| Tags (new) | `main/ipc/tags.ts` (new) — targets `patients`/`recordings`/`video_notes` directly, never `marks` | AD-9 |
| Annotations (new) | `main/ipc/annotations.ts` (new), `recordings` (kind=image) | AD-8, AD-10 |
| Playlists Manager (tree, groups, linked folders) | `main/playlists.ts`, `main/ipc/playlists.ts`, `components/Playlists/*` | AD-1, AD-2, AD-3, AD-4 |
| Search Everything | `components/SearchEverything.tsx` | AD-3 |
| Converter (transcode queue) | `main/converter.ts`, `main/ipc/converter.ts`, `components/Converter/*` | AD-2, AD-11 |
| Import / Export (whole-library package) | `main/import.ts`, `main/export.ts`, `main/ipc/export.ts` | AD-1, AD-2, AD-6 |
| Relink | `components/RelinkDialog.tsx` | AD-7 (local branch-on-kind exception) |
| Resume (playback position) | `components/ResumeDialog.tsx` | AD-1, AD-4 |
| Settings | `main/ipc/settings.ts`, `components/SettingsModal.tsx` | AD-3, Config convention |
| Packaging / distribution | `electron-builder` config (new) | AD-6, AD-12 |

## Deferred

- **Electron major-version upgrade (33.x → 45.x).** Confirmed out of scope for this pass; flagged as a real security-patch liability, not mere staleness. Revisit before wider clinical rollout or the next security review.
- **zustand v4 → v5 migration.** One major behind; migration described as moderate/mechanical. Deferred as low-urgency.
- **Routine dependency-currency sweep** (electron-vite — 4 majors behind, TypeScript — 2 majors behind, Vite — 3 majors behind, React/react-dom — 1 major behind, plus dicom-parser/ffmpeg-static/ffprobe-static, unaudited). Not individually governed by this spine; a plain `npm outdated` + upgrade pass is maintenance, not an architectural decision — unlike Electron/zustand above, which were specifically raised because they carry real migration risk this spine's author judged worth surfacing.
- **Code signing for the NSIS installer.** Not decided; electron-builder supports it when a certificate is available.
- **SQLite file backup/retention.** AD-13 makes a single `persist()` write crash-safe, but there is no periodic backup/retention strategy for `ecm-player.sqlite` beyond that single file — and per AD-6 (air-gapped) there is no cloud/network backup path available even if one were wanted. Revisit if data loss from e.g. disk failure (not just a bad write) becomes a real concern.
- **Logging/diagnostics strategy.** Not raised by this pass. Whatever is built must stay fully local (AD-6) — no remote log shipping, ever.
- **Whether editing a saved Annotation re-flattens the source PNG, or keeps the flattened image and the vector `shapes_json` independently editable.** A single-feature implementation detail, not a cross-unit divergence risk — left to the Annotations feature's own build.
- **Multi-workstation / shared-library sync.** Out of scope: each install is a single local workstation with its own local SQLite file and local data folder; AD-6 rules out any network-based sync.
- **A real error-code taxonomy**, if a future screen's UX genuinely needs to branch on failure kind beyond what AD-7's local-exception pattern (à la Relink) can express.
