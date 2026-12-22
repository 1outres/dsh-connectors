import type { ComponentType } from "react"
import type { ConnectorIcon as Icon } from "../contract"
import {
  IconConnectors,
  IconFolder,
  IconGlobe,
  IconKey,
  IconLink,
  IconServer,
  IconUser,
  IconWrench,
} from "./icons"

const BUILTIN: Readonly<Record<string, ComponentType<{ size?: number }>>> = {
  connector: IconConnectors,
  folder: IconFolder,
  globe: IconGlobe,
  key: IconKey,
  link: IconLink,
  mcp: IconServer,
  server: IconServer,
  user: IconUser,
  wrench: IconWrench,
}

export function ConnectorIcon({
  icon,
  size = 20,
}: {
  readonly icon: Icon
  readonly size?: number
}) {
  if (icon.kind === "image") {
    return (
      <span className="dshc-icon" data-kind="image" style={{ width: size + 12, height: size + 12 }}>
        <img src={icon.url} alt="" width={size} height={size} />
      </span>
    )
  }
  const Builtin = BUILTIN[icon.name] ?? IconConnectors
  return (
    <span className="dshc-icon" data-kind="builtin" style={{ width: size + 12, height: size + 12 }}>
      <Builtin size={size} />
    </span>
  )
}
