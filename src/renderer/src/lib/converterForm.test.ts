import { describe, expect, it } from 'vitest'
import type { ConverterSourceItem } from '@shared/types'
import { INITIAL_CONVERTER_FORM, formAfterHideChange, withSources } from './converterForm'

const item = (key: string, extra: Partial<ConverterSourceItem> = {}): ConverterSourceItem =>
  ({ key, label: key, filePath: `C:/${key}`, kind: 'video', isDicom: false, assessmentId: null, ...extra }) as ConverterSourceItem

describe('formAfterHideChange (N72, N125)', () => {
  it('ticks De-identify when hiding is turned on while another tab is shown', () => {
    expect(formAfterHideChange({ ...INITIAL_CONVERTER_FORM, deIdentify: false }, false, true).deIdentify).toBe(true)
  })
  it('keeps the user choice otherwise', () => {
    const unticked = { ...INITIAL_CONVERTER_FORM, deIdentify: false }
    expect(formAfterHideChange(unticked, true, true)).toBe(unticked)
    expect(formAfterHideChange({ ...INITIAL_CONVERTER_FORM, deIdentify: true }, true, false).deIdentify).toBe(true)
  })
  it('leaves a Converter never opened to follow the setting', () => {
    expect(formAfterHideChange(INITIAL_CONVERTER_FORM, true, false).deIdentify).toBeNull()
    expect(formAfterHideChange(INITIAL_CONVERTER_FORM, false, true).deIdentify).toBeNull()
  })
})

describe('withSources (N125)', () => {
  it('adds to what is there and replaces a source added again', () => {
    const next = withSources([item('a'), item('b')], [item('a', { label: 'new' }), item('c')])
    expect(next.map((s) => s.label)).toEqual(['new', 'b', 'c'])
  })
  it('a series added again replaces its separate clips (N33)', () => {
    const clip = item('s#1', { dicomClip: { seriesKey: 's' } as ConverterSourceItem['dicomClip'] })
    expect(withSources([clip], [item('s')]).map((s) => s.key)).toEqual(['s'])
  })
})
