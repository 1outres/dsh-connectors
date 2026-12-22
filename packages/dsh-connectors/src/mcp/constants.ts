import type { ConnectorText } from "../contract"

export const MCP_CLIENT_INFO = { name: "DeepSeek Harness", version: "1" } as const

export const MCP_MAX_RESPONSE_BYTES = 32 << 20

export const MCP_CALL_TIMEOUT_MS = 120_000

export const MCP_START_TIMEOUT_MS = 60_000

export const MCP_LIST_TIMEOUT_MS = 30_000

export const MCP_SETUP_TIMEOUT_MS = 15 * 60_000

export const MCP_MAX_LINE_BYTES = 48 << 20

export const MCP_STDERR_TAIL_BYTES = 64 * 1024

export const MCP_SETUP_STDERR_TAIL_BYTES = 4 * 1024

export const MCP_CHANGED_TOOLS_TEXT =
  "The tools of this MCP server changed. Check them in the connector settings."

export const MCP_RESTARTED_TEXT =
  "The server was started again after it ended. The earlier call was not repeated."

export const MCP_NEEDS_SIGN_IN_TEXT: ConnectorText = {
  en: "The MCP server did not accept the access of this account. Sign in to it again in the connector settings.",
  ja: "MCP サーバがこのアカウントのアクセスを受け付けませんでした。コネクターの設定でもう一度サインインしてください。",
}
