import { useEffect, useRef, useState } from 'react'
import { viewFilterCss } from './lib/sideView'
import { toFileUrl } from './lib/fileUrl'
import { badgeFor } from './lib/badge'
import { DrawingLayer } from './lib/drawingShapes'
import UnpreviewablePlaceholder from './components/UnpreviewablePlaceholder'
import type { PatientTreeNode, ProjectorSyncPayload, Recording, Shape } from '@shared/types'
import { maskedPatientName, maskText } from '@shared/patientMask'

function findPatient(patients: PatientTreeNode[], recordingId: number): PatientTreeNode | null {
  for (const p of patients) {
    for (const a of p.assessments) {
      if (a.recordings.some((r) => r.id === recordingId)) return p
    }
  }
  return null
}

/**
 * A second, chrome-light window that live-mirrors the main Stage: the same
 * recording, played/seeked to the same frame, under the same zoom/pan/
 * brightness/contrast, with the same drawings on top (including the stroke
 * currently being drawn). It has no interactive controls of its own --
 * everything here follows `projector:sync` pushes from the Stage. The header
 * row is read-only identification (badge/patient/file), not a control.
 *
 * The video/image file is loaded locally (same recordingId, same
 * `ensurePlayable`/local path as the main window) rather than streaming
 * frames over IPC; sync just tells this window which frame to show. For an
 * annotated picture in draw mode, sync instead names the pristine base image
 * (`baseImagePath`) the Stage is showing, and `imageVersion` cache-busts the
 * file after an in-place re-save.
 */
export default function ProjectorWindow({ recordingId }: { recordingId: number }): JSX.Element {
  const [recording, setRecording] = useState<Recording | null>(null)
  const [patient, setPatient] = useState<PatientTreeNode | null>(null)
  const [allPatients, setAllPatients] = useState<PatientTreeNode[]>([])
  const [hideNamesAtOpen, setHideNamesAtOpen] = useState(false)
  const [path, setPath] = useState<string | null>(null)
  const [payload, setPayload] = useState<ProjectorSyncPayload | null>(null)
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number } | null>(null)
  const [loadedImageSrc, setLoadedImageSrc] = useState<string | null>(null)
  const [failedBaseSrc, setFailedBaseSrc] = useState<string | null>(null)
  const shownShapesRef = useRef<Shape[]>([])
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    void (async () => {
      const [rec, patients, playable, settings] = await Promise.all([
        window.api.library.getRecording(recordingId),
        window.api.library.getPatientTree(),
        window.api.playback.ensurePlayable(recordingId),
        // Separate renderer: read Hide patient names directly (the audience must not see names either).
        window.api.settings.get()
      ])
      setRecording(rec)
      setPatient(findPatient(patients, recordingId))
      setAllPatients(patients)
      setHideNamesAtOpen(settings.hidePatientNames)
      setPath(playable.path)
    })()
  }, [recordingId])

  useEffect(() => {
    const off = window.api.projector.onSync(setPayload)
    return off
  }, [])

  // Follow the mirrored frame by seeking the local <video> -- this window has
  // no transport controls of its own, it just tracks the Stage's position.
  useEffect(() => {
    const el = videoRef.current
    if (!el || !payload || !recording?.fps) return
    const target = payload.frame / recording.fps
    if (Math.abs(el.currentTime - target) > 1 / recording.fps) {
      el.currentTime = target
    }
  }, [payload?.frame, recording?.fps])

  if (payload?.blank) {
    return <div style={{ width: '100vw', height: '100vh', background: '#000' }} />
  }

  const isImage = recording?.kind === 'image'
  // The Stage pushes the live setting with every sync; before the first push, use the value read at open.
  const hideNames = payload?.hidePatientNames ?? hideNamesAtOpen
  const patientName = patient ? (hideNames ? maskedPatientName(patient.id) : patient.name) : null
  const fileNameShown = recording ? (hideNames ? maskText(recording.fileName, allPatients) : recording.fileName) : ''
  // No current ingestion path inserts a `kind: 'other'` recording row, but
  // the type system allows it -- mirror Stage.tsx's placeholder instead of
  // assuming the file is video-playable.
  const isOther = recording?.kind === 'other'
  const filterCss = payload ? `brightness(${payload.brightness}%) contrast(${payload.contrast}%)` : 'none'
  const syncedShapes = payload ? (payload.inProgress ? [...payload.shapes, payload.inProgress] : payload.shapes) : []
  // Base image (draw mode on an annotated picture) or the file itself; falls back to the file if the base fails to load.
  const wantedImageSrc = path
    ? payload?.baseImagePath && failedBaseSrc !== payload.baseImagePath
      ? toFileUrl(payload.baseImagePath)
      : toFileUrl(path, payload?.imageVersion)
    : null
  // The shape set belongs to the image the Stage chose: until that image has
  // actually loaded here, keep drawing the previous set over the previous
  // image, so toggling draw mode never briefly doubles or drops saved drawings.
  const imageReady = !isImage || wantedImageSrc === loadedImageSrc
  if (imageReady) shownShapesRef.current = syncedShapes
  const shapes = imageReady ? syncedShapes : shownShapesRef.current
  const badge = recording ? badgeFor(recording) : null

  return (
    <div style={{ height: '100vh', width: '100vw', background: '#000', display: 'flex', flexDirection: 'column', color: 'var(--text)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: 'var(--bg-titlebar)', flex: 'none', pointerEvents: 'none' }}>
        {badge ? (
          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: badge.color, color: '#fff' }}>{badge.label}</span>
        ) : null}
        <span style={{ fontSize: 15, fontWeight: 600 }}>{patientName ?? 'Linked file'}</span>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{fileNameShown}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>ECM Player — Projector</span>
      </div>
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', minHeight: 0 }}>
      <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
      {path ? (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            transform: `translate(${payload?.pan.x ?? 0}px, ${payload?.pan.y ?? 0}px) scale(${payload?.zoom ?? 1})`,
            transformOrigin: 'center center',
            filter: filterCss
          }}
        >
          {isImage ? (
            <img
              src={wantedImageSrc ?? undefined}
              onError={() => {
                if (payload?.baseImagePath) setFailedBaseSrc(payload.baseImagePath)
              }}
              alt=""
              draggable={false}
              onLoad={(e) => {
                setMediaSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                setLoadedImageSrc(wantedImageSrc)
              }}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
            />
          ) : isOther ? (
            <UnpreviewablePlaceholder />
          ) : (
            <video
              ref={videoRef}
              src={toFileUrl(path)}
              muted
              onLoadedMetadata={(e) => setMediaSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
              style={{ maxWidth: '100%', maxHeight: '100%' }}
            />
          )}
          {mediaSize ? <DrawingLayer shapes={shapes} mediaW={mediaSize.w} mediaH={mediaSize.h} now={Date.now()} /> : null}
        </div>
      ) : (
        <div style={{ color: 'var(--text-muted)' }}>Loading…</div>
      )}
      </div>
      {payload?.compare ? <CompareMirror key={payload.compare.recordingId} compare={payload.compare} imageVersion={payload.imageVersion} /> : null}
      </div>
    </div>
  )
}

