import type {
  ConnectorText,
  CredentialConnectionProvider,
  CredentialVerification,
} from "@loutres/dsh-connectors/contract"
import { identityOf, type MattermostAccess, subjectOf } from "./access"
import { createMattermostClient } from "./mattermost/client"
import { MattermostError, type MattermostFailure } from "./mattermost/failure"

export const MATTERMOST_PROVIDER = "mattermost"

export const MATTERMOST_GUIDE =
  "https://docs.mattermost.com/developers/integrate/reference/personal-access-token"

const MINIMUM_MAJOR = 6
const MINIMUM_MINOR = 1

const USER_PATH = "/api/v4/users/me"

interface Version {
  readonly major: number
  readonly minor: number
  readonly patch: number
  readonly text: string
}

function versionOf(header: string | undefined): Version | undefined {
  if (header === undefined) return undefined
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(header.trim())
  if (match === null) return undefined
  const [, major, minor, patch] = match
  if (major === undefined || minor === undefined || patch === undefined) return undefined
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    text: `${major}.${minor}.${patch}`,
  }
}

function oldVersionOf(version: Version): boolean {
  return (
    version.major < MINIMUM_MAJOR ||
    (version.major === MINIMUM_MAJOR && version.minor < MINIMUM_MINOR)
  )
}

interface RedirectTarget {
  readonly address: string
  readonly atRoot: boolean
}

function redirectTargetOf(
  location: string | undefined,
  server: string,
): RedirectTarget | undefined {
  if (location === undefined) return undefined
  const base = server.replace(/\/+$/, "")
  let target: URL
  try {
    target = new URL(location, `${base}/`)
  } catch {
    return undefined
  }
  const path = target.pathname.endsWith(USER_PATH)
    ? target.pathname.slice(0, -USER_PATH.length)
    : target.pathname
  const rootPath = new URL(base).pathname.replace(/\/+$/, "")
  const moved = path.replace(/\/+$/, "")
  return {
    address: moved === "" ? target.origin : `${target.origin}${moved}`,
    atRoot: moved === "" || moved === rootPath,
  }
}

export function refusalOf(failure: MattermostFailure, server: string): ConnectorText {
  switch (failure.kind) {
    case "rejected":
      return {
        en: "Mattermost did not accept the token. It may be wrong or revoked: copy it again from Profile → Security → Personal Access Tokens, or use a bot account token. An administrator may also need to turn on personal access tokens.",
        ja: "Mattermost がトークンを受け付けませんでした。トークンが間違っているか、取り消された可能性があります。「プロフィール → セキュリティ → 個人アクセストークン」からもう一度コピーするか、ボットアカウントのトークンを使ってください。管理者が個人アクセストークンを有効にする必要がある場合もあります。",
      }
    case "forbidden":
      return {
        en: "Mattermost refused to check the token (HTTP 403). Check the account and its roles.",
        ja: "Mattermost がトークンの確認を拒否しました（HTTP 403）。アカウントとロールを確かめてください。",
      }
    case "redirected": {
      const target = redirectTargetOf(failure.location, server)
      if (target === undefined) {
        return {
          en: `This URL forwards to another address (HTTP ${failure.status}). Enter the address Mattermost is at.`,
          ja: `このURLは別のアドレスに転送されます（HTTP ${failure.status}）。Mattermost のあるアドレスを入れてください。`,
        }
      }
      return target.atRoot
        ? {
            en: `This URL forwards to ${target.address}. Enter that URL instead.`,
            ja: `このURLは ${target.address} に転送されます。転送先のURLを入れてください。`,
          }
        : {
            en: `Mattermost sent this request to ${target.address}. That is usually a sign-in page: check that the URL is the Mattermost address.`,
            ja: `Mattermost はこの要求を ${target.address} に送りました。ふつうはサインインのページです。URL が Mattermost のアドレスか確かめてください。`,
          }
    }
    case "not-found":
    case "unreadable":
    case "unexpected":
    case "too-large-response":
      return {
        en: "This URL did not answer like Mattermost. Check the URL, including any subdirectory, and do not add /api/v4.",
        ja: "このURLは Mattermost の応答を返しませんでした。URL を確かめてください。サブディレクトリも見て、/api/v4 は付けないでください。",
      }
    case "limited":
      return {
        en: "Mattermost is busy. Try again later.",
        ja: "Mattermost が混んでいます。少し待ってから試してください。",
      }
    case "invalid":
    case "conflict":
    case "failed":
    case "too-large":
      return {
        en: `Mattermost could not check the token (HTTP ${failure.status}). Try again later.`,
        ja: `Mattermost がトークンを確かめられませんでした（HTTP ${failure.status}）。少し待ってから試してください。`,
      }
  }
}

function missingVersionReason(): ConnectorText {
  return {
    en: "This URL did not answer like Mattermost, or the server did not send its version. Check the URL and your proxy.",
    ja: "このURLは Mattermost の応答を返さなかったか、サーバーが版を送りませんでした。URL とプロキシを確かめてください。",
  }
}

function oldVersionReason(version: Version): ConnectorText {
  return {
    en: `This Mattermost server is version ${version.text}. This connector needs ${MINIMUM_MAJOR}.${MINIMUM_MINOR} or newer.`,
    ja: `この Mattermost サーバーは ${version.text} です。このコネクターには ${MINIMUM_MAJOR}.${MINIMUM_MINOR} 以上が必要です。`,
  }
}

export function mattermostProvider(): CredentialConnectionProvider<MattermostAccess> {
  return {
    kind: "credential",
    id: MATTERMOST_PROVIDER,
    name: "Mattermost",
    guide: MATTERMOST_GUIDE,
    server: {
      kind: "asked",
      label: { en: "Mattermost URL", ja: "Mattermost の URL" },
      help: {
        en: "The address you open Mattermost at, without /api/v4. Include any subdirectory.",
        ja: "Mattermost を開くときのアドレスです。/api/v4 は付けません。サブディレクトリも入れます。",
      },
      example: "https://chat.example.com",
    },
    fields: [
      {
        key: "token",
        kind: "secret",
        label: { en: "Access token", ja: "アクセストークン" },
        help: {
          en: "Make it in Mattermost: Profile → Security → Personal Access Tokens, or use a bot account token. Paste the access token, not the token ID.",
          ja: "Mattermost の「プロフィール → セキュリティ → 個人アクセストークン」で作ります。ボットアカウントのアクセストークンでも使えます。トークン ID ではなく、アクセストークンを入れてください。",
        },
        maxLength: 256,
      },
    ],
    http: { secret: "token", authorization: { kind: "bearer" }, rejected: [401] },
    async verify(check, signal): Promise<CredentialVerification> {
      const client = createMattermostClient(check.http)
      try {
        const { user, headers } = await client.me(signal)
        const version = versionOf(headers["x-version-id"])
        if (version === undefined) return { ok: false, reason: missingVersionReason() }
        if (oldVersionOf(version)) return { ok: false, reason: oldVersionReason(version) }
        return {
          ok: true,
          account: { subject: subjectOf(user.id), name: user.username },
          label: user.username,
        }
      } catch (error) {
        if (error instanceof MattermostError) {
          return { ok: false, reason: refusalOf(error.failure, check.server) }
        }
        throw error
      }
    },
    open(opened) {
      return {
        server: opened.server,
        me: identityOf(opened.info.account.subject, opened.info.account.name),
        client: createMattermostClient(opened.http),
      }
    },
  }
}
