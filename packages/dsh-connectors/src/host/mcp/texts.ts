import type { ConnectorText } from "../../contract"
import { McpCallError, McpUnavailableError } from "../../mcp/client"
import {
  McpForbiddenError,
  McpHttpStatusError,
  McpProtocolVersionError,
  McpResponseError,
  McpUnauthorizedError,
} from "../../mcp/http"
import { McpProtocolError } from "../../mcp/protocol"

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function verifyFailureText(error: unknown): ConnectorText {
  if (error instanceof McpUnauthorizedError) {
    return {
      en: "The MCP server did not accept the token. Check it with the owner of the server.",
      ja: "MCP サーバーがトークンを受け付けませんでした。サーバーの管理者に確かめてください。",
    }
  }
  if (error instanceof McpForbiddenError) {
    return {
      en: "The MCP server refused this token. It may lack a permission the tools need.",
      ja: "MCP サーバーがこのトークンを断りました。ツールに要る権限が足りないかもしれません。",
    }
  }
  if (error instanceof McpProtocolVersionError) {
    return {
      en: `The MCP server uses the protocol version "${error.version}", which the connector hub does not know.`,
      ja: `MCP サーバーがプロトコルの版「${error.version}」を使っています。コネクター基盤はこの版を知りません。`,
    }
  }
  if (error instanceof McpHttpStatusError) {
    return {
      en: `The MCP server answered with the status ${error.status}. Check the server.`,
      ja: `MCP サーバーが状態 ${error.status} を返しました。サーバーを確かめてください。`,
    }
  }
  if (error instanceof McpProtocolError || error instanceof McpResponseError) {
    return {
      en: "This URL did not answer like an MCP server. Check the URL and that the server speaks Streamable HTTP.",
      ja: "この URL は MCP サーバーの応答を返しませんでした。URL と、サーバーが Streamable HTTP で応答することを確かめてください。",
    }
  }
  if (error instanceof McpUnavailableError) {
    return {
      en: `The MCP server did not answer: ${error.reason}`,
      ja: `MCP サーバーから応答がありませんでした: ${error.reason}`,
    }
  }
  if (error instanceof McpCallError) {
    return {
      en: `The MCP server did not check this token: ${error.message}`,
      ja: `MCP サーバーがトークンを確かめられませんでした: ${error.message}`,
    }
  }
  return {
    en: `The MCP server could not check this token: ${messageOf(error)}`,
    ja: `MCP サーバーがトークンを確かめられませんでした: ${messageOf(error)}`,
  }
}
