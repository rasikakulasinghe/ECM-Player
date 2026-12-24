import { describe, expect, it } from 'vitest'
import { exportMasker, maskPatientNames, maskText, maskedPatientName, segmentHasName, incomingMasker, incomingPatients } from './patientMask'

const patients = [
  { id: '1042', name: 'Jane Doe' },
  { id: '77', name: 'Smith, Alan' },
  { id: '5', name: 'Ann' },
  { id: '9', name: 'José Peña' }
]

describe('segmentHasName', () => {
  it('matches the full name in either order, ignoring case, spacing and punctuation', () => {
    expect(segmentHasName('JANE_DOE 2024-03', 'Jane Doe')).toBe(true)
    expect(segmentHasName('Doe Jane echo', 'Jane Doe')).toBe(true)
    expect(segmentHasName('Alan Smith', 'Smith, Alan')).toBe(true)
  })

  it('matches a distinctive word on its own (surname-only folders) as a whole word', () => {
    expect(segmentHasName('SMITH_2024', 'Smith, Alan')).toBe(true)
    expect(segmentHasName('Smithson', 'Smith, Alan')).toBe(false)
  })

  it('matches a one-word name only as a whole word', () => {
    expect(segmentHasName('Ann 2024', 'Ann')).toBe(true)
    expect(segmentHasName('Annotations', 'Ann')).toBe(false)
  })

  it('folds accents', () => {
    expect(segmentHasName('Jose Pena echo', 'José Peña')).toBe(true)
  })

  it('leaves ordinary folder names alone', () => {
    expect(segmentHasName('echo', 'Jane Doe')).toBe(false)
    expect(segmentHasName('images', 'Jane Doe')).toBe(false)
    expect(segmentHasName('anything', '')).toBe(false)
  })
})

describe('maskText', () => {
  it('replaces only the name, keeping separators, dates and extensions', () => {
    expect(maskText('D:\\Patients\\Jane Doe 2024\\echo\\Jane_Doe_clip_f12.png', patients)).toBe(
      'D:\\Patients\\Patient #1042 2024\\echo\\Patient #1042_clip_f12.png'
    )
    expect(maskText('/data/Alan_Smith/images', patients)).toBe('/data/Patient #77/images')
  })

  it('handles UNC paths and leaves non-matching text alone', () => {
    expect(maskText('\\\\server\\share\\Jane Doe', patients)).toBe('\\\\server\\share\\Patient #1042')
    expect(maskText('D:\\Teaching\\echo', patients)).toBe('D:\\Teaching\\echo')
    expect(maskText('D:\\Jane Doe', [])).toBe('D:\\Jane Doe')
  })

  it('masks a patient-named path inside main-process error text (F49)', () => {
    const err = "Scan failed: EPERM: operation not permitted, scandir 'D:\\Patients\\Jane Doe 2024\\echo'"
    const out = maskText(err, patients)
    expect(out).not.toContain('Jane')
    expect(out).toBe("Scan failed: EPERM: operation not permitted, scandir 'D:\\Patients\\Patient #1042 2024\\echo'")
  })

  it('masks accented names, falling back to the whole segment if offsets differ', () => {
    expect(maskText('José Peña echo', patients)).not.toContain('Jos')
  })
})

describe('maskPatientNames', () => {
  it('replaces names with Patient #<id> and keeps everything else', () => {
    const tree = [{ id: '1042', name: 'Jane Doe', assessments: ['x'] }]
    expect(maskPatientNames(tree)).toEqual([{ id: '1042', name: maskedPatientName('1042'), assessments: ['x'] }])
    expect(tree[0].name).toBe('Jane Doe')
  })
})

