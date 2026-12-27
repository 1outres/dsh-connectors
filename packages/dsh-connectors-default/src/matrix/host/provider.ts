import type {
  ConnectorText,
  CredentialConnectionProvider,
  CredentialVerification,
} from "@loutres/dsh-connectors/contract"
import type { MatrixAccess } from "./access"
import { createMatrixApi } from "./matrix/api"
import { createMatrixClient } from "./matrix/client"
import { createDownloads, type DownloadFetch } from "./matrix/downloads"
import { MatrixError, type MatrixFailure, waitSecondsOf } from "./matrix/failure"
import { isUserId } from "./model/ids"

export const MATRIX_PROVIDER = "matrix"

const WHOAMI_PATH = "/_matrix/client/v3/account/whoami"

export interface MatrixProviderDeps {
  readonly fetchDownload: DownloadFetch
  deadline(ms: number): AbortSignal
}

function forwardedBase(location: string | undefined, server: string): string | undefined {
  if (location === undefined) return undefined
  let target: URL
  try {
    target = new URL(location, server)
  } catch {
    return undefined
  }
  if (target.pathname.endsWith(WHOAMI_PATH)) {
    const path = target.pathname.slice(0, -WHOAMI_PATH.length).replace(/\/+$/, "")
    return path === "" ? target.origin : `${target.origin}${path}`
  }
  return target.href
}

function messageSuffix(message: string): string {
  const clean = message.trim().replace(/[.。]+$/u, "")
  return clean === "" ? "" : `: ${clean}`
}

function japaneseMessageSuffix(message: string): string {
  const clean = message.trim().replace(/[.。]+$/u, "")
  return clean === "" ? "" : `（${clean}）`
}

function notMatrix(): ConnectorText {
  return {
    en: "This URL did not answer like a Matrix homeserver. Check the URL.",
    ja: "このURLは Matrix のホームサーバーとして応答しませんでした。URLを確かめてください。",
  }
}

export function refusalOf(failure: MatrixFailure, server: string): ConnectorText {
  switch (failure.kind) {
    case "rejected":
      return {
        en: `Matrix did not accept the access token${messageSuffix(failure.message)}. Copy a new access token from your client.`,
        ja: `Matrix がアクセストークンを受け付けませんでした${japaneseMessageSuffix(failure.message)}。クライアントから新しいアクセストークンをコピーしてください。`,
      }
    case "forbidden":
      return {
        en: "Matrix refused this access token. Use a token of a normal account.",
        ja: "Matrix がこのアクセストークンを断りました。通常のアカウントのトークンを使ってください。",
      }
    case "redirected": {
      const base = forwardedBase(failure.location, server)
      return base === undefined
        ? {
            en: `This URL forwards to another address (HTTP ${failure.status}). Enter the address of your homeserver.`,
            ja: `このURLは別のアドレスに転送されます（HTTP ${failure.status}）。ホームサーバーのアドレスを入れてください。`,
          }
        : {
            en: `This URL forwards to ${base}. Enter that URL instead.`,
            ja: `このURLは ${base} に転送されます。転送先のURLを入れてください。`,
          }
    }
    case "not-found":
    case "unsupported":
    case "unreadable":
    case "unexpected":
      return notMatrix()
    case "too-large":
      return {
        en: "This URL answered with too much data for Matrix. Check the URL.",
        ja: "このURLは Matrix には多すぎるデータを返しました。URLを確かめてください。",
      }
    case "limited": {
      const seconds = waitSecondsOf(failure)
      return seconds === undefined
        ? {
            en: "The Matrix homeserver is busy. Try again later.",
            ja: "Matrix のホームサーバーが混んでいます。少し待ってから試してください。",
          }
        : {
            en: `The Matrix homeserver is busy. Try again in ${seconds} seconds.`,
            ja: `Matrix のホームサーバーが混んでいます。${seconds} 秒待ってから試してください。`,
          }
    }
    case "invalid":
    case "failed": {
      const clean = failure.message.trim().replace(/[.。]+$/u, "")
      return {
        en: `Matrix could not check the token (HTTP ${failure.status}${messageSuffix(failure.message)}).`,
        ja: `Matrix がトークンを確かめられませんでした（HTTP ${failure.status}${clean === "" ? "" : `、${clean}`}）。`,
      }
    }
    case "duplicate":
      return notMatrix()
  }
}

export function matrixProvider(
  deps: MatrixProviderDeps,
): CredentialConnectionProvider<MatrixAccess> {
  return {
    kind: "credential",
    id: MATRIX_PROVIDER,
    name: "Matrix",
    server: {
      kind: "asked",
      label: { en: "Homeserver URL", ja: "ホームサーバーの URL" },
      help: {
        en: "The address your client signs in to, for example https://matrix.example.org.",
        ja: "クライアントがサインインするホームサーバーのアドレスです（例: https://matrix.example.org）。",
      },
      example: "https://matrix.example.org",
    },
    fields: [
      {
        key: "access-token",
        kind: "secret",
        label: { en: "Access token", ja: "アクセストークン" },
        help: {
          en: "In Element, copy it from Settings → Help & About → Access Token. It is not your password. A token can expire, and then you need to copy a new one.",
          ja: "Element の「設定 → ヘルプと概要 → アクセストークン」からコピーします。パスワードではありません。トークンは期限切れになることがあり、そのときは新しいトークンをコピーし直します。",
        },
        maxLength: 4096,
      },
    ],
    http: { secret: "access-token", authorization: { kind: "bearer" }, rejected: [401] },
    async verify(check, signal): Promise<CredentialVerification> {
      const client = createMatrixClient(createMatrixApi(check.http))
      try {
        const whoami = await client.whoami(signal)
        if (whoami.is_guest === true) {
          return {
            ok: false,
            reason: {
              en: "Guest accounts are not supported. Use a normal Matrix account.",
              ja: "ゲストアカウントは使えません。通常のアカウントを使ってください。",
            },
          }
        }
        if (!isUserId(whoami.user_id)) {
          return { ok: false, reason: notMatrix() }
        }
        return {
          ok: true,
          account: { subject: whoami.user_id },
          label: whoami.user_id,
        }
      } catch (error) {
        if (error instanceof MatrixError) {
          return { ok: false, reason: refusalOf(error.failure, check.server) }
        }
        throw error
      }
    },
    open(opened) {
      const api = createMatrixApi(opened.http)
      return {
        server: opened.server,
        me: opened.info.account.subject,
        client: createMatrixClient(api),
        downloads: createDownloads({
          api,
          server: opened.server,
          fetch: deps.fetchDownload,
          deadline: deps.deadline,
        }),
      }
    },
  }
}
