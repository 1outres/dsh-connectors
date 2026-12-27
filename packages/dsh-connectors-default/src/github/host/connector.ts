import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import githubSvg from "../../../rows/github/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { GitHubAccess } from "./access"
import { githubEvents } from "./events"
import { createOwnChanges } from "./model/own"
import { GITHUB_PROVIDER } from "./provider"
import { actionTools } from "./tools/actions"
import { gitTools } from "./tools/git"
import { issueTools } from "./tools/issues"
import type { ToolContext } from "./tools/kit"
import { pullTools } from "./tools/pulls"
import { readingTools } from "./tools/reading"

export const GITHUB_CONNECTOR = "github"

export interface GitHubConnectorOptions {
  readonly now: () => number
  readonly digest: (value: string) => string
}

export function githubConnector(
  options: GitHubConnectorOptions,
): ConnectorDefinition<GitHubAccess, undefined> {
  const own = createOwnChanges(options.now)
  const context: ToolContext = {
    now: options.now,
    digest: options.digest,
    own,
  }
  return {
    id: GITHUB_CONNECTOR,
    name: { en: "GitHub" },
    description: {
      en: "Search and read GitHub repositories, issues, pull requests, commits, files, releases, Actions runs and notifications with the connected accounts. Issues, pull requests, comments, reviews, merges, branches, file changes, releases and workflow re-runs ask you first. Follow the Markdown style of the text you read. Write @login mentions only when the user asks.",
      ja: "接続した GitHub アカウントで、リポジトリ・Issue・プルリクエスト・コミット・ファイル・リリース・Actions・通知を検索して読みます。Issue・プルリクエスト・コメント・レビュー・マージ・ブランチ・ファイルの変更・リリース・workflow の再実行は先に確認します。読んだ文の Markdown の書式に合わせて書きます。@login のメンションは、ユーザに頼まれたときだけ書きます。",
    },
    icon: svgIcon(githubSvg),
    sessions: { bot: "main" },
    accounts: { kind: "credential", provider: GITHUB_PROVIDER },
    events: githubEvents({ now: options.now, own }),
    tools: [
      ...readingTools(),
      ...issueTools(context),
      ...pullTools(context),
      ...gitTools(context),
      ...actionTools(context),
    ],
  }
}
