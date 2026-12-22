import type { DataMarks } from "./marks"

export interface TextAreaProps {
  readonly value: string
  onChange(value: string): void
  readonly label: string
  readonly placeholder?: string
  readonly rows?: number
  readonly invalid?: boolean
  readonly disabled?: boolean
  readonly marks?: DataMarks
}

export function TextArea(props: TextAreaProps) {
  return (
    <textarea
      className="dshc-ui-textarea"
      aria-label={props.label}
      aria-invalid={props.invalid === true ? true : undefined}
      data-invalid={props.invalid === true ? "" : undefined}
      rows={props.rows ?? 3}
      spellCheck={false}
      value={props.value}
      placeholder={props.placeholder}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.currentTarget.value)}
      {...props.marks}
    />
  )
}
