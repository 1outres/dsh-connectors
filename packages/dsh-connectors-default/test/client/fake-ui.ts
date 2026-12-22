import type { ConnectorHubUi } from "@loutres/dsh-connectors/client"
import { createElement, type ReactNode } from "react"

type Props = Readonly<Record<string, unknown>> & {
  readonly children?: ReactNode
  readonly marks?: Readonly<Record<string, string>>
}

const box =
  (kind: string) =>
  ({ children, marks, ...props }: Props) =>
    createElement(
      "div",
      { "data-ui": kind, ...marks },
      ...["title", "label", "meta", "text", "detail"].flatMap((key) =>
        typeof props[key] === "string"
          ? [createElement("span", { key }, props[key] as string)]
          : [],
      ),
      props.trailing as ReactNode,
      children,
    )

const button = ({ children, marks, disabled }: Props) =>
  createElement("button", { type: "button", disabled: disabled === true, ...marks }, children)

export const FAKE_UI = {
  Row: box("row"),
  NavRow: box("nav-row"),
  BlockRow: box("block-row"),
  NoteRow: box("note"),
  Group: box("group"),
  Button: button,
  Switch: box("switch"),
  Segmented: box("segmented"),
  Select: box("select"),
  TextInput: box("text-input"),
  StatusPill: box("pill"),
  Tag: box("tag"),
  EmptyState: box("empty"),
  ConnectorIcon: box("icon"),
} as unknown as ConnectorHubUi
