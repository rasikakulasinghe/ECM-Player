import { describe, expect, it } from 'vitest'
import { assessmentFolderNames, localPatientIdFor } from './importIds'

describe('localPatientIdFor', () => {
  it('namespaces hidden-name ids by export, keeps real ids', () => {
    const hidden = { exportId: 'aaaaaaaa-1111', hidePatientNames: true }
    const other = { exportId: 'bbbbbbbb-2222', hidePatientNames: true }
    expect(localPatientIdFor(hidden, 'P01')).toBe('aaaaaaaa-P01')
    expect(localPatientIdFor(hidden, 'P01')).not.toBe(localPatientIdFor(other, 'P01'))
    expect(localPatientIdFor({ exportId: 'x', hidePatientNames: false }, 'MRN7')).toBe('MRN7')
  })
})

describe('assessmentFolderNames', () => {
  it('gives same-named patients separate folders', () => {
    const m = assessmentFolderNames([
      { id: 'a', name: 'Jane Doe' },
      { id: 'b', name: 'jane doe' },
      { id: 'c', name: 'Jane Doe' },
      { id: 'd', name: 'Sam' }
    ])
    expect(m.get('a')).toBe('Jane Doe')
    expect(m.get('b')).toBe('jane doe (2)')
    expect(m.get('c')).toBe('Jane Doe (3)')
    expect(m.get('d')).toBe('Sam')
  })
})
