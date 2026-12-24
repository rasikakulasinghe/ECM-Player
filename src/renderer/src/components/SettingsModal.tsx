import { useEffect, useRef, useState } from 'react'
import { useAppStore, type SettingsSection } from '../state/store'
import { onTablistKeyDown } from '../lib/tablistKeys'
import { usePatientMask } from '../lib/usePatientMask'
import { nearest, pushRecentFolder } from '../lib/folderPath'
import { useModalDialog } from '../lib/useModalDialog'
import { reportFailure } from '../lib/reportFailure'
import type { AfterVideoEndsMode, FileListPosition, TextSize } from '@shared/types'

const SHORTCUTS: [string, string][] = [
  ['Ctrl + K', 'Open Search everything'],
  ['Space', 'Play / pause'],
  ['← / →', 'Step one frame'],
  ['Shift + ← / →', 'Seek one second'],
  ['R', 'Toggle repeat'],
  ['Ctrl + ← / →', 'Repeat on: previous / next file'],
  ['S', 'Stop: pause and go back to the start'],
  ['P', 'Add the open recording to the playlist selected in the Lists tab'],
  ['Z', 'Toggle zoom (100% / 2x)'],
  ['Ctrl + wheel', 'Zoom in/out centered at the pointer'],
  ['Wheel', 'Step frames (Shift + wheel: step 10 frames)'],
  ['F / double-click', 'Toggle full screen'],
  ['C', 'Save the current frame as a PNG beside the recording (compare mode: from whichever pane is active)'],
  ['B', 'Add a video note at the current frame'],
  ['U', 'Open/close the projector window (or the projector button in the top bar); it follows whichever file you open'],
  ['K', 'Projector open: toggle a blank screen'],
  ['D', 'Toggle draw/annotate mode'],
  ['1 – 8', 'Draw mode: pick a tool (pen, line, arrow, circle, rect, text, laser, eraser)'],
  ['L', 'Compare mode: link/unlink the two sides (linked playback keeps the time gap between them)'],
  ['[ / ]', 'Compare mode: switch the active pane'],
  ['Shift + C', 'Compare mode: save both panes as one PNG beside the recording'],
  ['Ctrl + D', 'Toggle Compare mode'],
  ['Ctrl + click', 'In the file list: select two thumbnails, then Compare opens them side by side'],
  ['Alt + click', 'On the stage: zoom back out to 100% while zoomed in'],
  ['F2', 'Rename the selected playlist or playlist item'],
  ['Delete', 'Delete the selected playlist or playlist item'],
  ['Ctrl + Z / Ctrl + Y', 'Undo / redo a draw/annotate change'],
  ['Ctrl + S', 'Save the annotated frame as a PNG'],
  ['Esc', 'Close the frontmost dialog, then (in order) the brightness/contrast popover, full screen, or zoom, then clear search']
]

const TEXT_SIZES: { id: TextSize; label: string }[] = [
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' }
]

const FILE_LIST_POSITIONS: { id: FileListPosition; label: string }[] = [
  { id: 'right', label: 'Right of the player' },
  { id: 'left', label: 'Left of the player' }
]

const AFTER_VIDEO_MODES: { id: AfterVideoEndsMode; label: string }[] = [
  { id: 'stop', label: 'Stop' },
  { id: 'loop', label: 'Loop' },
  { id: 'next', label: 'Next' },
  { id: 'random', label: 'Random' }
]

const PICTURE_DURATIONS = [3, 5, 8, 10]
/** 0 = Skip. */
const AUTO_ADVANCE_PICTURE_CHOICES = [0, ...PICTURE_DURATIONS]
const PLAYBACK_SPEEDS = [0.25, 0.5, 1, 2]

/** A recent folder's chip: its last part, or the whole path when that is empty (a drive root such as `D:\`). */
const folderChipLabel = (path: string): string => path.split(/[\\/]/).pop() || path

