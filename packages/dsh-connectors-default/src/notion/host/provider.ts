import type {
  ConnectorText,
  CredentialConnectionProvider,
  CredentialVerification,
} from "@loutres/dsh-connectors/contract"
import type { NotionAccess } from "./access"
import { createNotionApi, NOTION_ORIGIN } from "./notion/api"
import { createNotionClient } from "./notion/client"
import { NotionError, refusalOf } from "./notion/failure"

export const NOTION_PROVIDER = "notion"

export const NOTION_GUIDE =
  "https://developers.notion.com/guides/connections-and-tokens/internal-connections"

export interface NotionProviderOptions {
  readonly origin?: string
}

const NOT_INTERNAL: ConnectorText = {
  en: "This token is not for an internal Notion connection. Make an internal connection, copy its API token, and enter it instead.",
  ja: "このトークンは Notion の内部接続のものではありません。内部接続を作って API トークンをコピーし、入れ直してください。",
}

const NOT_BOT: ConnectorText = {
  en: "Notion did not answer with the bot user for this token.",
  ja: "Notion がこのトークンの bot ユーザーを返しませんでした。",
}

export function notionProvider(
  options: NotionProviderOptions = {},
): CredentialConnectionProvider<NotionAccess> {
  return {
    kind: "credential",
    id: NOTION_PROVIDER,
    name: "Notion",
    guide: NOTION_GUIDE,
    server: { kind: "fixed", url: options.origin ?? NOTION_ORIGIN },
    fields: [
      {
        key: "api-token",
        kind: "secret",
        label: { en: "API token", ja: "API トークン" },
        help: {
          en: "Make an internal connection in the Notion developer portal: New connection → API token. Copy the token from Configuration. Turn on Read content, Insert content, Update content, Read comments, Insert comments and Read user information. Share the pages and databases the connection should use.",
          ja: "Notion の開発者ポータルで内部接続を作ります（New connection → API token）。Configuration でトークンをコピーします。Capabilities で Read content、Insert content、Update content、Read comments、Insert comments、Read user information を有効にします。接続に使わせるページと database を共有します。",
        },
        maxLength: 512,
      },
    ],
    http: { secret: "api-token", authorization: { kind: "bearer" }, rejected: [401] },
    async verify(check, signal): Promise<CredentialVerification> {
      const client = createNotionClient(createNotionApi(check.http))
      try {
        const user = await client.me(signal)
        if (user.type !== "bot") return { ok: false, reason: NOT_BOT }
        if (user.bot?.owner?.type !== "workspace") return { ok: false, reason: NOT_INTERNAL }
        const botName = user.name?.trim() ?? ""
        const workspaceName = user.bot.workspace_name?.trim() ?? ""
        const name = botName !== "" ? botName : workspaceName
        const label = [workspaceName, botName].filter((item) => item !== "").join(" / ")
        return {
          ok: true,
          account: {
            subject: user.id,
            ...(name === "" ? {} : { name }),
          },
          ...(label === "" ? {} : { label }),
        }
      } catch (error) {
        if (error instanceof NotionError) return { ok: false, reason: refusalOf(error.failure) }
        throw error
      }
    },
    open(opened) {
      return {
        me: opened.info.account.subject,
        client: createNotionClient(createNotionApi(opened.http)),
      }
    },
  }
}