/**
 * Guide §7 "Screen button: the projector shows both sides." The right side of
 * a compare, mirrored like the main side: same recording, seeked to the
 * Stage's time for it, with that side's own drawings on top.
 */
function CompareMirror({ compare, imageVersion }: { compare: NonNullable<ProjectorSyncPayload['compare']>; imageVersion?: number }): JSX.Element {
  const [recording, setRecording] = useState<Recording | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number } | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([window.api.library.getRecording(compare.recordingId), window.api.playback.ensurePlayable(compare.recordingId)])
      .then(([rec, playable]) => {
        if (cancelled) return
        setRecording(rec)
        setPath(rec?.kind === 'image' ? rec.filePath : playable.path)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [compare.recordingId])

  useEffect(() => {
    const el = videoRef.current
    if (!el || recording?.kind === 'image') return
    const tolerance = recording?.fps ? 1 / recording.fps : 0.05
    if (Math.abs(el.currentTime - compare.time) > tolerance) el.currentTime = compare.time
  }, [compare.time, recording?.kind, recording?.fps])

  const view = compare.view
  const mediaFilter = view ? viewFilterCss(view) : undefined
  return (
    <div style={{ flex: 1, minWidth: 0, borderLeft: '2px solid #222', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {path ? (
        // That side's magnifier: media and drawings zoom/pan together; its sun filters the media only.
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            transform: view ? `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom})` : undefined,
            transformOrigin: 'center center'
          }}
        >
          {recording?.kind === 'image' ? (
            <img
              src={compare.baseImagePath ? toFileUrl(compare.baseImagePath) : toFileUrl(path, imageVersion)}
              alt=""
              draggable={false}
              onLoad={(e) => setMediaSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', filter: mediaFilter }}
            />
          ) : (
            <video
              ref={videoRef}
              src={toFileUrl(path)}
              muted
              onLoadedMetadata={(e) => setMediaSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', filter: mediaFilter }}
            />
          )}
          {mediaSize ? <DrawingLayer shapes={compare.shapes} mediaW={mediaSize.w} mediaH={mediaSize.h} now={Date.now()} /> : null}
        </div>
      ) : (
        <div style={{ color: 'var(--text-muted)' }}>Loading…</div>
      )}
    </div>
  )
}
