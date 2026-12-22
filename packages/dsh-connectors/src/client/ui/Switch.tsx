import type { DataMarks } from "./marks"

export interface SwitchProps {
  readonly checked: boolean
  onChange(checked: boolean): void
  readonly label: string
  readonly disabled?: boolean
  readonly marks?: DataMarks
}

export function Switch({ checked, onChange, label, disabled, marks }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className="dshc-ui-switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      {...marks}
    >
      <span className="dshc-ui-switch-thumb" />
    </button>
  )
}
