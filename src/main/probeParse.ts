// Electron-free: what ffprobe's JSON says about a file's video (T11).

export interface ProbeResult {
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
  /** ffprobe's profile name ("Main 10", "Rext"), when it gives one. */
  profile: string | null
  /** ffprobe's `pix_fmt` of the video stream ("yuv420p10le"), when it gives one. */
  pixFmt?: string | null
  width?: number | null
  height?: number | null
}

interface FfprobeStream {
  width?: number
  height?: number
  codec_type?: string
  codec_name?: string
  profile?: string
  pix_fmt?: string
  r_frame_rate?: string
  avg_frame_rate?: string
  nb_frames?: string
  duration?: string
}

interface FfprobeOutput {
  streams?: FfprobeStream[]
  format?: { duration?: string }
}

export function parseFrameRate(rate: string | undefined): number | null {
  if (!rate) return null
  const [num, den] = rate.split('/').map(Number)
  if (!den) return num || null
  return den === 0 ? null : num / den
}

/** ffprobe's `-print_format json -show_format -show_streams` output, read for the first video stream. */
export function parseProbe(stdout: string): ProbeResult {
  const parsed = JSON.parse(stdout) as FfprobeOutput
  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video')

  const fps = parseFrameRate(videoStream?.avg_frame_rate) ?? parseFrameRate(videoStream?.r_frame_rate)
  const duration = Number(videoStream?.duration ?? parsed.format?.duration) || null
  let frameCount = Number(videoStream?.nb_frames) || null
  if (!frameCount && fps && duration) {
    frameCount = Math.round(fps * duration)
  }

  return {
    fps,
    frameCount,
    duration,
    codec: videoStream?.codec_name ?? null,
    profile: videoStream?.profile ?? null,
    pixFmt: videoStream?.pix_fmt ?? null,
    width: videoStream?.width ?? null,
    height: videoStream?.height ?? null
  }
}
