import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { hevcSupported } from './lib/hevcSupport'
import { pictureFilterCss } from './lib/sideView'
import { mediaDisplayScale, panFromMedia } from './lib/projectorPan'
import { toFileUrl } from './lib/fileUrl'
import { badgeFor } from './lib/badge'
import { applyPlaybackSpeed, planMirror, projectorShapes, shownRecordingId } from './lib/projectorMirror'
import { DrawingLayer } from './lib/drawingShapes'
import UnpreviewablePlaceholder from './components/UnpreviewablePlaceholder'
import type { ProjectorApi, ProjectorHeader, ProjectorSyncPayload, Recording, Shape } from '@shared/types'
import { projectorHidesNames, visibleProjectorHeader } from './lib/projectorNames'

// This window's preload exposes only `ProjectorApi`: every call goes through this, so typecheck catches
// one the preload doesn't have (CR-7).
const api: ProjectorApi = window.api

/** The element's current size, kept up to date with a ResizeObserver (null until measured). */
function usePaneSize(): [(el: HTMLDivElement | null) => void, { width: number; height: number } | null] {
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  // Before paint, so the first frame doesn't show the pan at the wrong scale.
  useLayoutEffect(() => {
    if (!el) return
    const measure = (): void => {
      // The content box: the compare pane's left border isn't room for the media.
      const width = el.clientWidth
      const height = el.clientHeight
      setSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [el])
  return [setEl, size]
}

/**
 * The laser fades between syncs (its array no longer changes every frame), so re-render every frame
 * while a laser stroke is on screen -- on either side (F92).
 */
function useLaserFrames(hasLaser: boolean): void {
  const [, setFadeFrame] = useState(0)
  useEffect(() => {
    if (!hasLaser) return
    let raf = 0
    const tick = (): void => {
      setFadeFrame((n) => (n + 1) % 1_000_000)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [hasLaser])
}

/** Where a recording's file comes from here: pictures and unpreviewable files as they are, videos through the playable copy. */
async function playablePathFor(rec: Recording | null, token: string): Promise<string | null> {
  if (!rec) return null
  // F92: a `kind: 'other'` file is never sent to the transcode; it shows the placeholder.
  if (rec.kind === 'image' || rec.kind === 'other') return rec.filePath
  return (await api.playback.preview(rec.id, token, hevcSupported())).path
}

/**
 * A second, chrome-light window that follows the main window: whichever file is
 * opened there, or black when none is selected or the screen is blanked. It has
 * no interactive controls of its own -- everything follows `projector:sync`.
 */
export default function ProjectorWindow({ recordingId: openedWithId }: { recordingId: number }): JSX.Element {
  const [payload, setPayload] = useState<ProjectorSyncPayload | null>(null)
  useEffect(() => api.projector.onSync(setPayload), [])
  const shownId = shownRecordingId(openedWithId, payload)

  return (
    <>
      {shownId === null ? (
        <div style={{ width: '100vw', height: '100vh', background: '#000' }} />
      ) : (
        // Keyed: a switch starts from nothing, so no file ever shows another's picture, view or drawings.
        <RecordingMirror key={shownId} recordingId={shownId} payload={payload} />
      )}
      {/* Blank covers the mirror instead of removing it, so unblanking shows the picture where it is. */}
      {payload?.blank ? <div style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 100 }} /> : null}
    </>
  )
}

/** Counts the times to load again a file that failed: after Try again in the main window, or when pictures were saved. */
function useRetries(failed: boolean, sync: { imageVersion?: number; mediaTries?: number } | null): number {
  const [retries, setRetries] = useState(0)
  const failedRef = useRef(failed)
  failedRef.current = failed
  useEffect(() => {
    if (failedRef.current) setRetries((n) => n + 1)
  }, [sync?.imageVersion, sync?.mediaTries])
  return retries
}

/**
 * One recording, live-mirroring the main Stage: played/seeked to the same
 * frame, under the same zoom/pan/brightness/contrast, with the same drawings on
 * top (including the stroke currently being drawn). The header row is read-only
 * identification (badge/patient/file), not a control.
 *
 * The video/image file is loaded locally (same recordingId, same
 * `ensurePlayable`/local path as the main window) rather than streaming
 * frames over IPC; sync just tells this window which frame to show. For an
 * annotated picture in draw mode, sync instead names the pristine base image
 * (`baseImagePath`) the Stage is showing, and `imageVersion` cache-busts the
 * file after an in-place re-save.
 */
function RecordingMirror({ recordingId, payload }: { recordingId: number; payload: ProjectorSyncPayload | null }): JSX.Element {
  const [loadFailed, setLoadFailed] = useState(false)
  const [recording, setRecording] = useState<Recording | null>(null)
  const [header, setHeader] = useState<{ hideNames: boolean; text: ProjectorHeader | null } | null>(null)
  const [hideNamesAtOpen, setHideNamesAtOpen] = useState<boolean | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number } | null>(null)
  // The image painted now; `base`: it is an annotated picture's clean base.
  const [loadedImage, setLoadedImage] = useState<{ src: string; base: boolean } | null>(null)
  const [failedBaseSrc, setFailedBaseSrc] = useState<string | null>(null)
  // F92: the file itself (not a base) failed to show -- say so instead of a broken picture.
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null)
  const attempt = useRetries(loadFailed || failedImageSrc !== null, payload)
  const shownShapesRef = useRef<Shape[]>([])
  const videoRef = useRef<HTMLVideoElement>(null)
  const [paneRef, paneSize] = usePaneSize()

  useEffect(() => {
    setLoadFailed(false)
    setFailedImageSrc(null)
    let cancelled = false
    // Abortable: a switch to another recording stops a transcode nobody waits for any more.
    const token = crypto.randomUUID()
    // Separate renderer: read Hide patient names directly (the audience must not see names either).
    // F92: on its own, so a failed read doesn't stop the picture -- and then names stay hidden.
    api.projector
      .settings()
      .then((settings) => {
        if (!cancelled) setHideNamesAtOpen(settings.hidePatientNames)
      })
      .catch(() => {
        if (!cancelled) setHideNamesAtOpen(true)
      })
    void (async () => {
      const rec = await api.library.getRecording(recordingId)
      // Pictures are shown as they are -- never sent through the video transcode.
      const playablePath = await playablePathFor(rec, token)
      if (cancelled) return
      setRecording(rec)
      setPath(playablePath)
      if (!playablePath) setLoadFailed(true)
    })().catch(() => {
      if (!cancelled) setLoadFailed(true)
    })
    return () => {
      cancelled = true
      api.playback.cancelPreview(token)
    }
  }, [recordingId, attempt])

  // The Stage pushes the live setting with every sync; before the first push, use the value read at open.
  const hideNames = projectorHidesNames(payload?.hidePatientNames, hideNamesAtOpen)
  useEffect(() => {
    if (hideNames === null) return
    let cancelled = false
    void api.projector
      .headerFor(recordingId, hideNames)
      .then((text) => {
        if (!cancelled) setHeader({ hideNames, text })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [recordingId, hideNames])

  // A failed base image is forgotten when the picture or its version changes (E-90).
  useEffect(() => setFailedBaseSrc(null), [payload?.imageVersion])
  useLaserFrames(!!payload && (payload.shapes.some((sh) => sh.kind === 'laser') || payload.inProgress?.kind === 'laser'))

  useEffect(() => applyPlaybackSpeed(videoRef.current, payload?.speed), [payload?.speed, path])

  // Follow the Stage: play and pause with it, correct drift, and land on its exact position when it is
  // paused. This window has no transport controls of its own (A-67).
  useEffect(() => {
    const el = videoRef.current
    if (!el || !payload) return
    const plan = planMirror({ playing: !!payload.playing, time: payload.time, frame: payload.frame, fps: recording?.fps, elTime: el.currentTime, elPaused: el.paused })
    if (plan.seekTo !== null) el.currentTime = plan.seekTo
    if (plan.play === true) void el.play().catch(() => undefined)
    else if (plan.play === false) el.pause()
  }, [payload?.frame, payload?.time, payload?.playing, recording?.fps, path])

  const isImage = recording?.kind === 'image'
  const headerText = visibleProjectorHeader(header, hideNames)
  // No current ingestion path inserts a `kind: 'other'` recording row, but
  // the type system allows it -- mirror Stage.tsx's placeholder instead of
  // assuming the file is video-playable.
  const isOther = recording?.kind === 'other'
  const filterCss = payload ? pictureFilterCss(payload, { base: !!loadedImage?.base, viewInFile: isImage && !!payload.viewInFile }) : 'none'
  // While the base image failed and the annotated file is shown instead, its saved shapes are already burned in:
  // overlay only the unsaved ones (E-89).
  const syncedShapes = projectorShapes(payload, failedBaseSrc)
  // Base image (draw mode on an annotated picture) or the file itself; falls back to the file if the base fails to load.
  const wantedBasePath = payload?.baseImagePath && failedBaseSrc !== payload.baseImagePath ? payload.baseImagePath : null
  const wantedImageSrc = path ? (wantedBasePath ? toFileUrl(wantedBasePath) : toFileUrl(path, payload?.imageVersion)) : null
  // The shape set belongs to the image the Stage chose: until that image has
  // actually loaded here, keep drawing the previous set over the previous
  // image, so toggling draw mode never briefly doubles or drops saved drawings.
  const imageReady = !isImage || wantedImageSrc === (loadedImage?.src ?? null)
  if (imageReady) shownShapesRef.current = syncedShapes
  const imageFailed = isImage && wantedImageSrc !== null && failedImageSrc === wantedImageSrc
  const shapes = imageFailed ? [] : imageReady ? syncedShapes : shownShapesRef.current
  const badge = recording ? badgeFor(recording) : null
  // The pan arrives in media px: show it at this pane's own scale (media here, as on the Stage, never grows past natural size).
  const displayScale = mediaDisplayScale(paneSize, mediaSize?.w, mediaSize?.h, false)
  const pan = payload ? panFromMedia(payload.pan, displayScale) : { x: 0, y: 0 }
  // F63: the drawings sit over the picture as shown (centred, never enlarged), not over the whole pane.
  const drawBox = mediaSize ? { width: mediaSize.w * displayScale, height: mediaSize.h * displayScale } : undefined

  return (
    <div style={{ height: '100vh', width: '100vw', background: '#000', display: 'flex', flexDirection: 'column', color: 'var(--text)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: 'var(--bg-titlebar)', flex: 'none', pointerEvents: 'none' }}>
        {badge ? (
          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: badge.color, color: '#fff' }}>{badge.label}</span>
        ) : null}
        <span style={{ fontSize: 15, fontWeight: 600 }}>{recording && headerText ? headerText.patientLabel ?? 'Linked file' : ''}</span>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{recording ? headerText?.fileName : ''}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>ECM Player — Projector</span>
      </div>
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', minHeight: 0 }}>
      <div ref={paneRef} style={{ flex: 1, minWidth: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
      {path ? (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${payload?.zoom ?? 1})`,
            transformOrigin: 'center center'
          }}
        >
          {isImage && imageFailed ? (
            <div style={{ color: 'var(--text-muted)' }}>Couldn&rsquo;t load this recording.</div>
          ) : isImage ? (
            <img
              src={wantedImageSrc ?? undefined}
              onError={() => {
                // A failed base falls back to the file (E-90); a failed file shows a message, not a broken picture.
                if (payload?.baseImagePath && failedBaseSrc !== payload.baseImagePath) setFailedBaseSrc(payload.baseImagePath)
                else setFailedImageSrc(wantedImageSrc)
              }}
              alt=""
              draggable={false}
              onLoad={(e) => {
                setMediaSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                if (wantedImageSrc) setLoadedImage({ src: wantedImageSrc, base: wantedBasePath !== null })
              }}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', filter: filterCss }}
            />
          ) : isOther ? (
            <UnpreviewablePlaceholder />
          ) : (
            <video
              ref={videoRef}
              src={toFileUrl(path)}
              muted
              onError={() => {
                setLoadFailed(true)
                setPath(null)
              }}
              onLoadedMetadata={(e) => {
                applyPlaybackSpeed(e.currentTarget, payload?.speed)
                setMediaSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })
              }}
              style={{ maxWidth: '100%', maxHeight: '100%', filter: filterCss }}
            />
          )}
          {mediaSize ? <DrawingLayer shapes={shapes} mediaW={mediaSize.w} mediaH={mediaSize.h} now={Date.now()} box={drawBox} /> : null}
        </div>
      ) : (
        <div style={{ color: 'var(--text-muted)' }}>{loadFailed ? "Couldn't load this recording." : 'Loading…'}</div>
      )}
      </div>
      {payload?.compare ? <CompareMirror key={payload.compare.recordingId} compare={payload.compare} imageVersion={payload.imageVersion} speed={payload.speed} mediaTries={payload.mediaTries} /> : null}
      </div>
    </div>
  )
}

/**
 * Guide §7 "Screen button: the projector shows both sides." The right side of
 * a compare, mirrored like the main side: same recording, seeked to the
 * Stage's time for it, with that side's own drawings on top.
 */
function CompareMirror({ compare, imageVersion, speed, mediaTries }: { compare: NonNullable<ProjectorSyncPayload['compare']>; imageVersion?: number; speed?: number; mediaTries?: number }): JSX.Element {
  const [recording, setRecording] = useState<Recording | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const attempt = useRetries(failed, { imageVersion, mediaTries })
  // A pristine base that fails to load falls back to the annotated file (E-91).
  const [baseFailed, setBaseFailed] = useState(false)
  /** The image painted now is the base. */
  const [baseLoaded, setBaseLoaded] = useState(false)
  useEffect(() => setBaseFailed(false), [compare.baseImagePath, compare.recordingId])
  const videoRef = useRef<HTMLVideoElement>(null)
  const [paneRef, paneSize] = usePaneSize()

  useLaserFrames(compare.shapes.some((sh) => sh.kind === 'laser'))

  useEffect(() => {
    setFailed(false)
    let cancelled = false
    const token = crypto.randomUUID()
    // Pictures are shown as they are -- never sent through the video transcode (A-66).
    void api.library
      .getRecording(compare.recordingId)
      .then(async (rec) => ({ rec, path: await playablePathFor(rec, token) }))
      .then(({ rec, path: playablePath }) => {
        if (cancelled) return
        setRecording(rec)
        setPath(playablePath)
        if (!playablePath) setFailed(true)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      api.playback.cancelPreview(token)
    }
  }, [compare.recordingId, attempt])

  useEffect(() => applyPlaybackSpeed(videoRef.current, speed), [speed, path])

  // Follow the right side like the main one: play along and correct only a real drift (CR-20).
  useEffect(() => {
    const el = videoRef.current
    if (!el || recording?.kind === 'image') return
    const plan = planMirror({ playing: !!compare.playing, time: compare.time, frame: 0, fps: recording?.fps, elTime: el.currentTime, elPaused: el.paused })
    if (plan.seekTo !== null) el.currentTime = plan.seekTo
    if (plan.play === true) void el.play().catch(() => undefined)
    else if (plan.play === false) el.pause()
  }, [compare.time, compare.playing, recording?.kind, recording?.fps, path])

  // The annotated file standing in for a base that failed already shows its saved shapes (E-89).
  const burned = new Set(baseFailed ? compare.burnedShapeIds ?? [] : [])
  const shapes = compare.shapes.filter((s) => !burned.has(s.id))
  const view = compare.view
  const showBase = !!compare.baseImagePath && !baseFailed
  const mediaFilter = view ? pictureFilterCss(view, { base: baseLoaded, viewInFile: recording?.kind === 'image' && !!compare.viewInFile }) : undefined
  // The pan arrives in media px: show it at this pane's own "contain" scale.
  const pan = view ? panFromMedia(view.pan, mediaDisplayScale(paneSize, mediaSize?.w, mediaSize?.h, true)) : null
  return (
    <div ref={paneRef} style={{ flex: 1, minWidth: 0, borderLeft: '2px solid #222', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {path ? (
        // That side's magnifier: media and drawings zoom/pan together; its sun filters the media only.
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            transform: view && pan ? `translate(${pan.x}px, ${pan.y}px) scale(${view.zoom})` : undefined,
            transformOrigin: 'center center'
          }}
        >
          {recording?.kind === 'image' ? (
            <img
              src={compare.baseImagePath && showBase ? toFileUrl(compare.baseImagePath) : toFileUrl(path, imageVersion)}
              onError={() => {
                if (showBase) {
                  setBaseFailed(true)
                  return
                }
                setFailed(true)
                setPath(null)
              }}
              alt=""
              draggable={false}
              onLoad={(e) => {
                setMediaSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                setBaseLoaded(showBase)
              }}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', filter: mediaFilter }}
            />
          ) : recording?.kind === 'other' ? (
            <UnpreviewablePlaceholder />
          ) : (
            <video
              ref={videoRef}
              src={toFileUrl(path)}
              muted
              onError={() => {
                setFailed(true)
                setPath(null)
              }}
              onLoadedMetadata={(e) => {
                applyPlaybackSpeed(e.currentTarget, speed)
                setMediaSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })
              }}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', filter: mediaFilter }}
            />
          )}
          {mediaSize ? <DrawingLayer shapes={shapes} mediaW={mediaSize.w} mediaH={mediaSize.h} now={Date.now()} /> : null}
        </div>
      ) : (
        <div style={{ color: 'var(--text-muted)' }}>{failed ? "Couldn't load this recording." : 'Loading…'}</div>
      )}
    </div>
  )
}
