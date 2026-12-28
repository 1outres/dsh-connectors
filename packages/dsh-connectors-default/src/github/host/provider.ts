import type {
  ConnectorText,
  CredentialConnectionProvider,
  CredentialVerification,
} from "@loutres/dsh-connectors/contract"
import { type GitHubAccess, identityOf, subjectOf } from "./access"
import { createGitHubApi } from "./github/api"
import { createGitHubClient } from "./github/client"
import { createGitHubLogs, type GitHubDownloadFetch } from "./github/downloads"
import { GitHubError, type GitHubFailure } from "./github/failure"

export const GITHUB_PROVIDER = "github"

export const GITHUB_GUIDE =
  "https://github.com/1outres/dsh-connectors/blob/main/docs/github-connector-setup.md"

export interface GitHubProviderDeps {
  readonly fetch: GitHubDownloadFetch
  deadline(ms: number): AbortSignal
}

function targetOf(location: string | undefined): string | undefined {
  if (location === undefined) return undefined
  const suffix = "/user"
  return location.endsWith(suffix) ? location.slice(0, -suffix.length) : location
}

export function refusalOf(failure: GitHubFailure): ConnectorText {
  switch (failure.kind) {
    case "rejected":
      return {
        en: "GitHub did not accept the token. It may be wrong, expired, or revoked. Make a new token and connect it again.",
        ja: "GitHub がトークンを受け付けませんでした。間違っているか、期限が切れているか、取り消された可能性があります。新しいトークンを作って接続し直してください。",
      }
    case "forbidden":
      return failure.reason === "permission"
        ? {
            en: "GitHub refused the token for this request. Check the token's permissions and connect it again.",
            ja: "GitHub がこの要求でトークンを断りました。トークンの権限を確かめて接続し直してください。",
          }
        : {
            en: "GitHub refused the token. Check that the organization allows it (SSO) and that the rate limit is not reached.",
            ja: "GitHub がトークンを断りました。organization がこのトークンを許可しているか（SSO）、レート制限に達していないかを確かめてください。",
          }
    case "notifications":
      return {
        en: "GitHub could not check the token for notifications.",
        ja: "GitHub が通知のためにトークンを確かめられませんでした。",
      }
    case "not-found":
      return {
        en: "This URL did not answer like GitHub. For github.com use https://api.github.com. For GitHub Enterprise Server use https://HOSTNAME/api/v3.",
        ja: "このURLは GitHub の応答を返しませんでした。github.com では https://api.github.com を、GitHub Enterprise Server では https://HOSTNAME/api/v3 を使ってください。",
      }
    case "redirected":
      return targetOf(failure.location) === undefined
        ? {
            en: "This URL forwards to another address. Enter the GitHub API URL of this account.",
            ja: "このURLは別のアドレスに転送されます。このアカウントの GitHub の API の URL を入れてください。",
          }
        : {
            en: `This URL forwards to ${targetOf(failure.location)}. Enter that URL instead.`,
            ja: `このURLは ${targetOf(failure.location)} に転送されます。転送先のURLを入れてください。`,
          }
    case "limited":
      return {
        en: "GitHub is busy or rate limiting now. Try again later.",
        ja: "GitHub が混んでいるか、レート制限中です。少し待ってから試してください。",
      }
    case "too-large":
      return {
        en: "This URL answered with too much data for GitHub. Check the URL.",
        ja: "このURLの応答が GitHub のものとしては大きすぎます。URLを確かめてください。",
      }
    case "unreadable":
    case "unexpected":
      return {
        en: "This URL did not answer like GitHub.",
        ja: "このURLは GitHub の応答を返しませんでした。",
      }
    case "invalid":
    case "not-mergeable":
    case "conflict":
    case "failed":
      return {
        en: `GitHub could not check the token (HTTP ${failure.status}). Try again later.`,
        ja: `GitHub がトークンを確かめられませんでした（HTTP ${failure.status}）。少し待ってから試してください。`,
      }
  }
}

export function githubProvider(
  deps: GitHubProviderDeps,
): CredentialConnectionProvider<GitHubAccess> {
  return {
    kind: "credential",
    id: GITHUB_PROVIDER,
    name: "GitHub",
    guide: GITHUB_GUIDE,
    server: {
      kind: "asked",
      label: { en: "GitHub API URL", ja: "GitHub の API の URL" },
      help: {
        en: "The form starts with https://api.github.com for github.com. For GitHub Enterprise Server, change it to https://HOSTNAME/api/v3.",
        ja: "github.com では最初に https://api.github.com が入っています。GitHub Enterprise Server では https://HOSTNAME/api/v3 に変えます。",
      },
      example: "https://api.github.com",
      default: "https://api.github.com",
    },
    fields: [
      {
        key: "token",
        kind: "secret",
        label: { en: "Personal access token", ja: "Personal access token" },
        help: {
          en: "Make one in GitHub: Settings → Developer settings → Personal access tokens. For narrow repository access use a fine-grained token and give it the repository permissions in the README. To use notifications and events, use a classic token with the notifications (or repo) scope. Fine-grained tokens cannot use the Notifications API.",
          ja: "GitHub の「Settings → Developer settings → Personal access tokens」で作ります。リポジトリを狭く絞るなら fine-grained トークンにし、README にあるリポジトリ権限を付けます。通知とイベントも使うなら notifications（または repo）スコープを持つ classic トークンにします。fine-grained トークンでは Notifications API を使えません。",
        },
        maxLength: 512,
      },
    ],
    http: {
      secret: "token",
      authorization: { kind: "bearer" },
      rejected: [401],
    },
    async verify(check, signal): Promise<CredentialVerification> {
      const client = createGitHubClient(createGitHubApi(check.http))
      try {
        const user = await client.currentUser(signal)
        const email = user.email ?? undefined
        return {
          ok: true,
          account: {
            subject: subjectOf(user.id),
            name: user.login,
            ...(email === undefined || email === "" ? {} : { email }),
          },
          label: user.login,
        }
      } catch (error) {
        if (error instanceof GitHubError) {
          return { ok: false, reason: refusalOf(error.failure) }
        }
        throw error
      }
    },
    open(opened) {
      identityOf(opened.info.account.subject)
      const login = opened.info.account.name
      if (login === undefined || login === "") {
        throw new Error("the GitHub account has no login")
      }
      return {
        server: opened.server,
        login,
        client: createGitHubClient(createGitHubApi(opened.http)),
        logs: createGitHubLogs({ fetch: deps.fetch, deadline: deps.deadline }),
      }
    },
  }
}
