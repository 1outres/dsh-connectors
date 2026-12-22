import type { ReactNode } from "react"
import { BlockRow, type DataMarks, Row, TextArea, TextInput } from "../ui"

export interface FieldProps {
  readonly label: string
  readonly value: string
  readonly meta?: ReactNode
  readonly problem?: string
  readonly placeholder?: string
  readonly maxLength?: number
  readonly marks: DataMarks
  onChange(value: string): void
}

function metaOf(props: Pick<FieldProps, "meta" | "problem">) {
  return props.problem === undefined
    ? { meta: props.meta }
    : { meta: props.problem, metaTone: "danger" as const }
}

export function LineField(props: FieldProps) {
  return (
    <Row
      label={props.label}
      {...metaOf(props)}
      trailing={
        <TextInput
          value={props.value}
          label={props.label}
          placeholder={props.placeholder}
          maxLength={props.maxLength}
          onChange={props.onChange}
          marks={props.marks}
        />
      }
    />
  )
}

export function LinesField(props: FieldProps & { readonly rows?: number }) {
  return (
    <BlockRow label={props.label} {...metaOf(props)}>
      <TextArea
        value={props.value}
        label={props.label}
        placeholder={props.placeholder}
        rows={props.rows}
        invalid={props.problem !== undefined}
        onChange={props.onChange}
        marks={props.marks}
      />
    </BlockRow>
  )
}
