import type { HevcSupport } from '@shared/types'

let supported: HevcSupport | null = null

/**
 * Which HEVC profiles this machine's Chromium can decode in a `<video>` (hardware dependent; some
 * decode 8-bit Main only); sent with a playback request (CR-19).
 */
export function hevcSupported(): HevcSupport {
  if (supported === null) {
    const video = document.createElement('video')
    const decodes = (codecs: string): boolean => video.canPlayType(`video/mp4; codecs="${codecs}"`) === 'probably'
    supported = { main: decodes('hvc1.1.6.L93.B0'), main10: decodes('hvc1.2.4.L93.B0') }
  }
  return supported
}
