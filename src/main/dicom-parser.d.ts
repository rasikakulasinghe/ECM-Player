// dicom-parser ships no TypeScript types and no @types package exists for it
// (checked at implementation time). This covers only the subset of its API
// used here (src/main/dicom.ts, dicomDir.ts, dicomHeader.ts).
declare module 'dicom-parser' {
  export interface DicomSequenceItem {
    tag: string
    dataOffset: number
    length: number
    dataSet: DataSet
  }

  export interface DicomElement {
    tag: string
    vr?: string
    length: number
    dataOffset: number
    items?: DicomSequenceItem[]
    fragments?: { offset: number; position: number; length: number }[]
    basicOffsetTable?: number[]
    encapsulatedPixelData?: boolean
  }

  export interface DataSet {
    byteArray: Uint8Array
    elements: Record<string, DicomElement>
    string(tag: string, index?: number): string | undefined
    uint16(tag: string, index?: number): number | undefined
    uint32(tag: string, index?: number): number | undefined
    intString(tag: string, index?: number): number | undefined
    floatString(tag: string, index?: number): number | undefined
  }

  export function parseDicom(byteArray: Uint8Array, options?: { TransferSyntaxUID?: string }): DataSet

  export function readEncapsulatedImageFrame(
    dataSet: DataSet,
    pixelDataElement: DicomElement,
    frameIndex: number
  ): Uint8Array

  export function readEncapsulatedPixelDataFromFragments(
    dataSet: DataSet,
    pixelDataElement: DicomElement,
    startFragmentIndex: number,
    numFragments?: number
  ): Uint8Array

  export function createJPEGBasicOffsetTable(dataSet: DataSet, pixelDataElement: DicomElement): number[]
}
