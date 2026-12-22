import type { ConnectorIcon } from "@loutres/dsh-connectors/contract"

export function svgIcon(svg: string): ConnectorIcon {
  return { kind: "image", url: `data:image/svg+xml,${encodeURIComponent(svg)}` }
}