describe('conventional id_code_NAME_date names (A-36)', () => {
  const lib = [{ id: '05001', name: 'YU LI' }]

  it('hides the whole NAME group, however short, keeping id, code, date and extension', () => {
    expect(maskText('05001_26_YU LI_20260101.mp4', lib)).toBe('05001_26_Patient #05001_20260101.mp4')
    expect(maskText('D:\\lib\\05001_26_YU LI_20260101\\05001_26_YU LI_20261031120551887_f12.png', lib)).toBe(
      'D:\\lib\\05001_26_Patient #05001_20260101\\05001_26_Patient #05001_20261031120551887_f12.png'
    )
  })

  it('hides the NAME group even for a patient not in the list (fails closed)', () => {
    expect(maskText('07777_26_NG BO_20260101.mp4', [])).toBe('07777_26_Patient #07777_20260101.mp4')
  })

  it('leaves names without the pattern alone', () => {
    expect(maskText('echo_20260101.mp4', lib)).toBe('echo_20260101.mp4')
  })
})

describe('exportMasker', () => {
  const lib = [
    { id: '05996', name: 'BONAKA' },
    { id: '1042', name: 'Jane Doe' },
    { id: '05074', name: 'YUHAS SULAKSHANA' }
  ]
  const mask = exportMasker(lib)

  it('masks names, conventional name prefixes and ids with "Patient", keeping other text', () => {
    expect(mask('Bonaka review')).toBe('Patient review')
    expect(mask('Jane Doe')).toBe('Patient')
    expect(mask('05074_26_YUHAS SULAKSHANA_20260817')).toBe('Patient_20260817')
    expect(mask('05996 follow-up')).toBe('Patient follow-up')
    expect(mask('Teaching cases')).toBe('Teaching cases')
    expect(mask('')).toBe('')
  })

  it('leaves dates and frame numbers alone when ids are short (F42)', () => {
    const short = exportMasker([
      { id: '01', name: 'ALPHA' },
      { id: '26', name: 'BETA' },
      { id: '2026', name: 'GAMMA' }
    ])
    expect(short('2026-05-01 frame 26')).toBe('2026-05-01 frame 26')
    expect(short('patient 2026 seen')).toBe('patient Patient seen')
    expect(short('01_3_ALPHA_20260501.mp4')).toBe('Patient_20260501.mp4')
  })

  it('masks an id that only touches another number (N56)', () => {
    const m = exportMasker([
      { id: '05996', name: 'BONAKA' },
      { id: '05001', name: 'ALPHA' }
    ])
    expect(m('05996-2 echo')).toBe('Patient-2 echo')
    expect(m('ID 05996.1')).toBe('ID Patient.1')
    expect(m('05001-20260501.mp4')).toBe('Patient-20260501.mp4')
    expect(m('20260501-05001')).toBe('20260501-Patient')
    expect(m('2026-05-01/05996')).toBe('2026-05-01/Patient')
    expect(m('05996.1.2 and 3:05996 and v05996.1')).toBe('Patient.1.2 and 3:Patient and v05996.1')
    expect(m('05996/05001')).toBe('Patient/Patient')
  })

  it('keeps dates, times and versions whole (F42, N56)', () => {
    const m = exportMasker([
      { id: '2026', name: 'ALPHA' },
      { id: '120', name: 'BETA' },
      { id: '1042', name: 'GAMMA' }
    ])
    for (const kept of ['2026-05-01', '2026.5.1', '01/05/2026', '12/31/2026', '12:30:05', '12:30:05.120', '2026-05-01T12:30:05.120Z', 'v1.2.120', '1.2.120', 'clip_2026-05-01_a.mp4']) {
      expect(m(kept), kept).toBe(kept)
    }
    // Only the shape of a real date counts.
    expect(m('1042-05-01')).toBe('Patient-05-01')
    expect(m('2026-13-01')).toBe('Patient-13-01')
    expect(m('2026-5')).toBe('Patient-5')
    expect(m('120:30')).toBe('Patient:30')
    expect(m('v1042.2 1042.2')).toBe('v1042.2 Patient.2')
  })

  it('never leaves an id, even of a conventional name of an unknown patient', () => {
    expect(mask('09999_26_SOMEONE_20260101')).toBe('Patient_20260101')
    expect(mask('case 1042b')).toBe('case 1042b')
    expect(mask('case 1042')).toBe('case Patient')
  })

  it('hides short words of a name on their own, and short one-word names (export only)', () => {
    const m = exportMasker([
      { id: '05001', name: 'YU LI' },
      { id: '7', name: 'Bo' }
    ])
    expect(m('YU follow-up')).toBe('Patient follow-up')
    expect(m('LI')).toBe('Patient')
    expect(m('Bo review')).toBe('Patient review')
    expect(m('Bottle review')).toBe('Bottle review')
    // The in-app rule now hides short words of multi-word names too (E-65).
    expect(maskText('YU follow-up', [{ id: '05001', name: 'YU LI' }])).toBe('Patient #05001 follow-up')
  })

  it('keeps the other folders of a path whose accents are stored separately (CR-10)', () => {
    // A decomposed accent makes the folded text shorter, so that segment alone is replaced whole.
    expect(mask('Teaching/Jane Doe e\u0301cho/clip.mp4')).toBe('Teaching/Patient/clip.mp4')
    expect(mask('Teaching\\Bonaka\\clip.mp4')).toBe('Teaching\\Patient\\clip.mp4')
  })

  it('with no patients, only the conventional rule applies', () => {
    expect(exportMasker([])('Jane Doe 05996_26_X_20260101')).toBe('Jane Doe Patient_20260101')
  })
})

