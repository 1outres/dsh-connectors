import { type ReactNode, useId } from "react"
import type { DataMarks } from "./marks"

export interface GroupProps {
  readonly title?: ReactNode
  readonly tag?: ReactNode
  readonly aside?: ReactNode
  readonly children: ReactNode
  readonly marks?: DataMarks
}

export function Group({ title, tag, aside, children, marks }: GroupProps) {
  const id = useId()
  return (
    <section
      className="dshc-ui-group"
      aria-labelledby={title === undefined ? undefined : id}
      {...marks}
    >
      {title !== undefined && (
        <div className="dshc-ui-group-head">
          <h4 className="dshc-ui-group-title" id={id}>
            <span className="dshc-ui-heading-text">{title}</span>
            {tag}
          </h4>
          {aside}
        </div>
      )}
      <div className="dshc-ui-group-frame">{children}</div>
    </section>
  )
}

export function PageTitle({
  children,
  tag,
  trailing,
}: {
  readonly children: ReactNode
  readonly tag?: ReactNode
  readonly trailing?: ReactNode
}) {
  return (
    <div className="dshc-ui-page-title">
      <h3 className="dshc-ui-page-heading">
        <span className="dshc-ui-heading-text">{children}</span>
        {tag}
      </h3>
      {trailing !== undefined && <div className="dshc-ui-row-trailing">{trailing}</div>}
    </div>
  )
}
