import type { ConnectionView } from "../../contract"
import type { Translate } from "../dsh"
import type { PillTone } from "../ui"

export function statusShown(
  t: Translate,
  connection: Pick<ConnectionView, "status">,
): { readonly tone: PillTone; readonly label: string } | undefined {
  switch (connection.status) {
    case "active":
      return undefined
    case "needs-reauth":
      return { tone: "warning", label: t("accounts.status.needsReauth") }
    case "revoked":
      return { tone: "danger", label: t("accounts.status.revoked") }
    case "error":
      return { tone: "danger", label: t("accounts.status.error") }
  }
}
