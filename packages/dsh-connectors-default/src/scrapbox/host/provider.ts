import type {
  ConnectorText,
  CredentialConnectionProvider,
  CredentialVerification,
} from "@loutres/dsh-connectors/contract"
import { identityOf, type ScrapboxAccess } from "./access"
import { createScrapboxApi } from "./scrapbox/api"
import { createScrapboxClient } from "./scrapbox/client"
import { ScrapboxError, type ScrapboxFailure } from "./scrapbox/failure"

export const SCRAPBOX_PROVIDER = "scrapbox"

export const SCRAPBOX_GUIDE = "https://scrapbox.io/help/Personal_Access_Token"

const NOT_ACCEPTED: ConnectorText = {
  en: "Cosense did not accept the token. Make a new Personal Access Token and connect again.",
  ja: "Cosense がトークンを受け付けませんでした。新しい Personal Access Token を作って、もう一度接続してください。",
}

const BUSY: ConnectorText = {
  en: "Cosense is busy now. Try again later.",
  ja: "Cosense が混んでいます。少し待ってから試してください。",
}

const WRONG_URL: ConnectorText = {
  en: "This URL did not answer like Cosense.",
  ja: "このURLは Cosense の応答を返しませんでした。",
}

const REDIRECTED: ConnectorText = {
  en: "This URL redirects somewhere else. Enter the Cosense URL.",
  ja: "このURLは別の場所に転送されます。Cosense の URL を入れてください。",
}

const NETWORK: ConnectorText = {
  en: "Could not reach Cosense. Check the URL and the network.",
  ja: "Cosense に接続できませんでした。URL とネットワークを確かめてください。",
}

const REFUSED: ConnectorText = {
  en: "Cosense refused this account.",
  ja: "Cosense がこのアカウントを拒否しました。",
}

const TOO_LARGE: ConnectorText = {
  en: "This URL answered with too much data for Cosense.",
  ja: "このURLの応答が Cosense のものとしては大きすぎます。",
}

const checkFailed = (status: number): ConnectorText => ({
  en: `Cosense could not check the token (HTTP ${status}). Try again later.`,
  ja: `Cosense がトークンを確かめられませんでした（HTTP ${status}）。少し待ってから試してください。`,
})

export function refusalOf(failure: ScrapboxFailure): ConnectorText {
  switch (failure.kind) {
    case "unauthorized":
      return NOT_ACCEPTED
    case "forbidden":
      return REFUSED
    case "not-found":
      return WRONG_URL
    case "not-fast-forward":
    case "duplicate-title":
    case "invalid-changes":
      return WRONG_URL
    case "too-large":
    case "too-large-response":
      return TOO_LARGE
    case "limited":
      return BUSY
    case "failed":
      return checkFailed(failure.status)
    case "redirected":
      return REDIRECTED
    case "unreadable":
    case "unexpected":
    case "request-too-large":
      return WRONG_URL
    case "network":
      return NETWORK
  }
}

export function scrapboxProvider(): CredentialConnectionProvider<ScrapboxAccess> {
  return {
    kind: "credential",
    id: SCRAPBOX_PROVIDER,
    name: "Cosense",
    guide: SCRAPBOX_GUIDE,
    server: {
      kind: "asked",
      label: { en: "Cosense URL", ja: "Cosense の URL" },
      help: {
        en: "The address you open Cosense at, without /api or a project name. The form starts with https://scrapbox.io for the cloud service.",
        ja: "Cosense を開くときのアドレスです。/api とプロジェクト名は付けません。クラウドでは最初に https://scrapbox.io が入っています。",
      },
      example: "https://scrapbox.io",
      default: "https://scrapbox.io",
    },
    fields: [
      {
        key: "pat",
        kind: "secret",
        label: { en: "Personal Access Token", ja: "Personal Access Token" },
        help: {
          en: "Make it in Cosense: User settings → Personal access tokens. The token can see every project your account can see and edit pages through the AI edit API.",
          ja: "Cosense の「ユーザー設定 → Personal access tokens」で作ります。トークンは、アカウントが見られるプロジェクトをすべて読み、AI 編集 API でページを編集できます。",
        },
        maxLength: 512,
      },
    ],
    http: {
      secret: "pat",
      authorization: { kind: "header", name: "x-personal-access-token" },
      rejected: [401],
    },
    async verify(check, signal): Promise<CredentialVerification> {
      const client = createScrapboxClient(createScrapboxApi(check.http, check.server))
      try {
        const me = await client.me(signal)
        if (me.isGuest === true || me.id === undefined || me.id === "") {
          return { ok: false, reason: NOT_ACCEPTED }
        }
        const label = me.displayName ?? me.name ?? me.id
        return {
          ok: true,
          account: {
            subject: me.id,
            name: label,
            ...(me.email === undefined || me.email === "" ? {} : { email: me.email }),
          },
          label,
        }
      } catch (error) {
        if (error instanceof ScrapboxError) return { ok: false, reason: refusalOf(error.failure) }
        throw error
      }
    },
    open(opened) {
      return {
        server: opened.server,
        me: identityOf(opened.info.account.subject),
        client: createScrapboxClient(createScrapboxApi(opened.http, opened.server)),
      }
    },
  }
}
