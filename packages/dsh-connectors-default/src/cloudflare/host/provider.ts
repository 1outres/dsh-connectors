import type {
  ConnectorText,
  CredentialConnectionProvider,
  CredentialVerification,
} from "@loutres/dsh-connectors/contract"
import type { CloudflareAccess } from "./access"
import { createCloudflareApi } from "./cloudflare/api"
import { createCloudflareClient } from "./cloudflare/client"
import { CloudflareError, type CloudflareFailure, describeFailure } from "./cloudflare/failure"
import { accountLabel, accountNamesLabel } from "./model/accounts"

export const CLOUDFLARE_PROVIDER = "cloudflare"

export const CLOUDFLARE_API_BASE = "https://api.cloudflare.com/client/v4"

export const CLOUDFLARE_GUIDE =
  "https://github.com/1outres/dsh-connectors/blob/main/packages/dsh-connectors-default/rows/cloudflare-provider/README.md"

export interface CloudflareProviderOptions {
  readonly baseUrl?: string
}

const TOKEN_FIELD_HELP: ConnectorText = {
  en: "Make a user API token at My Profile → API Tokens. Give it Account Settings Read, Workers Scripts Edit, Cloudflare Pages Edit, Workers KV Storage Edit, D1 Edit, Workers R2 Storage Edit, Zone Read, Zone Settings Read, DNS Edit and Cache Purge. Select the account and zones. Do not use an account-owned token.",
  ja: "「My Profile → API Tokens」でユーザ API トークンを作ります。Account Settings Read、Workers Scripts Edit、Cloudflare Pages Edit、Workers KV Storage Edit、D1 Edit、Workers R2 Storage Edit、Zone Read、Zone Settings Read、DNS Edit、Cache Purge を付けます。対象のアカウントとゾーンを選びます。アカウント所有のトークンは使いません。",
}

function tokenRefusal(): ConnectorText {
  return {
    en: "Cloudflare did not accept the token. Make a user API token at My Profile → API Tokens, then connect again.",
    ja: "Cloudflare がトークンを受け付けませんでした。「My Profile → API Tokens」でユーザ API トークンを作り、もう一度接続してください。",
  }
}

function accountsRefusal(): ConnectorText {
  return {
    en: "This token cannot list accounts. Give it Account Settings Read, select the account, then connect again.",
    ja: "このトークンではアカウントの一覧を読めません。トークンに Account Settings Read を付け、アカウントを選んでから、もう一度接続してください。",
  }
}

function emptyAccountsRefusal(): ConnectorText {
  return {
    en: "This token sees no Cloudflare account. Give it Account Settings Read, select the account, then connect again.",
    ja: "このトークンから見える Cloudflare アカウントがありません。トークンに Account Settings Read を付け、アカウントを選んでから、もう一度接続してください。",
  }
}

function statusRefusal(status: string): ConnectorText {
  return status === "expired"
    ? {
        en: "This token is expired. Make a new user API token and connect again.",
        ja: "このトークンは期限切れです。新しいユーザ API トークンを作り、もう一度接続してください。",
      }
    : {
        en: "This token is disabled. Make a new user API token and connect again.",
        ja: "このトークンは無効になっています。新しいユーザ API トークンを作り、もう一度接続してください。",
      }
}

function refusalOf(failure: CloudflareFailure): ConnectorText {
  switch (failure.kind) {
    case "rejected":
      return tokenRefusal()
    case "forbidden":
      return failure.errors.some((error) => error.code === 9109)
        ? tokenRefusal()
        : accountsRefusal()
    case "limited":
      return {
        en:
          failure.retryAfterSeconds === undefined
            ? "Cloudflare is busy. Try again later."
            : `Cloudflare is busy. Try again in ${failure.retryAfterSeconds} seconds.`,
        ja: "Cloudflare が混んでいます。少し待ってから、もう一度接続してください。",
      }
    case "server":
      return {
        en: "Cloudflare could not check the token right now. Try again later.",
        ja: "Cloudflare が今トークンを確かめられません。少し待ってから、もう一度接続してください。",
      }
    default:
      return { en: describeFailure(failure) }
  }
}

export function cloudflareProvider(
  options: CloudflareProviderOptions = {},
): CredentialConnectionProvider<CloudflareAccess> {
  const baseUrl = (options.baseUrl ?? CLOUDFLARE_API_BASE).replace(/\/+$/, "")
  return {
    kind: "credential",
    id: CLOUDFLARE_PROVIDER,
    name: "Cloudflare",
    guide: CLOUDFLARE_GUIDE,
    server: { kind: "fixed", url: baseUrl },
    fields: [
      {
        key: "api-token",
        kind: "secret",
        label: { en: "API token", ja: "API トークン" },
        help: TOKEN_FIELD_HELP,
        maxLength: 256,
      },
    ],
    http: {
      secret: "api-token",
      authorization: { kind: "bearer" },
      rejected: [401],
    },
    async verify(check, signal): Promise<CredentialVerification> {
      const client = createCloudflareClient(createCloudflareApi(check.http))
      try {
        const token = await client.verifyToken(signal)
        if (token.status !== "active") return { ok: false, reason: statusRefusal(token.status) }
        const accounts = await client.accounts({ page: 1, perPage: 50 }, signal)
        if (accounts.items.length === 0) return { ok: false, reason: emptyAccountsRefusal() }
        return {
          ok: true,
          account: { subject: token.id, name: accountNamesLabel(accounts.items) },
          label: accountLabel(accounts.items, token.id),
        }
      } catch (error) {
        if (error instanceof CloudflareError) return { ok: false, reason: refusalOf(error.failure) }
        throw error
      }
    },
    open(opened): CloudflareAccess {
      return {
        tokenId: opened.info.account.subject,
        client: createCloudflareClient(createCloudflareApi(opened.http)),
      }
    },
  }
}
