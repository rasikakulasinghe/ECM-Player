import { useMemo, useState, type InputHTMLAttributes } from 'react'
import { usePatientMask } from '../lib/usePatientMask'
import { boxOpened, editBoxState, keyOpensBox } from '../lib/maskedEdit'

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onClick' | 'readOnly'> {
  value: string
  onValue: (value: string) => void
}

/**
 * A text box for something that may hold a patient's name (ND6, N75): while names are hidden it shows the
 * text masked and read-only until it is clicked, or Enter or F2 is pressed in it, and again once it is left.
 */
export default function MaskedInput({ value, onValue, onBlur, onKeyDown, title, ...rest }: Props): JSX.Element {
  const mask = usePatientMask()
  const masked = useMemo(() => mask(value), [mask, value])
  const [opened, setOpened] = useState(false)
  const { shown, locked } = editBoxState(value, masked, opened)
  return (
    <input
      {...rest}
      value={shown}
      readOnly={locked}
      title={locked ? 'Click, or press Enter, to show and edit the text' : title}
      onClick={() => setOpened(boxOpened('click'))}
      onChange={(e) => {
        setOpened(boxOpened('type'))
        onValue(e.target.value)
      }}
      onBlur={(e) => {
        setOpened(boxOpened('blur'))
        onBlur?.(e)
      }}
      onKeyDown={(e) => {
        if (locked && keyOpensBox(e.key)) {
          e.preventDefault()
          e.stopPropagation()
          setOpened(boxOpened('openKey'))
          return
        }
        onKeyDown?.(e)
      }}
    />
  )
}
