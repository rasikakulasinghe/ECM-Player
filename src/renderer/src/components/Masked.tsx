import { usePatientMask } from '../lib/usePatientMask'

/** Renders `text` with patient names hidden while Settings › Hide patient names is on (updates live). */
export default function Masked({ text }: { text: string | null | undefined }): JSX.Element {
  const mask = usePatientMask()
  return <>{mask(text ?? '')}</>
}
