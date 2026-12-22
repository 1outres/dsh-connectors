import type { ReactNode } from "react"
import type { DataMarks } from "./marks"
import type { RowTone } from "./Row"

export interface NoteRowProps {
  readonly text: string
  readonly tone?: RowTone
  readonly trailing?: ReactNode
  readonly marks?: DataMarks
}

export function NoteRow({ text, tone, trailing, marks }: NoteRowProps) {
  return (
    <div className="dshc-ui-row dshc-ui-note" data-kind="note" data-density="compact" {...marks}>
      <p
        className="dshc-ui-note-text"
        data-tone={tone}
        role={tone === "danger" ? "alert" : undefined}
      >
        {text}
      </p>
      {trailing !== undefined && <div className="dshc-ui-row-trailing">{trailing}</div>}
    </div>
  )
}
