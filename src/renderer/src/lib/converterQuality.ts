import type { ConverterJobOptions } from '@shared/types'

/** Preset quality values are x264 CRFs; x265 reaches similar quality at a CRF about 4 higher. */
const X265_CRF_OFFSET = 4

type Choice = Pick<ConverterJobOptions, 'format' | 'preset'>

function offsetFor({ format, preset }: Choice): number {
  return format === 'h265' && (preset ?? 'custom') !== 'custom' ? X265_CRF_OFFSET : 0
}

/** The slider's value -> the CRF a batch is started with. */
export function batchCrf(sliderQuality: number, choice: Choice): number {
  return sliderQuality + offsetFor(choice)
}

/** A saved batch's CRF -> the slider's value, so starting it again doesn't add the offset twice (CR-34). */
export function sliderQuality(crf: number, choice: Choice): number {
  return crf - offsetFor(choice)
}
