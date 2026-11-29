import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useAppStore } from "../state/store";
import { toFileUrl } from "../lib/fileUrl";
import { maskForDisplay } from "../lib/usePatientMask";

function formatTime(t: number): string {
  if (!Number.isFinite(t)) return "00:00.00";
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(2).padStart(5, "0");
  return `${String(m).padStart(2, "0")}:${s}`;
}

export interface ComparePanelCaptureSource {
  el: HTMLVideoElement | HTMLImageElement;
  width: number;
  height: number;
  /** 0 for an image-kind recording, which has no time axis. */
  currentTime: number;
}

export interface ComparePanelHandle {
  /** The compare pane's current frame source, or null when there's nothing ready to capture. */
  getCaptureSource(): ComparePanelCaptureSource | null;
}

interface ComparePanelProps {
  /** Whether this pane's playback should follow the main stage's time proportionally. */
  linked: boolean;
  /** Which pane ("C" without Shift) and keyboard focus (`[`/`]`) currently target: 0 = main stage, 1 = this pane. */
  activePane: 0 | 1;
  mainCurrentTime: number;
  mainPlaying: boolean;
  mainDuration: number;
}

const ComparePanel = forwardRef<ComparePanelHandle, ComparePanelProps>(
  function ComparePanel(
    { linked, activePane, mainCurrentTime, mainPlaying, mainDuration },
    ref,
  ) {
    const compareRecording = useAppStore((s) => s.compareRecording);
    const thumbVersion = useAppStore((s) => s.thumbVersion);
    const toggleCompare = useAppStore((s) => s.toggleCompare);
    const toggleCompareLink = useAppStore((s) => s.toggleCompareLink);
    const swapCompare = useAppStore((s) => s.swapCompare);
    const openCompareChooser = useAppStore((s) => s.openCompareChooser);
    const setCompareActivePane = useAppStore((s) => s.setCompareActivePane);

    const [playbackPath, setPlaybackPath] = useState<string | null>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const imgRef = useRef<HTMLImageElement>(null);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);

    const isVideo = !!compareRecording && compareRecording.kind !== "image";

    useEffect(() => {
      setPlaybackPath(null);
      setCurrentTime(0);
      setDuration(0);
      if (!compareRecording) return;
      void (async () => {
        if (compareRecording.kind === "image") {
          setPlaybackPath(compareRecording.filePath);
          return;
        }
        const result = await window.api.playback.ensurePlayable(
          compareRecording.id,
        );
        setPlaybackPath(result.path);
      })();
    }, [compareRecording]);

    function step(delta: number): void {
      const el = videoRef.current;
      if (!el || !compareRecording?.fps) return;
      el.pause();
      el.currentTime = Math.max(
        0,
        el.currentTime + delta / compareRecording.fps,
      );
    }

    function togglePlay(): void {
      const el = videoRef.current;
      if (!el) return;
      if (el.paused) void el.play();
      else el.pause();
    }

    // Link-sync: when linked, follow the main stage's time proportionally
    // (duration-ratio mapping, no manual offset) instead of a fixed delta --
    // skipped for an image-kind compare recording, which has no time axis.
    useEffect(() => {
      if (!linked || !isVideo) return;
      const el = videoRef.current;
      if (!el || !mainDuration || !duration) return;
      const target = Math.max(
        0,
        Math.min(duration, (mainCurrentTime / mainDuration) * duration),
      );
      if (Math.abs(el.currentTime - target) > 0.2) {
        el.currentTime = target;
      }
    }, [linked, isVideo, mainCurrentTime, mainDuration, duration]);

    useEffect(() => {
      if (!linked || !isVideo) return;
      const el = videoRef.current;
      if (!el) return;
      if (mainPlaying && el.paused) void el.play();
      else if (!mainPlaying && !el.paused) el.pause();
    }, [linked, isVideo, mainPlaying]);

    useImperativeHandle(
      ref,
      () => ({
        getCaptureSource() {
          if (!compareRecording || !playbackPath) return null;
          if (compareRecording.kind === "image") {
            const el = imgRef.current;
            if (!el || !el.naturalWidth || !el.naturalHeight) return null;
            return {
              el,
              width: el.naturalWidth,
              height: el.naturalHeight,
              currentTime: 0,
            };
          }
          const el = videoRef.current;
          if (!el || !el.videoWidth || !el.videoHeight) return null;
          return {
            el,
            width: el.videoWidth,
            height: el.videoHeight,
            currentTime: el.currentTime,
          };
        },
      }),
      [compareRecording, playbackPath],
    );

    const isActivePane = activePane === 1;

    return (
      <div
        style={{
          width: "50%",
          flex: "none",
          borderLeft: "1px solid var(--border)",
          outline: isActivePane ? "2px solid var(--accent)" : "none",
          outlineOffset: -2,
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
          background: "#000",
        }}
      >
        {/* Guide §7 "The compare buttons above the two pictures". */}
        <div
          style={{
            padding: "6px 10px",
            display: "flex",
            alignItems: "center",
            gap: 6,
            background: "var(--bg-header)",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <button
            type="button"
            className="btn"
            aria-pressed={linked}
            disabled={!compareRecording}
            style={{
              height: 30,
              padding: "0 10px",
              fontWeight: 600,
              color: linked ? "var(--accent)" : undefined,
            }}
            title={
              linked
                ? "Linked: one Play runs both (L)"
                : "Unlinked: each side has its own play bar (L)"
            }
            onClick={toggleCompareLink}
          >
            {linked ? "🔗 Linked" : "Unlinked"}
          </button>
          <button
            type="button"
            className="btn"
            style={{ height: 30, padding: "0 10px" }}
            disabled={!compareRecording}
            title="Change left and right"
            onClick={swapCompare}
          >
            ⇄ Swap
          </button>
          <div
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 12.5,
              color: "var(--text-muted)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {compareRecording ? maskForDisplay(compareRecording.fileName) : ""}
          </div>
          <button
            className="btn"
            style={{ height: 30, padding: "0 10px" }}
            title="Close compare (Esc or Ctrl+D)"
            onClick={toggleCompare}
          >
            ✕ Close compare
          </button>
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: 0,
            position: "relative",
          }}
          role="region"
          aria-label={isActivePane ? "Right side (active)" : "Right side"}
          onMouseDown={() => {
            if (compareRecording) setCompareActivePane(1);
          }}
        >
          {isActivePane ? <ActiveTag /> : null}
          {compareRecording ? (
            <button
              type="button"
              className="icon-btn"
              title="Pick a different recording for the right side"
              aria-label="Pick a different recording for the right side"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => openCompareChooser("right")}
              style={{
                position: "absolute",
                top: 8,
                right: 8,
                width: 32,
                height: 32,
                zIndex: 2,
                background: "rgba(0,0,0,.55)",
                color: "#fff",
                borderRadius: 6,
              }}
            >
              ⇆
            </button>
          ) : null}
          {!compareRecording ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openCompareChooser("right")}
            >
              Choose a recording…
            </button>
          ) : !playbackPath ? (
            <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
              Preparing…
            </div>
          ) : compareRecording.kind === "image" ? (
            <img
              ref={imgRef}
              src={toFileUrl(playbackPath, thumbVersion)}
              alt={compareRecording.fileName}
              style={{
                maxWidth: "100%",
                maxHeight: "100%",
                objectFit: "contain",
              }}
            />
          ) : (
            <video
              ref={videoRef}
              src={toFileUrl(playbackPath)}
              style={{ maxWidth: "100%", maxHeight: "100%" }}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onSeeked={(e) => setCurrentTime(e.currentTarget.currentTime)}
            />
          )}
        </div>
        {compareRecording && compareRecording.kind !== "image" ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "10px 12px",
              borderTop: "1px solid var(--border)",
            }}
          >
            <button
              className="btn btn-primary"
              style={{ height: 34, padding: "0 14px" }}
              onClick={togglePlay}
              disabled={linked && isVideo}
              title={
                linked && isVideo
                  ? "Unlink to control this pane directly"
                  : undefined
              }
            >
              Play
            </button>
            <button
              className="btn"
              style={{ height: 34, padding: "0 10px" }}
              onClick={() => step(-1)}
              disabled={linked && isVideo}
              title={
                linked && isVideo
                  ? "Unlink to control this pane directly"
                  : "Previous frame"
              }
            >
              −1
            </button>
            <button
              className="btn"
              style={{ height: 34, padding: "0 10px" }}
              onClick={() => step(1)}
              disabled={linked && isVideo}
              title={
                linked && isVideo
                  ? "Unlink to control this pane directly"
                  : "Next frame"
              }
            >
              +1
            </button>
            <div
              style={{
                fontSize: 12,
                color: "var(--text-muted)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatTime(currentTime)}
            </div>
          </div>
        ) : null}
      </div>
    );
  },
);

/** The "Active" tag on the side your keys act on (guide §7). */
export function ActiveTag(): JSX.Element {
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        top: 8,
        left: 8,
        zIndex: 2,
        padding: "2px 8px",
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: ".04em",
        background: "var(--accent)",
        color: "#fff",
        pointerEvents: "none",
      }}
    >
      Active
    </div>
  );
}

export default ComparePanel;
