import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import scrapboxSvg from "../../../rows/scrapbox/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { ScrapboxAccess, ScrapboxConnectorDeps } from "./access"
import { scrapboxEvents } from "./events"
import { SCRAPBOX_PROVIDER } from "./provider"
import { PROJECTS_SETTING } from "./settings"
import { pageTools } from "./tools/pages"
import { readingTools } from "./tools/reading"

export const SCRAPBOX_CONNECTOR = "scrapbox"

export function scrapboxConnector(
  deps: ScrapboxConnectorDeps,
): ConnectorDefinition<ScrapboxAccess, undefined> {
  return {
    id: SCRAPBOX_CONNECTOR,
    name: { en: "Cosense" },
    description: {
      en: "Search and read Cosense pages with the connected account, and create, add to, replace the text of, or delete pages. Reading is free; page changes ask you first. Set the projects in the connector settings first. Follow the style of the pages you read. If you cannot tell, write short sentences and lists.",
      ja: "接続したアカウントで Cosense のページを検索して読み、ページの作成・追記・本文の置き換え・削除を行います。読み取りは承認なしで行い、ページを変える操作は先に確認します。使い始める前に、コネクターの設定でプロジェクトを選びます。読んだページの書き方に合わせます。分からないときは、短い文と箇条書きで書きます。",
    },
    icon: svgIcon(scrapboxSvg),
    sessions: { bot: "main" },
    accounts: { kind: "credential", provider: SCRAPBOX_PROVIDER },
    settings: [PROJECTS_SETTING],
    tools: [...readingTools(), ...pageTools(deps)],
    events: scrapboxEvents(),
  }
}