describe('short names outside conventional form (E-65)', () => {
  const yuLi = [{ id: '05001', name: 'YU LI' }]
  it('masks a short word of a multi-word name as a whole word', () => {
    expect(segmentHasName('YU follow-up', 'YU LI')).toBe(true)
    expect(maskText('li review', yuLi)).toBe('Patient #05001 review')
    expect(maskText('Yuma review', yuLi)).toBe('Yuma review')
  })
  it('keeps one-word names whole-word', () => {
    expect(segmentHasName('Annotations', 'Ann')).toBe(false)
    expect(segmentHasName('Ann follow-up', 'Ann')).toBe(true)
    expect(segmentHasName('Al follow-up', 'Al')).toBe(true)
  })
  it('masks a one-word name of any length as a whole word (CR-9)', () => {
    const li = [{ id: '3', name: 'Li' }]
    expect(maskText('D:\\cases\\Li review.mp4', li)).toBe('D:\\cases\\Patient #3 review.mp4')
    expect(maskText('Lima ECG-lite', li)).toBe('Lima ECG-lite')
    expect(maskText('O follow-up', [{ id: '4', name: 'O' }])).toBe('Patient #4 follow-up')
  })
})

describe('dateless id_code_NAME names', () => {
  const lib = [{ id: '05001', name: 'YU LI' }]

  it('hides the NAME part of a path segment, even for a patient not in the list', () => {
    expect(maskText('D:\\lib\\02-12-2026\\07777_26_NG BO\\images', [])).toBe('D:\\lib\\02-12-2026\\07777_26_Patient #07777\\images')
    expect(maskText('05001_26_YU LI', lib)).toBe('05001_26_Patient #05001')
    expect(maskText('07777_26_J.SILVA', [])).toBe('07777_26_Patient #07777')
  })

  it('keeps a media extension and the text after a message colon', () => {
    expect(maskText('07777_26_NG BO.avi', [])).toBe('07777_26_Patient #07777.avi')
    expect(maskText('07777_26_NG BO: could not read this file', [])).toBe('07777_26_Patient #07777: could not read this file')
  })

  it('does not swallow the date or suffix of a dated name, however often it is masked', () => {
    const once = maskText('05001_26_YU LI_20261031120551887_f12.png', lib)
    expect(once).toBe('05001_26_Patient #05001_20261031120551887_f12.png')
    expect(maskText(once, lib)).toBe(once)
  })

  it('leaves letterless names alone', () => {
    expect(maskText('1_2_3.avi', [])).toBe('1_2_3.avi')
  })

  it('is hidden in exports too', () => {
    expect(exportMasker([])('07777_26_NG BO')).toBe('Patient')
    expect(exportMasker([])('05996_26_X_20260101/07777_26_NG BO')).toBe('Patient_20260101/Patient')
  })
})

