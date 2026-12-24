import type { ConverterFormat, ConverterPreset, ConverterSourceItem, ConverterSourceScan } from '@shared/types'
import { deIdentifyAfterHideChange } from './converterRules'

/** What the Converter's left side holds. Kept in the store: switching tabs unmounts the screen (N125). */
export interface ConverterForm {
  sources: ConverterSourceItem[]
  format: ConverterFormat
  preset: ConverterPreset
  quality: number
  scalePercent: number
  stripAudio: boolean
  /** Null until the Converter is first opened: it then starts as Hide patient names is. */
  deIdentify: boolean | null
  /** Null = each patient's own folder. */
  destination: string | null
  /** "Add source…" is still reading what was picked. */
  reading: boolean
  /** Series found by "Add source…", waiting to be ticked. */
  dicomScan: ConverterSourceScan | null
}

export const INITIAL_CONVERTER_FORM: ConverterForm = {
  sources: [],
  format: 'same',
  preset: 'visually-lossless',
  quality: 18,
  scalePercent: 100,
  stripAudio: false,
  deIdentify: null,
  destination: null,
  reading: false,
  dicomScan: null
}

/** The form when Hide patient names changes, also while another tab is shown (N72, N125). */
export function formAfterHideChange(form: ConverterForm, hidBefore: boolean, hidesNow: boolean): ConverterForm {
  if (form.deIdentify === null) return form
  const deIdentify = deIdentifyAfterHideChange(form.deIdentify, hidBefore, hidesNow)
  return deIdentify === form.deIdentify ? form : { ...form, deIdentify }
}

/** `prev` with `items` added; one already there is replaced in place. */
export function withSources(prev: readonly ConverterSourceItem[], items: readonly ConverterSourceItem[]): ConverterSourceItem[] {
  // A series added again stands for its clips too (a resumed batch lists them one by one, N33).
  const added = new Set(items.map((i) => i.key))
  const byKey = new Map(prev.filter((s) => !s.dicomClip || !added.has(s.dicomClip.seriesKey)).map((s) => [s.key, s]))
  for (const item of items) byKey.set(item.key, item)
  return Array.from(byKey.values())
}
