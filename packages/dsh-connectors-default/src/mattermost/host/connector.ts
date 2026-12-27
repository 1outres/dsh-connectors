import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import mattermostSvg from "../../../rows/mattermost/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { MattermostAccess } from "./access"
import { mattermostEvents } from "./events"
import { MATTERMOST_PROVIDER } from "./provider"
import { channelTools } from "./tools/channels"
import { fileTools } from "./tools/files"
import { postingTools } from "./tools/posting"
import { readingTools } from "./tools/reading"

export const MATTERMOST_CONNECTOR = "mattermost"

export interface MattermostConnectorOptions {
  readonly maxUploadBytes: number
  readonly maxDownloadBytes: number
}

export function mattermostConnector(
  options: MattermostConnectorOptions,
): ConnectorDefinition<MattermostAccess, undefined> {
  return {
    id: MATTERMOST_CONNECTOR,
    name: { en: "Mattermost" },
    description: {
      en: "Read and search Mattermost teams, channels, threads and messages with the connected accounts, upload files that stay private until posted, and download files; posting, replies, edits, deletions, reactions and channel changes ask you first. Follow the format of the text you read. If you cannot tell, write short sentences and lists. Write @mentions only when the user asks.",
      ja: "接続した Mattermost アカウントで、チーム・チャンネル・スレッド・メッセージを読み、検索し、ファイルをアップロードしてダウンロードします。アップロードしたファイルは、投稿するまでほかの人には見えません。投稿・返信・変更・削除・リアクション・チャンネルの変更は先に確認します。読んだ文の書式に合わせて書きます。分からないときは、書式によらず読める短い文と箇条書きで書きます。@ のメンションは、ユーザに頼まれたときだけ書きます。",
    },
    icon: svgIcon(mattermostSvg),
    sessions: { bot: "main" },
    accounts: { kind: "credential", provider: MATTERMOST_PROVIDER },
    events: mattermostEvents(),
    tools: [
      ...readingTools(),
      ...fileTools({
        maxUploadBytes: options.maxUploadBytes,
        maxDownloadBytes: options.maxDownloadBytes,
      }),
      ...postingTools(),
      ...channelTools(),
    ],
  }
}
