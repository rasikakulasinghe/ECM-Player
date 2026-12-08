let supported: boolean | null = null

/** Whether this machine's Chromium can decode HEVC in a `<video>` (hardware dependent); sent with a playback request (CR-19). */
export function hevcSupported(): boolean {
  if (supported === null) supported = document.createElement('video').canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"') === 'probably'
  return supported
}