/** Shared selected/active style for the Playback tab's discrete button groups. */
const SELECTED_BUTTON_STYLE = { border: '1px solid var(--accent)', color: 'var(--accent-light)' }

const SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'playback', label: 'Playback' },
  { id: 'importExport', label: 'Import & export' },
  { id: 'shortcuts', label: 'Keyboard & mouse shortcuts' },
  { id: 'about', label: 'About Developer' }
]
const SECTION_IDS = SECTIONS.map((s) => s.id)

const DEV_SOCIAL: { label: string; d: string }[] = [
  { label: 'GitHub', d: 'M12 2a10 10 0 0 0-3.16 19.49c.5.1.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.08.63-1.33-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.35 4.68-4.58 4.93.36.31.68.92.68 1.85v2.75c0 .26.18.57.69.48A10 10 0 0 0 12 2' },
  { label: 'Instagram', d: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5m10 2H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10m0 2a3 3 0 1 0 0 6a3 3 0 1 0 0-6m5-3.5a1 1 0 1 1 0 2a1 1 0 1 1 0-2' },
  { label: 'Blogger', d: 'M3 3h18v18H3zM8 8h8M8 12h8M8 16h5' },
  { label: 'Facebook', d: 'M14 21v-7h2.5l.5-3H14V9c0-1 .3-1.5 1.5-1.5H17V4.5C16.5 4.4 15.5 4 14 4c-3 0-4.5 1.8-4.5 4.8V11H7v3h2.5v7z' }
]

export const SETTINGS_MODAL_ID = 'settings-modal-panel'

export default function SettingsModal(): JSX.Element | null {
  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const closeSettings = useAppStore((s) => s.closeSettings)
  const section = useAppStore((s) => s.settingsSection)
  const setSection = useAppStore((s) => s.setSettingsSection)
  const settings = useAppStore((s) => s.settings)
  const showSidePanel = useAppStore((s) => s.showSidePanel)
  const rescan = useAppStore((s) => s.rescan)
  const scanning = useAppStore((s) => s.scanning)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const openRelink = useAppStore((s) => s.openRelink)
  const [flashId, setFlashId] = useState<string | null>(null)
  const mask = usePatientMask()

  // F90: the shared dialog wiring (focus in and back, Tab trap, Escape, backdrop).
  const dialog = useModalDialog({ onClose: closeSettings, open: settingsOpen })
  // Plain numbers: a selector returning a new object each time would re-render without end.
  const patientCount = useAppStore((s) => s.rawPatients.length)
  const recordingCount = useAppStore((s) => s.rawPatients.reduce((n, p) => n + p.assessments.reduce((m, a) => m + a.recordings.length, 0), 0))
  const libraryCounts = { patients: patientCount, recordings: recordingCount }

  if (!settingsOpen) return null

  function flash(id: string): void {
    setFlashId(id)
    setTimeout(() => setFlashId((cur) => (cur === id ? null : cur)), 1500)
  }

  function save(partial: Parameters<typeof updateSettings>[0]): void {
    reportFailure(updateSettings(partial), 'Could not save the setting.')
  }

  async function pickExportFolder(): Promise<void> {
    const folder = await window.api.settings.pickFolder('Choose a default export folder')
    if (!folder) return
    await updateSettings({ recentExportFolders: pushRecentFolder(settings.recentExportFolders, folder) })
  }

  async function pickImportFolder(): Promise<void> {
    const folder = await window.api.settings.pickFolder('Choose a default import folder')
    if (!folder) return
    // F86: the same folder spelled another way is one chip, as on the export side.
    await updateSettings({ recentImportFolders: pushRecentFolder(settings.recentImportFolders, folder) })
  }

  return (
    <div
      {...dialog.backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 44 }}
    >
      <div
        id={SETTINGS_MODAL_ID}
        {...dialog.panelProps}
        style={{ outline: 'none', width: 680, maxHeight: '85%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={dialog.titleId} style={{ flex: 1, margin: 0, fontSize: 17, fontWeight: 600 }}>Settings</h2>
          <button type="button" className="icon-btn" onClick={closeSettings} aria-label="Close">
            &#10005;
          </button>
        </div>
        <div
          role="tablist"
          aria-label="Settings sections"
          onKeyDown={(e) =>
            onTablistKeyDown(e, {
              ids: SECTION_IDS,
              current: section,
              tabElementId: (id) => `settings-tab-${id}`,
              activation: 'auto',
              select: setSection
            })
          }
          style={{ display: 'flex', borderBottom: '1px solid var(--border)', overflowX: 'auto' }}>
          {SECTIONS.map((s) => (
            <button type="button"
              key={s.id}
              role="tab"
              id={`settings-tab-${s.id}`}
              aria-selected={section === s.id}
              aria-controls="settings-tabpanel"
              tabIndex={section === s.id ? 0 : -1}
              onClick={() => setSection(s.id)}
              style={{
                padding: '10px 14px',
                border: 'none',
                background: 'transparent',
                color: section === s.id ? 'var(--accent-light)' : 'var(--text-muted)',
                borderBottom: section === s.id ? '2px solid var(--accent)' : '2px solid transparent',
                fontSize: 13.5,
                fontWeight: 600,
                whiteSpace: 'nowrap'
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="settings-tabpanel" aria-labelledby={`settings-tab-${section}`} tabIndex={0} style={{ padding: 20, overflow: 'auto' }}>
          {section === 'general' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Source folders</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div
                    style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {settings.sourceFolders.length === 0
                      ? 'No source folders'
                      : `${settings.sourceFolders.length} source folder${settings.sourceFolders.length === 1 ? '' : 's'}`}
                  </div>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      // The list is managed in the Sources side panel only.
                      closeSettings()
                      showSidePanel('sources')
                    }}
                  >
                    Manage&hellip;
                  </button>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Database</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {/* F86: what the library holds, not a fixed claim. */}
                  <div style={{ flex: 1, fontSize: 13.5 }}>
                    {libraryCounts.patients} patient{libraryCounts.patients === 1 ? '' : 's'}, {libraryCounts.recordings} recording{libraryCounts.recordings === 1 ? '' : 's'} in the library.
                  </div>
                  <button type="button" className="btn" disabled={settings.sourceFolders.length === 0 || scanning} onClick={() => void rescan()}>
                    {scanning ? 'Scanning…' : 'Rescan folders'}
                  </button>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Text size</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {TEXT_SIZES.map((t) => (
                    <button type="button"
                      key={t.id}
                      className="btn"
                      aria-pressed={settings.textSize === t.id}
                      style={settings.textSize === t.id ? SELECTED_BUTTON_STYLE : undefined}
                      onClick={() => save({ textSize: t.id })}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>File list panel position</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {FILE_LIST_POSITIONS.map((t) => (
                    <button type="button"
                      key={t.id}
                      className="btn"
                      aria-pressed={settings.fileListPosition === t.id}
                      style={settings.fileListPosition === t.id ? SELECTED_BUTTON_STYLE : undefined}
                      onClick={() => save({ fileListPosition: t.id })}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input type="checkbox" checked={settings.hidePatientNames} onChange={(e) => save({ hidePatientNames: e.target.checked })} />
                <span>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>Hide patient names by default</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Shows "Patient #" and the ID instead of names everywhere in the app and on the projector, hides folder names that contain a name, and ticks "Hide patient names" in Export and "De-identify copies" in the Converter.
                  </div>
                </span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  type="checkbox"
                  checked={settings.saveCapturesToImagesFolder}
                  onChange={(e) => save({ saveCapturesToImagesFolder: e.target.checked })}
                />
                <span>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>Save pictures in the images folder</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Saved pictures (frames, compare frames and drawings) go into an &ldquo;images&rdquo; folder inside the visit folder instead of next to the video. If a folder can&rsquo;t be written to (for example a CD), pictures are saved in an images folder elsewhere and the message says where.
                  </div>
                </span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
                  <input type="checkbox" checked={settings.firstRunTips} onChange={(e) => save({ firstRunTips: e.target.checked })} />
                  <span>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>Show first-run tips</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Three short tips that point to the main controls (search, side menu, file list).</div>
                  </span>
                </label>
                <button type="button"
                  className="btn"
                  disabled={settings.sourceFolders.length === 0}
                  onClick={() => {
                    // Close Settings so the tips (on the Player screen) can be seen.
                    useAppStore.getState().replayTips()
                    closeSettings()
                  }}
                >
                  Show tips again
                </button>
              </div>
            </div>
          ) : null}

          {section === 'playback' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Play-all picture duration</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {PICTURE_DURATIONS.map((d) => {
                    const isSelected = d === nearest(settings.playAllPictureDurationSeconds, PICTURE_DURATIONS)
                    return (
                      <button type="button"
                        key={d}
                        className="btn"
                        aria-pressed={isSelected}
                        style={isSelected ? SELECTED_BUTTON_STYLE : undefined}
                        onClick={() => save({ playAllPictureDurationSeconds: d })}
                      >
                        {d}s
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>After a video ends (while Repeat is off)</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {AFTER_VIDEO_MODES.map((m) => {
                    const isSelected = settings.afterVideoEndsMode === m.id
                    return (
                      <button type="button"
                        key={m.id}
                        className="btn"
                        aria-pressed={isSelected}
                        style={isSelected ? SELECTED_BUTTON_STYLE : undefined}
                        onClick={() => save({ afterVideoEndsMode: m.id })}
                      >
                        {m.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Pictures during auto-advance</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {AUTO_ADVANCE_PICTURE_CHOICES.map((d) => {
                    const isSelected = d === nearest(settings.autoAdvancePictureSeconds, AUTO_ADVANCE_PICTURE_CHOICES)
                    return (
                      <button type="button"
                        key={d}
                        className="btn"
                        aria-pressed={isSelected}
                        style={isSelected ? SELECTED_BUTTON_STYLE : undefined}
                        onClick={() => save({ autoAdvancePictureSeconds: d })}
                      >
                        {d === 0 ? 'Skip' : `${d}s`}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Playback speed</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {PLAYBACK_SPEEDS.map((sp) => {
                    const isSelected = sp === nearest(settings.playbackSpeed, PLAYBACK_SPEEDS)
                    return (
                      <button type="button"
                        key={sp}
                        className="btn"
                        aria-pressed={isSelected}
                        style={isSelected ? SELECTED_BUTTON_STYLE : undefined}
                        onClick={() => save({ playbackSpeed: sp })}
                      >
                        {sp}x
                      </button>
                    )
                  })}
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  type="checkbox"
                  checked={settings.wheelStepFramesEnabled}
                  onChange={(e) => save({ wheelStepFramesEnabled: e.target.checked })}
                />
                <span>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>Step frames with mouse wheel</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Scroll over the video to step one frame per notch (Shift + wheel always steps 10 frames).
                  </div>
                </span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input type="checkbox" checked={settings.rememberPosition} onChange={(e) => save({ rememberPosition: e.target.checked })} />
                <span>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>Remember playback position</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Offers to resume where you left off next time you open the app.</div>
                </span>
              </label>
            </div>
          ) : null}

          {section === 'importExport' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Default export folder</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {settings.recentExportFolders[0] ? mask(settings.recentExportFolders[0]) : 'Not set'}
                  </div>
                  <button type="button" className="btn" onClick={() => reportFailure(pickExportFolder(), 'Could not set the folder.')}>
                    Browse&hellip;
                  </button>
                </div>
                {settings.recentExportFolders.length > 1 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {settings.recentExportFolders.slice(1).map((f) => (
                      <button type="button"
                        key={f}
                        className="btn"
                        style={{ height: 30, fontSize: 12 }}
                        onClick={() => save({ recentExportFolders: pushRecentFolder(settings.recentExportFolders, f) })}
                        title={mask(f)}
                      >
                        {folderChipLabel(mask(f))}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input
                  type="checkbox"
                  checked={settings.rememberLastExportFolder}
                  onChange={(e) => save({ rememberLastExportFolder: e.target.checked })}
                />
                <span>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>Remember last export folder</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Each export's folder becomes the "Default export folder" shown above, so the next export opens there.
                    When off, exports always open in the default folder.
                  </div>
                </span>
              </label>

              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Default import folder</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {settings.recentImportFolders[0] ? mask(settings.recentImportFolders[0]) : 'Not set'}
                  </div>
                  <button type="button" className="btn" onClick={() => reportFailure(pickImportFolder(), 'Could not set the folder.')}>
                    Browse&hellip;
                  </button>
                </div>
                {settings.recentImportFolders.length > 1 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {settings.recentImportFolders.slice(1).map((f) => (
                      <button type="button"
                        key={f}
                        className="btn"
                        style={{ height: 30, fontSize: 12 }}
                        onClick={() => save({ recentImportFolders: pushRecentFolder(settings.recentImportFolders, f) })}
                        title={mask(f)}
                      >
                        {folderChipLabel(mask(f))}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>Imported folders</div>
                {settings.importedPackages.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No packages imported yet.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {settings.importedPackages.map((p) => (
                      <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 600 }}>{mask(p.name)}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mask(p.folderPath)}</div>
                        </div>
                        {p.missing ? (
                          <>
                            <span className="badge" style={{ background: 'var(--danger)' }}>
                              missing
                            </span>
                            <button type="button" className="btn" style={{ height: 30, fontSize: 12 }} onClick={() => openRelink({ kind: 'imported_package', packageId: p.id, deadPath: p.folderPath })}>
                              Locate&hellip;
                            </button>
                          </>
                        ) : (
                          <span className="badge" style={{ background: 'var(--success)' }}>
                            ok
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {section === 'shortcuts' ? (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <tbody>
                {SHORTCUTS.map(([key, desc]) => (
                  <tr key={key}>
                    <td style={{ padding: '7px 0', width: 190, verticalAlign: 'top' }}>
                      <span style={{ fontFamily: 'Consolas, monospace', padding: '2px 8px', borderRadius: 4, border: '1px solid var(--border)', whiteSpace: 'nowrap' }}>{key}</span>
                    </td>
                    <td style={{ padding: '7px 0', color: 'var(--text-muted)' }}>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {section === 'about' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 14 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>ECM Player</div>
                <div style={{ color: 'var(--text-muted)' }}>Every loop, every frame, every detail.</div>
              </div>

              <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>Rasika Kulasinghe</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Developer</div>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 13 }}>
                  <a href="mailto:rasikakulasinghe@gmail.com" target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>
                    rasikakulasinghe@gmail.com
                  </a>
                  <button type="button"
                    onClick={() => flash('website')}
                    style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent-light)', cursor: 'pointer', fontSize: 13 }}
                  >
                    {flashId === 'website' ? 'Link not set yet' : 'www.rasikakulasinghe.com'}
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  {DEV_SOCIAL.map((s) => (
                    <button type="button"
                      key={s.label}
                      className="icon-btn"
                      title={s.label}
                      onClick={() => flash(s.label)}
                      style={{ position: 'relative', width: 36, height: 36 }}
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                        <path d={s.d} />
                      </svg>
                      {flashId === s.label ? (
                        <span
                          style={{
                            position: 'absolute',
                            bottom: '110%',
                            left: '50%',
                            transform: 'translateX(-50%)',
                            whiteSpace: 'nowrap',
                            background: 'var(--bg-button-hover)',
                            border: '1px solid var(--border)',
                            borderRadius: 6,
                            padding: '3px 8px',
                            fontSize: 11
                          }}
                        >
                          Link not set yet
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                Not for primary diagnosis — a review and teaching tool, not a clinical diagnostic device. All patient and
                assessment data stays on this device; nothing here ever makes a network call.
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