describe('a dated and a dateless name in one segment', () => {
  const mixed = '05001_26_AL BO_20261031 vs 07777_26_NG BO'

  it('hides both in the app, keeping the date, however often it is masked', () => {
    const once = maskText(mixed, [])
    expect(once).toBe('05001_26_Patient #05001_20261031 vs 07777_26_Patient #07777')
    expect(maskText(once, [])).toBe(once)
  })

  it('hides both in exports', () => {
    expect(exportMasker([])(mixed)).toBe('Patient_20261031 vs Patient')
  })
})

describe('names that are not in the library yet', () => {
  it('skips placeholders, so ordinary words are not hidden', () => {
    const incoming = incomingPatients([
      { id: '1', name: 'Anonymous' },
      { id: '2', name: 'TEST PATIENT' },
      { id: '3', name: 'Unknown patient' },
      { id: '4', name: '000123' },
      { id: '5', name: 'A' },
      { id: '6', name: 'DOE JOHN' },
      { id: '7', name: 'Perera Na' }
    ])
    expect(incoming).toEqual([
      { id: '6', name: 'doe john' },
      { id: '7', name: 'perera na' }
    ])
  })

  it('hides each name behind its neutral label, in paths too', () => {
    const mask = incomingMasker([
      { name: 'DOE JOHN', label: 'Patient 1' },
      { name: 'ANON', label: 'Patient 2' }
    ])
    expect(mask('Echo of John Doe')).toBe('Echo of Patient 1')
    expect(mask('E:\\DOE_JOHN\\IM1')).toBe('E:\\Patient 1\\IM1')
    expect(mask('anon loop')).toBe('anon loop')
  })
})

describe('labels are never searched again (N57)', () => {
  const lib = [
    { id: '1', name: 'Patient 1' },
    { id: '05001', name: 'YU LI' }
  ]
  const orders = [lib, [...lib].reverse()]

  it('keeps the right number when a patient is called "Patient 1", in either order', () => {
    for (const patients of orders) {
      expect(maskText('YU LI echo', patients)).toBe('Patient #05001 echo')
      expect(maskText('05001_26_YU LI_20260101.mp4', patients)).toBe('05001_26_Patient #05001_20260101.mp4')
      expect(maskText('05001_26_YU LI.mp4', patients)).toBe('05001_26_Patient #05001.mp4')
      expect(maskText('Patient 1 and YU LI', patients)).toBe('Patient #1 and Patient #05001')
    }
  })

  it('masking twice changes nothing: callers mask a text and its toast masks it again', () => {
    for (const patients of orders) {
      for (const text of ['YU LI echo', '05001_26_YU LI_20260101.mp4', '05001_26_YU LI.mp4', 'Patient 1 and YU LI', 'YU LI_26_echo_20260101.mp4', 'D:\\YU LI\\Patient 1']) {
        const once = maskText(text, patients)
        expect(maskText(once, patients)).toBe(once)
      }
    }
  })

  it('still hides a name that stands next to a label, or touches one', () => {
    expect(maskText('Patient #05001 YU LI', lib)).toBe('Patient #05001 Patient #05001')
    expect(maskText('Patient #050012', lib)).toBe('Patient #050012')
    expect(maskText('Patient #1x YU', lib)).not.toContain('YU')
  })

  it('hides the whole segment when folding changes its length', () => {
    // "e" + combining accent folds to one letter.
    const text = 'Cafe\u0301 YU LI'
    expect(maskText(text, lib)).toBe('Patient #05001')
    expect(maskText(`D:\\${text}\\echo`, lib)).toBe('D:\\Patient #05001\\echo')
  })
})
