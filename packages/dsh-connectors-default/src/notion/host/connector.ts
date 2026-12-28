import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import notionSvg from "../../../rows/notion/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { NotionAccess } from "./access"
import { notionEvents } from "./events"
import { NOTION_PROVIDER } from "./provider"
import { PAGES_SETTING } from "./settings"
import { commentTools } from "./tools/comments"
import { contentTools } from "./tools/content"
import { pageTools } from "./tools/pages"
import { readingTools } from "./tools/reading"

export const NOTION_CONNECTOR = "notion"

export function notionConnector(): ConnectorDefinition<NotionAccess, undefined> {
  return {
    id: NOTION_CONNECTOR,
    name: { en: "Notion" },
    description: {
      en: "Search and read Notion pages, data sources, comments and users with the connected accounts. Creating pages, changing properties, adding or changing content, deleting blocks, moving pages to the trash or restoring them, and adding comments ask you first.",
      ja: "接続した Notion アカウントで、ページ、data source、コメント、ユーザーを検索して読みます。ページの作成、プロパティの変更、本文の追加と変更、ブロックの削除、ページのゴミ箱への移動と復元、コメントの追加は先に確認します。",
    },
    icon: svgIcon(notionSvg),
    sessions: { bot: "main" },
    accounts: { kind: "credential", provider: NOTION_PROVIDER },
    settings: [PAGES_SETTING],
    tools: [...readingTools(), ...pageTools(), ...contentTools(), ...commentTools()],
    events: notionEvents(),
  }
}
