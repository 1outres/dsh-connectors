import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import outlineSvg from "../../../rows/outline/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { OutlineAccess } from "./access"
import { OUTLINE_PROVIDER } from "./provider"
import { attachmentTools } from "./tools/attachments"
import { commentTools } from "./tools/comments"
import { documentTools } from "./tools/documents"
import { draftTools } from "./tools/drafts"
import { readingTools } from "./tools/reading"

export const OUTLINE_CONNECTOR = "outline"

export interface OutlineConnectorOptions {
  readonly maxUploadBytes: number
  readonly maxDownloadBytes: number
}

export function outlineConnector(
  options: OutlineConnectorOptions,
): ConnectorDefinition<OutlineAccess, undefined> {
  return {
    id: OUTLINE_CONNECTOR,
    name: { en: "Outline" },
    description: {
      en: "Search and read your Outline wiki with the connected accounts, and write private drafts and upload files freely; publishing, changing what others see, moving, archiving, deleting and comments ask you first.",
      ja: "接続した Outline アカウントで wiki を検索して読み、自分だけの下書きの作成と変更、ファイルの添付は自由に行います。公開、ほかの人に見える文書の変更・移動・アーカイブ・削除、コメントは先に確認します。",
    },
    icon: svgIcon(outlineSvg),
    sessions: { bot: "main" },
    accounts: { kind: "credential", provider: OUTLINE_PROVIDER },
    tools: [
      ...readingTools(),
      ...draftTools(),
      ...attachmentTools(options),
      ...documentTools(),
      ...commentTools(),
    ],
  }
}
