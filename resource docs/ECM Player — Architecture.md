# ECM Player — Architecture

How ECM Player is built, and why. Written from the code of version 0.1.0 (`develop` at `5f9e8de`, 24 December 2026).

- **Who it is for:** developers changing the app.
- **What the app should do** is in the [User Introduction](<ECM Player — User Introduction.md>). Code comments and commits cite it as "guide §N".
- **How to build and ship it** is in the [Build and Deploy Guide](<ECM Player — Build and Deploy Guide.md>).
- **When this document and the code disagree, the code is right.** Please correct the document in the same change.

## Contents

1. [Overview](#1-overview)
2. [Principles](#2-principles)
3. [Technology](#3-technology)
4. [Processes and windows](#4-processes-and-windows)
5. [Source layout](#5-source-layout)
6. [Communication between processes](#6-communication-between-processes)
7. [Data on disk](#7-data-on-disk)
8. [Database](#8-database)
9. [Library: sources, scanning and missing files](#9-library-sources-scanning-and-missing-files)
10. [Playback and media](#10-playback-and-media)
11. [Captures, drawings and annotations](#11-captures-drawings-and-annotations)
12. [Compare](#12-compare)
13. [Projector](#13-projector)
14. [Playlists, Play all and drop to play](#14-playlists-play-all-and-drop-to-play)
15. [Export](#15-export)
16. [Import](#16-import)
17. [Converter](#17-converter)
18. [DICOM](#18-dicom)
19. [Renderer](#19-renderer)
20. [Privacy](#20-privacy)
21. [Security](#21-security)
22. [Safe file writing](#22-safe-file-writing)
23. [Concurrency and cancellation](#23-concurrency-and-cancellation)
24. [Error handling and recovery](#24-error-handling-and-recovery)
25. [Testing](#25-testing)
26. [Build and packaging](#26-build-and-packaging)
27. [Design decisions](#27-design-decisions)
28. [Known limits and open work](#28-known-limits-and-open-work)
29. [How to make common changes](#29-how-to-make-common-changes)
30. [Open findings](#30-open-findings)

---

## 1. Overview

ECM Player (Echo Cath Media Player) is a Windows desktop app for reviewing heart videos: echocardiography and cardiac catheterisation. It lists patients from folders on disk, plays and compares recordings, saves drawings and notes, organises playlists, mirrors to a projector, converts files (including DICOM discs) and moves teaching sets between computers as folders.

It runs entirely on one computer. There is no server, account or network service.

```mermaid
flowchart LR
  user([Clinician or teacher])
  audience([Audience])
  subgraph pc[Windows PC]
    app[ECM Player]
    data[(App data folder<br/>library, cache, drawing bases)]
    ff[ffmpeg and ffprobe<br/>bundled programs]
  end
  sources[/Source folders<br/>patient recordings/]
  disc[/DICOM disc or folder/]
  pkg[/Export package<br/>USB stick or shared folder/]

  user --> app
  app -->|second screen| audience
  app <--> data
  app --> ff
  sources -->|read; captures and converted copies written beside| app
  disc -->|read| app
  app <-->|export and import| pkg
```

**Recordings stay where they are.** The library stores paths and details, not copies of the videos. The app never changes an original recording. It does add new files (captures, converted copies) to patient folders.

## 2. Principles

These rules shape most of the code. The rest of the document refers back to them.

| Principle | What it means in the code |
| --- | --- |
| Patient data stays on the device | No network calls or telemetry. A strict content policy blocks remote origins (§21). |
| Never lose the user's work | Saved work is not deleted without asking. Damaged database files are renamed, not removed (§8, §9). |
| Never leave a half-written file | Outputs are written under a temporary name and then renamed (§22). |
| Hide names by default when unsure | Names stay hidden until settings load. The main process checks the stored setting itself (§20). |
| Refuse rather than guess | A DICOM series that can't be decoded correctly fails with a clear message. A file whose tags can't be cleaned is left out of a hidden-names export (§15, §18). |
| "Can't tell" is not "gone" | A file counts as missing only on positive proof, so an unplugged drive hides nothing (§9). |
| Put rules in pure modules | Logic lives in files without Electron, React or DOM needs, so it can be unit-tested (§25). |

## 3. Technology

| Part | Choice | Notes |
| --- | --- | --- |
| Shell | Electron 33 | Out of security support; upgrade is planned (§28) |
| Bundling | electron-vite 2, Vite 5 | Three bundles: main, preload, renderer |
| Interface | React 18, zustand 4 | One store; CSS variables plus inline styles |
| Language | TypeScript 5.7 | Separate projects for Node and web code |
| Database | sql.js (SQLite as WebAssembly) | In memory, saved to one file. No native build tools needed |
| Media | `ffmpeg-static`, `ffprobe-static` | Bundled programs, run as child processes |
| DICOM | `dicom-parser` plus own decoders | RLE and lossless JPEG are decoded in TypeScript |
| Tests | Vitest 2 | Node environment, pure logic only |
| Installer | electron-builder 25 (NSIS) | Windows x64, per user |

Approximate size, without tests and styles:

| Folder | Files | Lines |
| --- | --- | --- |
| `src/main` | 103 | 13,200 |
| `src/renderer` | 108 | 19,200 |
| `src/shared` | 9 | 1,500 |
| `src/preload` | 3 | 400 |

## 4. Processes and windows

```mermaid
flowchart TB
  subgraph main[Main process, Node.js]
    ipc[IPC handlers<br/>src/main/ipc]
    domain[Domain modules<br/>src/main]
    db[(sql.js database<br/>in memory)]
    ipc --> domain --> db
  end
  subgraph mw[Main window, sandboxed]
    p1[preload/index.ts<br/>window.api]
    app[App.tsx and store]
    app --> p1
  end
  subgraph pw[Projector window, sandboxed]
    p2[preload/projector.ts<br/>reduced window.api]
    proj[ProjectorWindow.tsx]
    proj --> p2
  end
  child[ffmpeg and ffprobe<br/>child processes]
  p1 <--> ipc
  p2 <--> ipc
  domain --> child
  db -->|saved after each write| file[(ecm-player.sqlite)]
```

Both windows load the same renderer bundle. `src/renderer/src/main.tsx` shows `ProjectorWindow` when the address carries `?projector=1`, otherwise `App`.

### Main window

1360×900, at least 1040×700, without a system frame: the app draws its own title bar. It is created in `src/main/index.ts`.

### Startup

1. Take the single-instance lock. A second launch focuses the first window instead.
2. `initDb` loads the library, recovering it if needed (§8).
3. Mark imported packages whose folder has gone (in the background).
4. Release files borrowed for compare that were left by a crash (§12).
5. Remove drawing base pictures that no row uses. This is skipped while an unreadable save is being kept, since that save might list them.
6. Remove unfinished outputs and stale cache files (§22).
7. Allow only the `fullscreen` permission.
8. Register all IPC handlers.
9. Create the window.
10. Repair missing thumbnails, then tell the renderer.

If startup fails, an error box is shown and the app quits. A database recovery notice is shown once the page has loaded.

In the renderer, `App.tsx` then loads settings, patients, marks and playlists. One failing load doesn't stop the others (`lib/startupLoads.ts`). The missing-files check follows.

### Closing

```mermaid
sequenceDiagram
  participant U as User
  participant M as Main process
  participant R as Main window
  U->>M: Close window
  M->>R: window:closeRequested
  R->>M: window:closeAck
  Note over M: Without an answer in 5 s,<br/>the window closes anyway
  R->>R: Unsaved drawings? Save, Discard or Cancel
  R->>M: window:confirmClose
  M->>M: Converter, transfer or disc copy running?<br/>Ask "Work is still running"
  M->>M: Quit cleanup
```

The handshake is skipped when the page has crashed or stopped responding, and when Windows is ending the session. Electron does not send `before-quit` when Windows shuts down, so the cleanup below is likely skipped then (N60).

**Quit cleanup** (`before-quit`):

1. Stop disc copies. Stop the converter, keeping its jobs so they can be resumed next time.
2. Wait for converter runs (up to 10 s), disc copies (3 s) and transfers (10 s).
3. Save the database.
4. Remove unfinished outputs and temporary disc copies.

Closing the main window also closes the projector.

## 5. Source layout

```text
src/
  main/        Electron main process: files, database, ffmpeg, windows
    ipc/       One file per IPC domain, registered in ipc/index.ts
  preload/     The only bridge between windows and the main process
  renderer/    React interface
    src/components/   Screens, panels and dialogs
    src/lib/          Pure rules and small hooks
    src/state/        The zustand store and its helpers
    src/styles/       theme.css
  shared/      Types and rules used on both sides
build/         Icon and the afterPack packaging hook
resource docs/ User guide, build guide, this document
```

Import aliases: `@shared` is `src/shared`, `@renderer` is `src/renderer/src`.

### Main process modules

| Area | Modules |
| --- | --- |
| App shell | `index.ts`, `navGuard.ts`, `permissions.ts`, `safeSend.ts`, `is-dev.ts` |
| Database | `db.ts`, `dbWrap.ts`, `dbFile.ts`, `dbSchema.ts`, `persistRetry.ts`, `settingsCodec.ts` |
| Library | `scan.ts`, `scanSources.ts`, `scanSkip.ts`, `patientFolders.ts`, `nameParse.ts`, `recordingRows.ts`, `recordings.ts`, `sourceFolders.ts`, `patientTree.ts`, `missingFiles.ts` |
| Adding files | `diskImport.ts`, `importVisits.ts`, `droppedPaths.ts`, `folderWalk.ts`, `folderSearch.ts`, `borrowed.ts` |
| Media | `ffmpeg.ts`, `ffmpegExec.ts`, `ffmpegProgress.ts`, `watchedRun.ts`, `probeParse.ts`, `playableSource.ts`, `cacheWrite.ts`, `thumbRepair.ts`, `failureMemo.ts`, `mediaTypes.ts`, `previewRegistry.ts` |
| Captures and drawings | `annotations.ts`, `annotationBases.ts`, `annotationConflict.ts`, `annotationThumb.ts`, `captureInput.ts`, `captureDelete.ts`, `pictureFolders.ts`, `pictureWrite.ts`, `saveOutcome.ts` |
| Playlists | `playlists.ts`, `playlistRows.ts`, `playlistTree.ts` |
| Export | `export.ts`, `exportNaming.ts`, `exportMarks.ts`, `exportClean.ts`, `pictureClean.ts` |
| Import | `import.ts`, `importShape.ts`, `importDedupe.ts`, `importIds.ts`, `packagePaths.ts` |
| Converter | `converter.ts`, `converterPlan.ts`, `converterFinish.ts`, `converterStop.ts`, `converterSchedule.ts`, `converterIdle.ts`, `converterName.ts`, `converterOutput.ts`, `converterRetention.ts`, `converterFormat.ts`, `converterSources.ts` |
| DICOM | `dicom.ts`, `dicomDir.ts`, `dicomRefs.ts`, `dicomHeader.ts`, `dicomPixels.ts`, `dicomCodecs.ts`, `dicomClips.ts`, `dicomIdentity.ts`, `discCopy.ts`, `discCopies.ts` |
| Projector | `ipc/projector.ts`, `projectorRelay.ts`, `projectorHeader.ts` |
| Shared helpers | `partFiles.ts`, `partials.ts`, `renameRetry.ts`, `writeAll.ts`, `pathKey.ts`, `singleFlight.ts`, `mapLimit.ts` |

## 6. Communication between processes

The renderer never uses `ipcRenderer`. It calls `window.api`, defined in the preload and typed by `PreloadApi` in `src/shared/types.ts`.

```mermaid
flowchart LR
  c[Component or store] -->|window.api.library.scan| p[preload/index.ts]
  p -->|invoke library:scan| h[ipc/library.ts]
  h --> d[scanSources.ts, scan.ts]
  h -.->|push: library:thumbnailsRepaired| p
```

A call has four parts: the type, the preload binding, the handler, and its use. `ipcChannels.test.ts` checks that every channel used in a preload exists in the main process, and that every handler can be reached.

### Channels

| Domain | Calls | Pushed to the window |
| --- | --- | --- |
| `library` | scan, checkMissing, deleteMissing, keepMissing, setOpenRecordings, shownRecordingIds, isSaveFailing, getPatientNames, getPatientTree, setStudyType, getRecording, saveCapture, saveAnnotatedFrame, saveCompareFrame, deleteCapture, importFiles, addPaths, dropToPlay, releaseBorrowed, keepBorrowed, searchFolders, defaultSearchFolders | thumbnailsRepaired, saveFailing |
| `playback` | ensurePlayable, preview, cancelPreview | |
| `annotations` | get | |
| `marks` | list, add, update, remove | |
| `videoNotes` | list, listAll, add, update, setFrame, remove | |
| `playlists` | list, getTree, create, rename, remove, addRecording, insertRecordingAfter, addGroup, renameItem, removeItem, restoreItems, moveItem, moveItemToGroup, addLinkedFolder, rescanLinkedFolder, previewFolder, selectFolder, clearNewBadges, relinkFolder, findRelinkCandidates | |
| `export` | estimate, selectDestination, preflight, run | progress |
| `import` | selectPackageFolder, verify, resolveConflicts, defaultCopyTo, selectCopyTo, run, relink | progress |
| `converter` | listEncoders, readDicomDir, selectSources, sourceDetails, selectDestination, enqueue, pauseJob, resumeJob, cancelJob, removeJob, pauseAll, cancelAll, clearFinished, openOutput, showOutputInFolder, copyDiscToTemp, cancelDiscCopy, getJobs, getQueueState, clearQueueState | progress, discCopyProgress |
| `settings` | get, update, setResume, addSourceFolder, removeSourceFolder, restoreSourceFolder, pickFolder | |
| `projector` | open, close, isOpen, setBlank, sync, headerFor, settings | closed |
| `window` | minimize, maximize, isMaximized, close, closeGuardReady, closeAck, confirmClose | closeRequested, maximizedChanged |

The `import` handlers are in `ipc/export.ts`. The `window` handlers are in `index.ts`.

### Rules for handlers

- **Check what arrives.** Ids, paths, picture bytes and shape lists are checked before use (`captureInput.ts`, `isPathList` in `droppedPaths.ts`).
- **Check who sent it.** Window and projector controls accept only the main window (`fromMainWindow`, `fromMain`).
- **Send with `safeSend`.** It never throws when a window has closed.
- **Expect early events.** A push can arrive before the page listens. The preload remembers thumbnail repairs and the last projector sync, and asks once whether saves are failing.

### Long-running work

Calls that take a while report progress through pushed events. The converter's `enqueue` returns at once and its queue runs on its own. Export and import resolve when they finish.

## 7. Data on disk

App data is in `%APPDATA%\ecm-player\`:

| Path | Contents |
| --- | --- |
| `ecm-player.sqlite` | The library: patients, recordings, notes, playlists, settings |
| `ecm-player.sqlite.tmp` | A save in progress |
| `ecm-player.sqlite.bak` | The save before the current one |
| `ecm-player.sqlite.corrupt-<time>` | A damaged file, kept for recovery |
| `ecm-player.sqlite.unread-<time>` | A save that couldn't be read, kept for recovery |
| `images\` | Captures, only when no patient or source folder can be written to |
| `annotation-bases\<uuid>.png` | Clean pictures under saved drawings |
| `ecm-media-cache\` | Playback copies (`.mp4`) and thumbnails (`.thumb.jpg`). Can be rebuilt |
| `partial-outputs.json` | Unfinished outputs to remove after a crash |

Elsewhere:

| Path | Contents |
| --- | --- |
| Visit folder, its `images` folder, or the source's `images` folder | Captures and annotated pictures |
| Patient's folder, or `<first source>\Converted` | Converted copies |
| `<first source>\_Imported\<export id>\` | Imported files, unless another folder is chosen |
| `%TEMP%\ecm-player-converter\` | Intermediate files while converting DICOM |
| `%TEMP%\ecm-player-dicom-disc\` | Temporary copies of discs |
| Browser storage | Recently opened recordings and the Files panel's layout only |

The cache folder is not called `cache` because Chromium owns `Cache` in the same place and empties it at startup.

## 8. Database

### Why sql.js

The project avoids native modules, so it can be built on a computer without a C++ toolchain. sql.js holds the whole database in memory. Each save writes the entire file.

This keeps reads and writes simple and synchronous. The cost is that every write exports the whole library, so handlers avoid pointless writes and group related ones.

### Layers

| Module | Role |
| --- | --- |
| `db.ts` | Opens the library, holds the one instance, `getDb`, `getSetting`, `setSetting` |
| `dbWrap.ts` | `prepare().get/all/run` and `transaction(fn)` over sql.js |
| `dbFile.ts` | Reading, saving and recovering the file |
| `dbSchema.ts` | Tables, indexes and migrations |
| `persistRetry.ts` | Retrying a failed save |

### Transactions

`getDb().transaction(fn)` runs `fn` and saves once, after the commit.

- `fn` must be synchronous. An async function is refused.
- A nested transaction joins the outer one.
- An error rolls everything back.

A write outside a transaction saves straight away.

### Saving

```mermaid
flowchart LR
  a[Export database] --> b[Write .tmp]
  b --> c[Force to disk]
  c --> d[Current file becomes .bak]
  d --> e[.tmp becomes current file]
```

If saving fails, the change still counts as made. It stays in memory, a banner warns the user, and the app retries every 10 seconds and again at quit. Code that deletes the app's own files first checks `isDirty()`, because the saved library may still list them.

### Loading

1. If a `.tmp` exists and opens as a valid database, it is the newest save, so it becomes the main file. Nothing was lost, so no notice is shown.
2. A `.tmp` that can't be read is retried for about a second, then renamed to `.unread-…` and never written over.
3. If the main file is damaged, it is renamed to `.corrupt-…` and `.bak` is used.
4. If neither opens, a new library is started. The user is told in both cases.

### Schema

```mermaid
erDiagram
  patients ||--o{ assessments : has
  assessments |o--o{ recordings : holds
  recordings ||--o{ video_notes : has
  recordings ||--o| annotations : has
  playlists ||--o{ playlist_items : contains
  playlist_items |o--o{ playlist_items : groups
  recordings |o--o{ playlist_items : "listed in"

  patients {
    text id PK
    text name
  }
  assessments {
    int id PK
    text patient_id FK
    text folder_path UK
    text raw_folder_name
    text date
    text source_folder
    text missing
    int patient_by_user
  }
  recordings {
    int id PK
    int assessment_id FK
    text file_path UK
    text file_name
    text kind
    text study_type
    text captured_at
    real fps
    int frame_count
    real duration
    text codec
    text thumb_path
    text source
    text missing
  }
  video_notes {
    int id PK
    int recording_id FK
    int frame
    text note
    text created_at
  }
  annotations {
    int id PK
    int recording_id FK
    text base_path
    text shapes_json
    text view_json
    text created_at
    text updated_at
  }
  playlists {
    int id PK
    text name
    text created_at
  }
  playlist_items {
    int id PK
    int playlist_id FK
    int parent_group_id FK
    int position
    text kind
    int recording_id FK
    text name
    text folder_path
    text linked_at
    text added_at
  }
  marks {
    int id PK
    text kind
    text ref_id
    text note
    text created_at
  }
  settings {
    text key PK
    text value
  }
```

| Column | Meaning |
| --- | --- |
| `assessments` | A visit. The interface says "visit"; the table keeps its older name |
| `assessments.source_folder` | The source it was scanned from. Empty for imported or added files, which are always shown |
| `assessments.patient_by_user` | The user filed this visit under a patient, so a scan must not move it |
| `assessments.missing`, `recordings.missing` | `missing`: gone, not yet answered. `kept`: gone, and the user chose Keep. Empty: present |
| `recordings.kind` | `video`, `image` or `other` |
| `recordings.source` | `capture`, `converted`, or empty for an original |
| `annotations.updated_at` | Also the version token that detects conflicting saves (§11) |
| `annotations.view_json` | Brightness and contrast baked into the picture |
| `playlist_items.kind` | `recording`, `group` or `linked_folder` |
| `playlist_items.added_at` | Drives the NEW badge |
| `marks` | Bookmarks. `ref_id` is a patient id or recording id, by `kind`. There is no foreign key, so code removes them itself |

### Migrations

There is no version number. At each start, `createTables` runs first. Then each migration looks at the actual tables and changes only what is missing. All of it runs in one transaction. Every step must be safe to run again.

### Settings

Settings are rows of text in `settings`. `settingsCodec.ts` turns them into `AppSettings`, checking every value and falling back to a default. A few keys are for the main process only: `imported_packages`, `borrowed_recordings` and `converter_queue_state`. The old single-folder key `root_folder` is still read when `source_folders` has never been saved.

## 9. Library: sources, scanning and missing files

### Source folders

The user lists one or more source folders. None may contain another, so each visit belongs to exactly one source.

Removing a source deletes nothing. Its visits are hidden when the patient tree is built, so removal is instant and can be undone. Adding a file from a hidden visit clears the visit's source, which shows it again.

Visits store their source as a column. A rule based on paths alone couldn't tell a removed source's visits from imported ones.

### Scanning

```mermaid
flowchart TB
  s[For each source, in turn] --> f[Find visit folders]
  f --> l[List files in the visit and its images folder]
  l --> k{Unchanged since last scan?}
  k -->|yes| keep[Keep stored details]
  k -->|no| p[Probe and make a thumbnail]
  keep --> w[Write the visit in one transaction]
  p --> w
```

- **Folder names** follow `<id>_<code>_<NAME>_<YYYYMMDD>`. The date may instead come from a parent folder named `DD-MM-YYYY`. `nameParse.ts` and `patientFolders.ts` hold these rules.
- **File names** ending in `_YYYYMMDDHHMMSSfff` give the capture time.
- **The app's own folders** (`images`, `converted`, `_imported`) are not searched for patients.
- **An unreadable source** is reported and the others still scan.
- **Letter case and slashes** don't matter when matching a recording's path: `pathMatchSql` in SQL, `pathKey` in code. Never compare paths with `=`.
- **Links and junctions** to patient folders are followed. Folders starting with `$` are skipped.
- **A file that fails to probe** stays in the library and is listed as skipped.
- A scan only adds and updates. Removing is the missing-files check's job.

### Patient tree

`patientTree.ts` builds the tree from three flat queries, leaving out hidden and missing rows. Other files in a visit folder are listed from disk, eight folders at a time, with results cached by the folder's modified time.

### Missing files

`missingFiles.ts` runs at startup, when the window regains focus and after each rescan.

A file is **gone** only when its source can be listed and the nearest readable parent folder doesn't contain the next part of the path. Any other error means **unknown**, and nothing changes.

| Situation | Result |
| --- | --- |
| Gone, no saved work | Removed from the library |
| Gone, has notes, bookmarks, drawings or playlist entries | Hidden everywhere at once, then the user is asked: Delete permanently or Keep |
| Gone, but open in the player | Hidden from lists; its row stays for a later check |
| Back again | Shown again with its saved work |

"Hidden" covers the patient list, bookmarks, notes, search, the compare chooser, playlists with their counts, Play all and exports. The main process applies the rule at each read, so the window never receives hidden work. The one exception is the copy taken for Undo.

Files are checked again just before a permanent delete. The check touches only listed sources and never changes a file in them. Scans and checks take turns.

## 10. Playback and media

### Playing a file

`playback:ensurePlayable` returns a path the `<video>` element can play.

```mermaid
flowchart TB
  a[Recording] --> b{MP4 or WebM?}
  b -->|no| t[Make a playback copy]
  b -->|yes| c{Can Chromium play<br/>its codec and profile?}
  c -->|yes| o[Play the original]
  c -->|no| t
  t --> h[H.264 MP4 without sound,<br/>kept in the cache]
```

- The renderer reports which HEVC profiles this computer can play, because that depends on its hardware.
- H.264 with 10-bit, 4:2:2 or 4:4:4 colour gets a playback copy too.
- The cache key is a hash of path, size and modified time, so an edited file gets a new copy.
- Callers asking for the same file share one ffmpeg run. It stops only when all of them cancel.
- Playback copies have no sound, by decision. Files played directly keep theirs.

### Cache limits

At startup, playback copies unused for 30 days are removed. Then the least recently used go until the rest fit in 10 GB. Files less than a day old are kept. Thumbnails don't count toward the limit and are removed once no recording uses them.

### Running ffmpeg

All runs go through `ffmpeg.ts`, with options from `ffmpegExec.ts`:

| Kind | Time limit |
| --- | --- |
| `probe`, `encoders` | 1 minute |
| `thumbnail` | 2 minutes |
| `dicomEncode` | 30 minutes |
| `proxy`, `streamHash` | 2 hours |
| `encode` | None; stopped by Cancel or the watchdog |

Output is limited to 64 MB and `quiet()` keeps ffmpeg from filling it. A watchdog stops a watched run that makes no progress for 5 minutes.

### File types

| Used for | Types |
| --- | --- |
| Library videos | avi, mp4, mov, mkv, webm |
| Library pictures | jpg, jpeg, png, bmp, tif, tiff |
| Converter | These, further video types, and DICOM |

## 11. Captures, drawings and annotations

### Drawing model

Each side of the player has a drawing layer in memory: shapes, undo and redo. Shapes use the media's own pixels, so they stay in place at any zoom and window size. The tools are pen, line, arrow, circle, rectangle, text, laser and eraser. Laser strokes fade and are never saved.

`drawingEngine.ts` and `drawingShapes.tsx` hold the drawing rules. `useSideDrawing.ts` runs the right side's layer. `frameCapture.ts` turns a frame and its shapes into a PNG.

### Saving a picture

| Action | File name | Editable later |
| --- | --- | --- |
| Capture (C) | `<name>_f<frame>` | No |
| Save with drawings (Ctrl+S) | `<name>_f<frame>_annotated` | Yes |
| Capture both sides (Shift+C) | `<name>_f<frame>_compare` | No |
| Save as new picture | `<name>_copy` | Yes |

The first folder that can be written to is used: beside the recording or the visit's `images` folder (a setting), then the source's `images` folder, then `images` in the app data folder. Original pictures are never overwritten.

### Annotated pictures

An annotated picture has three parts:

- the **public file**, with drawings and brightness burned in, which any program can open;
- the **base picture**, clean, in `annotation-bases`;
- the **row** in `annotations`, with the shapes and the brightness and contrast.

Opening the picture shows the public file. While drawing, or at a brightness other than the saved one, the app shows the base with live shapes and filter. That avoids applying drawings or brightness twice. Brightening clips pixels for good, so it can't be undone by a second filter.

### Conflicting saves

The same picture can be open on both sides. Each layer remembers the `updated_at` it started from and sends it when saving. If the stored value has changed, the save is refused with `ANNOTATION_STALE:` and the user is offered a separate copy.

### Leaving unsaved drawings

`navigationGuard` in the store holds a change of recording until the user chooses Save, Discard or Cancel. Closing the app asks about both sides. Swap doesn't ask, because each layer travels with its recording.

## 12. Compare

The left side is the main `Stage`. The right side is `ComparePanel`, with its own zoom, brightness and drawing layer. The active side, with the blue border, receives the keys and tools.

- **Linked playback:** the left drives the right at a fixed offset, which is kept when linking again and reset by a new file.
- **Swap:** both sides' drawings, history, saved state and version tokens are handed over in one step (`drawingHandoff.ts`). Each side keeps its position.
- **Opening the file already on the right** swaps the sides.

### Borrowed files

The chooser can use a file that isn't in the library. It is added as **borrowed** and listed in the `borrowed_recordings` setting.

A recording known only through a linked folder is never registered as borrowed, because releasing it would delete the linked folder's row.

When compare closes, files never shown are released quietly. For the others, the app asks whether to add them to a patient and, optionally, a playlist. A borrowed file that has gained notes, bookmarks or drawings is always kept. Files left by a crash are released at the next start.

## 13. Projector

```mermaid
sequenceDiagram
  participant S as Stage
  participant M as Main process (relay)
  participant P as Projector window
  S->>M: projector:open
  M->>P: Create window on the second screen
  loop On every visible change
    S->>M: projector:sync
    M->>P: latest state
  end
  P->>M: projector:headerFor
  M->>P: Header, masked when names are hidden
```

- The window opens on the first external display.
- A sync describes everything visible: recording, frame, playing, speed, zoom, brightness, shapes and the right side.
- `projectorRelay.ts` keeps the latest state and sends it again when the page finishes loading.
- The projector plays its own `<video>` and corrects it only when it drifts (`lib/projectorMirror.ts`).
- Pan distances are sent in media pixels, since the two windows differ in size.
- While another tab is open, the projector freezes on the last picture.
- K blanks the screen.

**An audience sees this window.** Its preload exposes only `ProjectorApi`: get a recording, preview a file, receive syncs, read the header and settings. The header is masked unless the caller says names may show *and* the stored setting agrees.

## 14. Playlists, Play all and drop to play

### Playlists

A playlist is a tree of recordings, groups and linked folders, ordered by `position` within each parent.

- **Linked folders** are filled by scanning a folder on disk, to 12 levels and 50,000 files. Rescanning adds new files, marked NEW.
- **A capture** is placed after its video. When the video is inside a linked folder, the capture goes after the outermost linked folder, since a linked folder holds only what is on disk.
- **Moving a group** into itself or its own children is refused.
- **Undo** writes the removed rows back exactly, without reading the disk, so missing files and folders that have gone return too (`playlistRows.ts`).
- **Relink** points a missing linked folder at its new place and changes only the rows inside it.

### Play all

`playQueue` in the store holds the items and position. `Stage` moves it on when a video ends, or after the picture time in Settings.

- Unsaved drawings or an open dialog hold the next step.
- A file that can't be played is skipped and counted.
- Opening another recording ends Play all.
- After a playlist changes, the queue stays on the same occurrence of the playing recording.

### Drop to play

`planDrop` in `droppedPaths.ts` decides what a drop on the main window means:

| Dropped | Result |
| --- | --- |
| An export package | Opens Import |
| A folder holding patient folders | Added to Sources and scanned |
| One file | Added to the library, opens and repeats |
| Several files, or a folder of recordings | Added to the library, play in order |

A dropped queue is an ordinary `playQueue` with no playlist id. When two drops overlap, the newest one with something to play wins.

## 15. Export

Export writes selected playlists as a self-contained folder.

```text
<package name>/
  export.json          Manifest: version 3, export id, checksums, what is included
  patients.json        Patients in the package
  playlists/<n>.json   One tree per playlist
  notes.json           Video notes
  bookmarks.json       File and patient bookmarks
  annotations.json     Shapes and brightness of annotated pictures
  annotations/<id>.png Their clean base pictures
  media/<playlist>/<patient>/<kind>/<file>
  summary.txt          A plain list for people
```

### Steps

1. **Check.** The destination exists, some ticked files are present, and paths fit Windows' limit (259 characters). An export showing the names of three or more patients needs the user to confirm the drive is kept safe.
2. **Reserve** `<name>.part`. An earlier export is never merged into or overwritten.
3. **Copy** each file. The checksum comes from the source and the copy is checked against it.
4. **Write** the JSON files and the summary.
5. **Rename** to the final name.

Any failure removes the unfinished folder. A file in two playlists is copied into both, so each playlist's folder is complete. Files missing from this computer are left out and named in the result.

### With names hidden

- Patients become `P01`, "Patient 01" and so on, the same throughout the package.
- Names and ids are masked in playlist names, notes, bookmarks and text drawn on pictures.
- Media files get neutral names.
- Tags inside files are removed without re-encoding. Videos are copied stream by stream, and a stream hash confirms the picture is unchanged. Pictures keep only what is needed to show them.
- A file that can't be cleaned is **left out** and listed. The app never falls back to the original.

Text burned into the picture itself is not removed. The user guide says so.

## 16. Import

A package comes from outside, so nothing in it is trusted.

1. **Verify.** Read the files, check their shape and paths, and compare checksums.
2. **Resolve.** Ask about patients and playlists that already exist here.
3. **Run,** in three phases:
   1. Read and check every JSON file.
   2. Copy and probe the media, and copy base pictures. No database writes.
   3. Write every row in one transaction.

A failure can therefore leave copied files, which a retry reuses, but never half an import.

- **Paths** must stay inside the package, including through links (`packagePaths.ts`).
- **Importing again** adds only what is missing. Copies with matching checksums are reused, even from another export.
- **Local drawings win.** A picture annotated here is never replaced.
- **Damaged, missing or unsupported files** are left out and named at the end; the rest import. A file that can't be read at all still stops the import (N13).
- **Shape checks** also refuse unknown item kinds, repeated patient ids, invalid note frames and nesting deeper than 64 levels.
- **Relinking** a package accepts only a folder whose `export.json` has the same export id.
- **Older packages** still work: `manifest.json` instead of `export.json`, and packages without checksums, which are shown as not verified.

## 17. Converter

The queue lives in memory in `converter.ts` and is copied to the `converter_queue_state` setting. The surrounding `converter*.ts` files hold its rules.

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running
  queued --> paused
  queued --> canceled
  running --> done
  running --> skipped
  running --> error
  running --> paused
  running --> canceled
  paused --> queued: Resume
  paused --> canceled
  error --> queued: Retry
```

### Scheduling

Up to two jobs run at once: `min(2, half the processors)`, and at least one. While the projector is open the limit is one, so teaching stays smooth. The limit is read before each start; running jobs are never interrupted. The last 50 finished jobs are kept.

### One job

1. Decide the format, or skip a combination that makes no sense.
2. Choose the folder: the one picked, else the patient's own. If that can't be written to, use `Converted` in the first source folder.
3. For DICOM, decode to a temporary intermediate file (§18).
4. Pick a free name, avoiding files on disk and names other jobs have reserved.
5. Encode to `<name>.part`.
6. Rename, then add the copy to the library as `converted`.

Formats: same as source, H.264, H.265, lossless MKV (DICOM only), PNG sequence, single PNG. The app asks the bundled ffmpeg which encoders it has and never silently substitutes another.

### Stopping

The user's Pause or Cancel wins over the run's own result, even if it finishes at the same moment: the copy is discarded and never linked. Resuming a job that is still stopping queues it again once it has stopped.

Quitting pauses unfinished jobs. The next start offers to resume them, each with its own options and folder.

With De-identify on, copies are named `converted_<8 characters>` and metadata is removed.

## 18. DICOM

DICOM is read by the converter. The player itself plays only ordinary media files.

- **Finding series:** from a `DICOMDIR` at the root or one folder down, or by reading loose files.
- **Order:** by Instance Number; ties and missing numbers keep the directory's order.

| Encoding | Handling |
| --- | --- |
| Uncompressed | Read directly |
| RLE Lossless | Own TypeScript decoder |
| JPEG Lossless (process 14, selection value 1) | Own TypeScript decoder |
| JPEG baseline and extended | ffmpeg |
| Anything else | Refused, naming the encoding |

A copy must contain every frame of the right series, or the job fails:

- the number of files must match what was found when it was added;
- the Series UID and patient must match, which catches a changed disc;
- mixed sizes, unusual bit layouts and cut-off data are refused.

A video has one speed. When clips in a series differ by more than 1 %, the queue line is replaced by one line per clip. The speed comes from the first of these that is present: Frame Time, the mean of Frame Time Vector, Cine Rate, Recommended Display Frame Rate, then 15 frames per second.

The RLE and lossless JPEG decoders are tested with encoded samples. There is no record of a test with a real disc.

A slow disc can first be copied to the temporary folder, one copy at a time and only if it fits. That copy is deleted when no job reads it, and at quit.

## 19. Renderer

### Structure

```mermaid
flowchart TB
  App --> TitleBar
  App --> TabBar
  App --> Player
  App --> Playlists
  App --> Converter
  App --> Dialogs[Dialogs and toasts]
  Player --> SideRail --> SidePanel
  SidePanel --> Panels[Search, Sources, Bookmarks,<br/>Lists, Video notes]
  Player --> Stage
  Stage --> Transport
  Stage --> DrawToolbar
  Stage --> ComparePanel
  Player --> FileListPanel
```

The three tabs are Video Player, Playlists Manager and Converter. Only the open tab is mounted, so anything that must survive a tab change lives in the store. The converter's form is one example.

`App.tsx` owns the layout, dialogs, global keys and window drops. `Stage.tsx` owns playback, zoom, drawing, capture, keys and projector syncs.

### State

One zustand store, `state/store.ts`, holds everything shared:

| Group | Examples |
| --- | --- |
| Library | `patients` (as shown), `rawPatients` (real names), `patientNames` (for masking) |
| Selection | `selectedRecording`, `selectedPatientId`, `navigationGuard` |
| Playback | `playbackPath`, `currentFrame`, `seekRequest`, `repeat` |
| Saved work | `annotation`, `videoNotes`, marks, playlists |
| Play all | `playQueue`, `playCarry` |
| Compare | `compareRecording`, `compareOffset`, `compareBorrowed` |
| Interface | Tab, open dialogs, toasts, `converterForm`, settings |

State only the player needs, such as strokes, zoom and the exact playing time, stays in `Stage` and its refs. The store holds the current frame.

**All selection goes through `selectRecording`.** It handles the swap rule, the unsaved-drawings guard, ending Play all and starting the loads, in one update.

**Late answers are dropped.** Loads for playback, notes and annotations take a number from `createLatestRequest`; only the newest may write.

### Rules and hooks

`lib/` holds small modules, most of them pure and tested. The larger rule sets include:

| Module | Decides |
| --- | --- |
| `stageRules.ts` | Esc order, which side a key acts on |
| `fileStep.ts` | What follows when a video ends |
| `playQueueIndex.ts` | Where Play all stands after changes |
| `compareRules.ts` | Swap, offset and borrowed files |
| `sideView.ts` | Zoom, brightness, and which picture to show |
| `projectorMirror.ts` | What the projector shows |
| `converterRules.ts`, `converterForm.ts` | Converter screen |
| `storeRules.ts`, `staleLoads.ts` | Store decisions |

### Dialogs and keys

Every dialog uses `useModalDialog`: role and label, focus kept inside and returned afterwards, Esc and backdrop close, and no closing while busy. Shortcuts stop while a dialog is open or text is being typed. Esc closes one layer at a time.

### Styling

`styles/theme.css` defines colours and sizes as CSS variables. Components use inline styles built from them.

## 20. Privacy

### Hide patient names

Masking replaces names with `Patient #<id>` in text shown on screen. All of it goes through `src/shared/patientMask.ts`.

| Place | How it is masked |
| --- | --- |
| Patient tree | Masked copy in the store; real names stay in `rawPatients` |
| Text in components | `<Masked>` or `usePatientMask` |
| Toasts and errors | `maskForDisplay`, applied to every toast, since error text can contain paths |
| Projector | Masked in the main process |
| Export | `exportMasker` and new labels (§15) |
| Import window | Also masks patients in the package that aren't here yet |
| Converter | De-identify is ticked when hiding is turned on |

- Names are hidden until settings have loaded.
- The main process checks the stored setting itself, so a wrong flag from a window can't reveal names.
- Masking knows every patient in the library, including hidden ones.
- Search matches the text as shown, so typing a hidden name finds nothing. A few places still miss this (§28).
- Ids are masked in export text, while dates, times and version numbers are left alone. Ids shorter than three characters are not masked in free text, because they would match ordinary numbers.

**Masking is for display only.** Real paths stay in the data used to open files.

`maskingCallSites.test.ts` looks for unmasked values by variable name. It can miss a value passed under a neutral name, so passing it is not proof.

## 21. Security

| Measure | Where |
| --- | --- |
| Sandboxed windows, reached only through the preload | `index.ts`, `ipc/projector.ts` |
| Content policy without remote origins | `src/renderer/index.html` |
| Navigation only to the app's own page | `navGuard.ts` |
| Links open in the browser, `https` and `mailto` only | `navGuard.ts` |
| Only the `fullscreen` permission | `permissions.ts` |
| Sender checks on window and projector controls | `index.ts`, `ipc/projector.ts` |
| Untrusted packages checked for shape and paths | `importShape.ts`, `packagePaths.ts` |
| Open and Show in folder only for the converter's own outputs | `converterOutput.ts` |

The content policy is:

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: file:; media-src 'self' blob: file:;
font-src 'self' data:; connect-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none'
```

`npm run dev` loosens scripts and connections for hot reload, and turns off `webSecurity`. The built app does neither. Check changes to scripts, styles or addresses with `npm run preview`.

The library and exported packages are **not encrypted**. Protect them with Windows accounts and disk encryption.

## 22. Safe file writing

An output is never written in place.

| Helper (`partFiles.ts`) | Use |
| --- | --- |
| `writeFileViaTemp` | Writing bytes, including replacing a file |
| `copyViaPart` | Copying a file, with an optional checksum |
| `reservePartFolder`, `renamePartFolderToFinal` | Whole folders, such as exports |

- **Renames are retried** briefly, because antivirus programs often lock new files (`renameRetry.ts`).
- **Outputs in folders the app doesn't own** are first listed in `partial-outputs.json`. After a crash, only listed paths are removed, and an entry stays until its removal works.
- **`.part` files** are never picked up by a scan.
- **Names** built from patient, recording or user text go through `safeNameSegment` in `src/shared/fileNameSlug.ts`, which also limits each part to 100 characters.
- **On Windows, `access(W_OK)` proves little:** it checks only the read-only attribute. The converter writes a test file instead.

## 23. Concurrency and cancellation

JavaScript runs one step at a time, but files and rows can change at every `await`.

| Mechanism | Purpose |
| --- | --- |
| `createSingleFlight` | A second identical request joins the first; scans and missing checks take turns |
| `createCachedWriter` | One ffmpeg run per cached file |
| `mapLimit` | At most eight folder reads at once |
| `createLatestRequest` | Ignore answers that are out of date |
| `AbortController` | Cancel conversions, previews and disc copies |
| Synchronous transactions | Nothing else runs between a read and its write |
| `updated_at` token | Detect a picture saved from the other side |

The usual pattern is: do slow work first, read the rows again, then write in one transaction.

DICOM reading and database exports run on the main process thread. A slow disc or a very large library can briefly block the windows (§28).

## 24. Error handling and recovery

| Problem | What happens |
| --- | --- |
| A save fails | Banner, change kept in memory, retried (§8) |
| Library damaged | Backup used, damaged file kept, user told |
| Crash while writing | Unfinished outputs removed at the next start |
| Crash while converting | Batch offered again |
| Drive unplugged | Nothing hidden or removed; the source is reported |
| One bad file in a scan or import | Skipped and reported; the rest go on |
| One startup load fails | The others still run; one message lists the failures |
| Page stops responding | Closing works after 5 seconds |

`cleanIpcError` removes Electron's wrapping from messages. `reportFailure` shows failures of actions nothing waits for. Messages that may contain a path are masked.

## 25. Testing

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | Types, in both projects. `npm test` does not do this |
| `npm test` | Unit tests |
| `npm run check:ffmpeg` | Real ffmpeg runs: DICOM pixels and export cleaning (`*.ffmpegcheck.ts`) |

At the time of writing there are 1,305 unit tests in 144 files.

Tests run in plain Node, without Electron, a browser or React. To test behaviour, move the decision into a pure module and test that. Modules that need the disk or database take them as arguments, or use a temporary folder or an in-memory sql.js database.

Some tests read the source code itself: `ipcChannels.test.ts`, `maskingCallSites.test.ts` and `csp.test.ts`.

**Not covered automatically:** React components, Electron windows, the projector on real hardware and the installer. Check these by hand.

## 26. Build and packaging

```mermaid
flowchart LR
  a[typecheck] --> b[test] --> c[check:ffmpeg] --> d[electron-vite build] --> e[electron-builder] --> f[Windows installer]
```

`npm run dist` runs all of it. Node.js 22 LTS is required.

Three settings in `package.json` must stay:

- `asarUnpack` for ffmpeg and ffprobe. Programs can't run from inside the archive.
- `signAndEditExecutable: false`. The installer build fails without it.
- The `afterPack` hook, `build/afterPack.cjs`. Because of the setting above, only this puts the icon and product details into the program.

The installer is per user. Release 1 is self-signed, which Windows does not trust, so it shows a warning. Uninstalling keeps the library. See the [Build and Deploy Guide](<ECM Player — Build and Deploy Guide.md>).

## 27. Design decisions

| Decision | Why |
| --- | --- |
| sql.js instead of a native SQLite driver | No native build tools; whole-file saves are easy to make safe |
| A failed save doesn't undo the change | Undoing work the user can see is worse than retrying |
| A leftover valid `.tmp` is used without a notice | It is the newest save, so nothing was lost |
| Visits store their source folder | Removing a source is instant and undoable; imported visits are unaffected |
| Missing state is stored, not worked out each time | Keep must be remembered, and the tree reloads often |
| Clean base stored apart from the annotated picture | Drawings stay editable, and the public file opens anywhere |
| Brightness saved with the drawings | Editing again must not change the picture's look |
| Shapes in media pixels | Same result at any zoom, on the projector and in saved files |
| Playback copies have no sound | The user's choice (D6), stated in guide §3. The original and converted copies keep theirs |
| One converter job while projecting | Smooth teaching matters more than speed |
| One copy per clip when speeds differ | A video has only one speed; an average would misrepresent motion |
| Own decoders for RLE and lossless JPEG | Works offline without another native program |
| Cleaned exports are never re-encoded | Clinical image quality is unchanged |
| Files that can't be cleaned are left out | A leaked name can't be taken back |
| Undo restores playlist rows, not folders | The folder may have gone |
| Dropped files join the library for good | Same as Browse files on disk |
| Full screen in compare covers both sides | With only the left side, the right side, toolbar and play bar disappeared (D8) |

### Decisions by the product owner

Comments cite these codes. **Not built yet** means the choice is made but the work is open (§30).

| Code | Decision |
| --- | --- |
| D1 | Quitting during a conversion keeps the batch, to be resumed next time |
| D2 | With names hidden, note and bookmark text is masked in exports |
| D3 | A strict content policy, without remote origins |
| D4 | The main process combines a window's hide-names flag with the stored setting, so either one hides |
| D5 | Relinking a folder changes only the rows inside it |
| D6 | Playback copies stay silent |
| D7 | S pauses and goes back to the start |
| D8 | Full screen in compare takes the whole compare area |
| D9 | Brightness and contrast are saved with an annotation and restored |
| D10 | Decode RLE Lossless and JPEG Lossless; refuse other encodings by name |
| D11 | Remove thumbnails no recording uses |
| ND1 | With names hidden, strip tags inside media without re-encoding |
| ND2 | Import old packages without checksums, and say they could not be verified |
| ND3 | One copy per clip when a series has clips of different speeds |
| ND4 | Use a DICOM file's own window for viewing formats, and the full range for the lossless archive. **Not built yet** |
| ND5 | Upgrade Electron as its own task, then check playback, the projector, the installer and `check:ffmpeg`. **Not built yet** |
| ND6 | While names are hidden, edit boxes show masked text until clicked, and note searches match the masked text. **Not built yet** |
| ND7 | Build dragging to reorder a playlist. **Not built yet** |
| ND8 | Don't ask again about a patient settled in an earlier import; say which one is used. **Not built yet** |
| ND9 | Closing the app asks the same question about borrowed files as closing compare. **Not built yet** |
| ND10 | Change guide §10 to match the + button on a group, not the button. **Not built yet** |

### Reference codes in the code

Comments cite short codes. The surrounding comment explains the point, so the source document is rarely needed.

| Code | Source |
| --- | --- |
| `guide §N` | User Introduction, section N |
| `D`, `ND` + number | The decisions above |
| `N`, `NT` + number | The review of 23 December 2026. Open ones are in §30; fixed ones are in the git history as `CODE-REVIEW-FINDINGS-2026-12-23.md` |
| `F`, `T` + number | The review of 17 December 2026, all closed. In the git history as `CODE-REVIEW-FINDINGS.md` |
| `A-`, `E-`, `V-`, `CR-` + number | Earlier reviews, now only in the git history (such as `BUG-REVIEW.md`) or gone |
| `M` + number | The plan for source folders, no longer kept: M1–M3 add and remove, M4 upgrade, M5 unreadable source, M6 untagged visits, M7–M8 search, M9 adding to a removed source's visit. In `missingFiles.test.ts`, M11 and M13 mean kept work is hidden everywhere and returns with its file |
| `D6`, `D8` in the drop files | The plan for drop to play, no longer kept: nothing playable; a folder of patient folders joins Sources |
| `AD-8` | A capture is a library recording from the moment it is saved |
| `AD-10` | Annotated pictures keep a clean base and editable shapes |
| `AD-11` | The converter's limit on jobs at once |

## 28. Known limits and open work

| Limit | Effect |
| --- | --- |
| **Electron 33 is out of support** (N58) | No security fixes. The upgrade is decided but not done |
| Every write saves the whole library | Slower as the library grows |
| Some DICOM work blocks the main process (N42, N43) | Windows can freeze with a slow disc |
| Window and rescale values in DICOM are ignored (N38) | Contrast may differ from other viewers |
| Names can still be found or seen in a few places while hidden (N73–N76) | Hiding is not complete there |
| The cache limit applies only at startup (N49) | It can grow past 10 GB in one session |
| `Stage.tsx` has about 3,000 lines and `store.ts` about 1,500 | Harder to change safely; keep moving rules into `lib/` |
| No tests of components or windows | Manual checks are needed |
| Windows x64 only; the installer is self-signed | Windows shows an "Unknown publisher" warning |
| The user guide's PDF is made by hand | It may be behind the text |

The known faults and missing tests are listed in §30.

## 29. How to make common changes

**Add a call from the window to the main process**

1. Add it to `PreloadApi` in `src/shared/types.ts`.
2. Bind it in `src/preload/index.ts`.
3. Handle it in `src/main/ipc/`, checking its arguments.
4. If the projector needs it, add it to `ProjectorApi` and `src/preload/projector.ts` too. Expose as little as possible.

**Add a setting**

1. Add it to `AppSettings` in `src/shared/types.ts`.
2. Read, check and write it in `settingsCodec.ts`.
3. Give it a starting value in the store and a control in `SettingsModal.tsx`.

**Change the database**

1. Update `createTables` in `dbSchema.ts` for new libraries.
2. Add a migration that checks whether it is needed.
3. Test it from an old schema in `dbSchema.test.ts`.

**Show text that may contain a patient's name**

Use `<Masked>`, `usePatientMask` or `maskForDisplay`. For anything leaving the app, use `exportMasker`.

**Write a file**

Use the helpers in `partFiles.ts`, and `safeNameSegment` for its name.

**Run ffmpeg**

Add a function to `ffmpeg.ts`, using `execOptions(kind)` and `quiet()`.

**Before finishing**

Run `npm run typecheck` and `npm test`. Add `npm run check:ffmpeg` for media changes and `npm run preview` for changes to scripts, styles or addresses. Update the user guide when behaviour changes, and this document when the structure does.

## 30. Open findings

These come from a review of the whole codebase on 23 December 2026, at `32a8e48`. That document has been removed; its full text is in the git history as `CODE-REVIEW-FINDINGS-2026-12-23.md`.

- The claims were checked by reading the code, not by running the app. Where the text says *unverified* or *reported*, confirm it first.
- They have not been checked again since, and nearby fixes may have changed the code. Find code by function name.
- When you fix one, put the rule in a pure module with a test that fails before the fix, update the user guide if behaviour changes, and delete the line here.
- All are Medium unless marked High or Low.

### Database, library and import

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| N6 | Every start saves the library even when nothing changed, which replaces `.bak` | `db.ts` | Save only when a migration changed something |
| N7 | Another USB stick under the same drive letter makes a source look deleted | `missingFiles.ts` | Remember the volume id per source; answer "unknown" when it differs |
| N8 | Changing only the letter case of a visit folder creates a second, empty visit | `recordingRows.ts` | Look the visit up with `pathMatchSql` |
| N9 | A picture added from a visit's `images` folder goes to "Unassigned imports" for good | `importVisits.ts` | Use the parent folder's name when it parses |
| N10 | A second export of the same set adds empty visits, and empty patients with hidden names | `import.ts` | Create them only when something needs them |
| N11 | Importing again asks the patient question and ignores the answer | `import.ts`, `importIds.ts` | ND8 |
| N12 | Read-only files, as on CDs, can't be imported or used as a drawing base | `partFiles.ts` | Clear the attribute on the `.part` before syncing |
| N13 | One unreadable file stops the whole import | `import.ts` | Skip and report source read errors; still stop on a full disk |
| N14 | A damaged `annotations.json` is refused only after every question is answered | `import.ts` | Read it in the verify step |
| N15 | Two playlists with the same name in one package are merged | `import.ts`, Import window | Map names before the loop; key choices by position |
| N16 | "Don't add" can leave a new visit and patient behind | `importVisits.ts` | Record the created visit, but never register a linked folder's row as borrowed |
| N17 | Upgrading an old library can tag added files as belonging to the source | `dbSchema.ts`, `sourceFolders.ts` | Also require a folder name and depth a scan would find |
| N18 | A half-written export on an unplugged drive is forgotten, and stays on the drive | `partials.ts` | Keep the entry while the drive is absent |
| N19 | Choosing a patient folder itself as a source finds nothing, without saying why | `patientFolders.ts` | Test the root's own name too |
| N20 | Very large playlists can fail or freeze | `playlists.ts`, `playlistRows.ts` | Use a subquery instead of one parameter per item; work out the position once |
| N21 | Relinking or removing a linked folder during its scan leaves stray rows | `playlists.ts` | Read the item again before each write |
| N22 | Linking a folder on a mapped drive adds its recordings a second time | `playlists.ts` | Store the path the user chose; use the real path only to detect loops |
| N23 | Preview and drop-to-play enter hidden folders such as `$RECYCLE.BIN` | `folderWalk.ts` | Share one skip rule; count only media |
| N24 | The compare search misses files without saying so | `folderSearch.ts`, `ipc/library.ts` | Limit per folder, report cut-off results, follow links |
| N25 | A capture during Play all can land in the wrong group | `playlistRows.ts` | Pass the playing item's id |
| N26 (Low) | A failed thumbnail refresh leaves a broken picture | `annotationThumb.ts` | Make the new one before removing the old |
| N27 (Low) | Outdated comments and unused code | `dbSchema.ts`, `dicom-parser.d.ts`, `ipc/export.ts`, `playQueueIndex.ts`, `exportSize.ts` | Remove or correct |
| N55 (Low) | Pressing Rescan twice around a missing check scans twice | `singleFlight.ts` | Remember jobs by key |

### Converter, DICOM and media

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| N38 | Window and rescale values are ignored, so some images are flat and dark | `dicomPixels.ts` | ND4 |
| N39 | Files a DICOMDIR doesn't list are dropped without being counted | `converterSources.ts` | Add them to the series, or count them |
| N40 | JPEG series tagged RGB may convert with wrong colours (*unverified*: needs a sample file) | `dicom.ts` | Tell ffmpeg the colour model, or refuse |
| N41 | Patient names in UTF-8 and other character sets are garbled, so hiding can't match them | `dicomHeader.ts`, `dicomDir.ts` | Decode by Specific Character Set (0008,0005) |
| N42 | Reading from a slow disc freezes every window | `dicom.ts`, `dicomDir.ts`, `dicomRefs.ts` | Read asynchronously; list each folder once |
| N43 | DICOM progress saves the whole library at every percent, and a failed save fails the job | `converter.ts` | Use the send-only progress call |
| N44 | The "can I write here" test passes on a full drive, and can leave a hidden test file | `converter.ts` | Write some data; handle a failed delete separately |
| N45 | A failed job shows ffmpeg's command line, which can include patient folder names | `converter.ts` | Make a short message without paths |
| N46 | Three timing faults in the queue: work dropped, Pause all ignored, a needed disc copy deleted | `converterPlan.ts`, `converter.ts` | Handle stopping jobs and saved DICOM file lists |
| N47 | PNG sequences probably fail in a folder with `%` in its name | `ffmpegExec.ts` | Write `%%` |
| N48 | Cancel can wait a minute, and a failed encoder check blames the build | `ffmpeg.ts` | Pass the signal; report the failed check |
| N49 | The cache limit applies only at startup | `ffmpeg.ts` | Also run it after making a playback copy, at most hourly |
| N50 | A capture on a failing drive is lost instead of using the next folder | `pictureWrite.ts` | Add `EIO`, `UNKNOWN`, `ENAMETOOLONG`, `ENOTDIR`, `EMFILE` |
| N53 | The export's free-space check leaves out drawing base pictures | `export.ts` | Add their sizes |
| N54 (Low) | Small message errors in the converter | `converter.ts`, `dicom.ts`, `ipc/converter.ts` | Correct the wording and order of checks |
| — | The final name is checked once, but the rename is retried for about 0.5 s, so a file created meanwhile is overwritten | `converter.ts`, `renameRetry.ts` | Check the name on every try |

### App start, quit and communication

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| **N58 (High)** | Electron 33 gets no security fixes, and the app opens media from outside discs and packages | `package.json` | ND5 |
| N57 | Masking can put the wrong patient's number on a name, for example with a patient called "Patient 1" | `patientMask.ts` | Use placeholders while matching |
| N59 | Quitting doesn't wait for picture saves, scans or adding files | `index.ts` | Track them, as `ipc/export.ts` does |
| N60 | Windows shutdown skips the final save and leaves disc copies behind (*reported*) | `index.ts` | Save in `session-end` |
| N61 | A page crash or failed load leaves a blank window with no buttons | `index.ts`, `main.tsx` | Offer Reload or Close; add an error boundary |
| N62 | Closing and quickly reopening the projector leaves it closed | `ipc/projector.ts` | Wait for `closed`, then create |
| N63 | A refused navigation may turn off the unsaved-drawings question (*unverified*) | `index.ts` | Reset only for a real page load |
| N64 | Note edits aren't checked, and editing a deleted note reports success | `ipc/marks.ts`, `ipc/videoNotes.ts` | Check input, and that a row changed |
| N65 | The app can suggest an export name it then refuses | `exportName.ts` | Use `safeNameSegment` |
| N66 | Choosing another package doesn't stop the first check, and progress is mixed | `ipc/export.ts` | Give each run a token |
| N67 | Annotated saves don't return the new picture's id, so Undo isn't offered | `ipc/library.ts` | Return `recordingId` |
| N68 | One failed save while dropping several folders cancels the whole drop | `ipc/library.ts` | Catch per folder |
| N69 (Low) | A brief read error hides a visit's other files until its folder changes | `ipc/library.ts` | Don't cache errors |
| N70 (Low) | Starting the app while it is closing does nothing | `index.ts` | Relaunch before the final quit |

### Hiding names on screen

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| N73 | A real name stays in the search box after hiding is turned on | `store.ts` | Clear the query |
| N74 | Add videos finds hidden patients by their real name | `AddVideosModal.tsx` | Match the text as shown |
| N75 | Names in notes, reminders and playlist names stay readable in edit boxes | Bookmarks, Video notes, Playlists | ND6 |
| N76 | If the first library read fails, names in playlists, notes and messages aren't hidden | `store.ts` | Load the names first, on their own |

### Playing and resuming

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| N80 | The resume position is overwritten with 0 by a picture or a video being prepared | `Stage.tsx` | Save only once a video has loaded |
| N81 | Resume isn't offered for linked-folder videos, can jump later after Cancel, and doesn't retry a failed save | `store.ts` | Look the recording up; set the jump after the switch; record only after saving |
| N82 | Clicking a note opens at the start when preparing takes over 15 seconds | `Stage.tsx` | Start counting once preparing ends |
| N83 | Several buttons fail without a message | Lists, Playlists, `ExportModal.tsx`, `Stage.tsx` | Wrap in `reportFailure` |

### Drawing and captures

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| N88 | With the Text tool, clicking elsewhere loses the label being typed on the left | `Stage.tsx` | Commit the text first |
| N89 | Save in the unsaved-drawings question can leave despite a warning, or forget a close | `Stage.tsx` | Stay on a warning; use the newest request |
| N90 | Holding a key or pressing twice makes duplicate files, notes or playlist items | `Stage.tsx`, `store.ts` | Ignore repeats; block while saving |
| N91 | Ctrl+C saves a capture, and Ctrl+Shift+Z opens the magnifier | `Stage.tsx` | Ignore these letters with Ctrl; make Ctrl+Shift+Z redo |
| N92 | Media that fails to load can leave a black area without a message | `Stage.tsx`, `ProjectorWindow.tsx` | Show the message; use the annotated file when only the base failed |
| N93 | Unreadable drawings make a picture look never annotated | `annotationAfterLoad.ts`, `ComparePanel.tsx` | Remember the failure and offer a retry, on both sides |
| N95 | Labels with line breaks are drawn on one line | `drawingShapes.tsx` | Draw each line, or refuse breaks |
| N96 | The eraser misses fast strokes, and undoing an erase changes the stacking order | `drawingEngine.ts`, `drawingHandoff.ts` | Test between points; remember each shape's place |
| N97 | + and − move the view, and a picture can be dragged off screen | `Stage.tsx` | Use `zoomAt`; limit panning |
| N98 | In full screen, messages and the compare chooser are invisible | `Stage.tsx`, `App.tsx` | Put the whole app in full screen |
| N99 (Low) | Small stepping, edge and unsaved-count faults | `Stage.tsx`, `drawingEngine.ts` | Cap at the last frame; clamp; use the right side's rule |

### Compare and projector

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| N100 | Choosing the same file again for the right side can break it (loading has changed since; check first) | `ComparePanel.tsx` | Depend on id, kind and path |
| N101 | One failed picture on the right has lasting effects | `ComparePanel.tsx` | Fall back to the annotated file; allow a retry |
| N102 | Swap can lose both positions before videos load, or without a frame rate | `store.ts`, `compareRules.ts` | Carry seconds, not frames |
| N103 | Borrowed files can be removed without the question, or lost after a failure | `store.ts` | Mark as shown on Swap; keep the question until it succeeds |
| N104 | Closing the app skips the "add to a patient?" question | `App.tsx` | ND9 |
| N105 | The compare chooser hides added files and shows errors as "empty" | `CompareChooser.tsx` | Reset filters; show errors and loading |
| N106 | The projector's right side lacks the left side's protections | `ProjectorWindow.tsx` | Share the left side's logic |

### Playlists

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| N108 | Dragging an item between groups drops it at the top level | `PlaylistTree.tsx` | Stop the drop reaching the list |
| N109 | Dragging to reorder, promised by the guide, doesn't exist | `PlaylistTree.tsx` | ND7 |
| N110 | Groups light up for drops they ignore | `PlaylistTree.tsx` | Accept recordings; let Explorer files through |
| N111 | Delete and F2 can act on the whole playlist by mistake, or behind a dialog | `PlaylistTree.tsx`, Playlists, Lists | Consume the key; check for an open dialog |
| N112 | Browse files on disk can add duplicates and forget ticks | `AddVideosModal.tsx` | Use one tested "read, then plan" helper |
| N113 | New playlist from folder: a retry links twice, and Change… overwrites a typed name | `NewFromFolderDialog.tsx` | Handle each case |
| N114 | Rescanning a linked folder hides files that couldn't be added | `store.ts` | Report `skipped`, as linking does |
| N115 (Low) | The + on a group doesn't do what the guide says | User guide §10 | ND10 |
| N116 (Low) | Small count, refresh and size faults in Export | `exportFileCount.ts`, `ExportModal.tsx` | Correct each |

### Sources, search and notes

| Id | Problem | Where | Fix |
| --- | --- | --- | --- |
| N117 | Two scans at once confuse the status and hide warnings | `store.ts` | Count running scans; keep warnings per source |
| N118 | Work that succeeded is reported as failed when only the refresh failed | `store.ts`, `RelinkDialog.tsx` | Catch refresh errors separately |
| N119 | Opening a patient from a bookmark or Ctrl+K can show the wrong list or none | `store.ts`, `SearchEverything.tsx` | Search by id; clear the source filter |
| N120 | Ctrl+K misses most bookmarks, and the highlighted row can scroll out of view | `SearchEverything.tsx` | Match patient and file; scroll into view |
| N121 | Notes on linked-folder videos show "Unknown patient" and no file name | `VideoNotes.tsx` | Look recordings up by id |
| N122 | A note disappears while being edited in a filtered list | `Bookmarks.tsx`, `VideoNotes.tsx` | Keep rows with a draft or focus |
| N123 (Low) | Bookmarks and selections can point at things that are gone | `Bookmarks.tsx`, `store.ts`, `FileListPanel.tsx` | Refresh or clear them |

### Missing tests

The code looked right when reviewed, but nothing would fail if it broke.

| Id | Needs a test |
| --- | --- |
| NT1 | `readAnnotations`: bad JSON or a non-list refuses the package; `view` survives |
| NT2 | Import's Merge and Keep both pick the right playlist |
| NT3 | `updateAnnotationShapes` changes `updated_at`, and keeps `base_path` and `view_json` |
| NT4 | `moveItemToGroup` refuses a loop, a linked folder's child and another playlist's group |
| NT5 | Upgrading a library from before the `converted` source keeps all saved work |
| NT6 | Writing to the path of a missing row reuses it and clears the flag |
| NT7 | A rescan keeps an existing visit and fills an empty one |
| NT8 | `writeScannedFolder` writes all or nothing |
| NT9 | The stored hide-names setting overrides the export request |
| NT10 | A whole hidden-names package contains no library name or id |
| NT11 | `decodeSeries` refuses mixed sizes, colour models and encodings, and short data |
| NT12 | Multi-frame data is cut into the right frames, with and without an offset table |
| NT14 | A cut-off RLE frame and an out-of-range offset are refused |
| NT15 | `playsAsIs` receives the pixel format; `parseProbe` returns the profile |
| NT16 | `proxy` and `dicomEncode` runs have a time limit |
| NT17 | Quitting during a transfer stops it, lets "done" through and refuses new work |
| NT18 | The close guard's states (move them to a pure module) |
| NT19 | The order of quit cleanup |
| NT20 | Undoing a capture deletes its own bookmark, not a patient's with the same number |
| NT21 | Save as new picture uses the stored base, never the annotated file |
| NT22 | Folder read errors map to "absent" or "unreadable" |
| NT23 | Names used for hiding include patients not in the tree |
| NT24 | A missing recording leaves the tree, bookmarks and notes, and comes back |
| NT25 | Undoing a source removal refuses an overlap |
| NT26 | Closing compare releases a vanished file only after a successful reload |
| NT27 | The keep question: a failed release doesn't undo the keep; only declined files are released |
| NT28 | Deleting a playlist includes hidden items in its Undo copy |
| NT29 | Both sides count as open during the missing check, and a change asks again |
| NT30 | No missing-files question while names can't be hidden |
| NT31 | Messages are masked when hiding is on |
| NT32 | Switching the setting masks the loaded tree again, and back |
| NT33 | Every search passes a mask (make the parameter required) |
| NT34 | An overtaken drawings read writes nothing |
| NT35 | Leaving the player asks about both sides before switching |
| NT36 | The save plan: which picture, unfiltered base, which token |
| NT37 | `drawShapesToCanvas` draws every kind except the laser, without the filter |
| NT38 | Undo of a removed group keeps its missing recordings |
| NT39 | Import stays disabled until every question is answered |
| NT40 | `maskingCallSites.test.ts` covers playlist, group, package and message values |
| NT41 | The export dialog's choices reach the request unchanged |
| NT42 | New playlist from folder removes the playlist only when linking failed |
| NT43 | The Play all bar and missing-files dialog hide names |
| NT44 | What the right side puts into a capture and a combined capture |
| NT45 | Closing the app waits for the guard's answer |
| NT46 | The keep question's answer holds only the ticked files, each with its patient |

### Checked and rejected

Reviewers have raised these before. They need no action.

- 10-bit HEVC with no stated profile counts as Main: a documented choice in `playableSource.ts`.
- Exact path comparison in `discCopies.ts`: the window sends back the path it was given.
- A network page passing as the app's own in `navGuard.ts`: its path can't match a local drive path.
- `library:searchFolders` runs one query per hit: each uses an index.
- Patient names shown from the store's `patients`: they are already masked there.
- No upper limit on playback speed in `settingsCodec.ts`: the window offers only fixed choices.
