import type { ConnectionView } from "../../contract/connections"
import type { ConnectionRecord } from "./domain"
import { connectionInfo } from "./store"

export function connectionViewOf(record: ConnectionRecord): ConnectionView {
  const info = connectionInfo(record)
  const { authority } = record
  switch (authority.kind) {
    case "oauth":
      return { ...info, method: "oauth", grantedScopes: authority.grantedScopes }
    case "managed":
      return { ...info, method: "managed" }
    case "credential":
      return {
        ...info,
        method: "credential",
        server: authority.server,
        parameters: { ...authority.parameters },
      }
    case "secret":
      return { ...info, method: "secret" }
  }
}
