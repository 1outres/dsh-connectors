import type { ConnectorTool, OAuthAccess } from "@loutres/dsh-connectors/contract"
import type { Google } from "../../google"
import type { DriveLimits } from "../limits"
import { approvalTools } from "./approvals"
import { readingTools } from "./reading"
import { savingTools } from "./saving"
import { writingTools } from "./writing"

export function driveTools(
  google: Google,
  limits: DriveLimits,
): ConnectorTool<OAuthAccess, undefined>[] {
  return [
    ...readingTools(google, limits),
    ...savingTools(google, limits),
    ...writingTools(google, limits),
    ...approvalTools(google, limits),
  ]
}
