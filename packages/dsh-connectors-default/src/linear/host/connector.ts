import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import linearSvg from "../../../rows/linear/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { LinearAccess } from "./access"
import { linearEvents } from "./linear/events"
import { LINEAR_PROVIDER } from "./provider"
import { commentTools } from "./tools/comments"
import { documentTools } from "./tools/documents"
import { issueTools } from "./tools/issues"
import { labelTools } from "./tools/labels"
import { projectTools } from "./tools/projects"
import { readingTools } from "./tools/reading"

export const LINEAR_CONNECTOR = "linear"

export function linearConnector(): ConnectorDefinition<LinearAccess, undefined> {
  return {
    id: LINEAR_CONNECTOR,
    name: { en: "Linear" },
    description: {
      en: "Search and read Linear issues, projects, cycles and documents with the connected accounts, and write issues, labels, comments, projects and documents after you approve. Follow the format of the text you read; if you cannot tell, write short sentences and lists. Mention people only when the user asks.",
      ja: "接続した Linear アカウントで、課題・プロジェクト・サイクル・ドキュメントを検索して読み、課題・ラベル・コメント・プロジェクト・ドキュメントの作成と変更は先に確認します。読んだ文の書式に合わせて書きます。分からないときは、書式によらず読める短い文と箇条書きで書きます。メンションは、ユーザに頼まれたときだけ書きます。",
    },
    icon: svgIcon(linearSvg),
    sessions: { bot: "main" },
    accounts: { kind: "credential", provider: LINEAR_PROVIDER },
    tools: [
      ...readingTools(),
      ...issueTools(),
      ...commentTools(),
      ...projectTools(),
      ...documentTools(),
      ...labelTools(),
    ],
    events: linearEvents(),
  }
}
