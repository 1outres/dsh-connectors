import type {
  ConnectorText,
  CredentialConnectionProvider,
  CredentialVerification,
} from "@loutres/dsh-connectors/contract"
import type { LettuceMeetAccess } from "./access"
import { createLettuceMeetApi } from "./lettucemeet/api"
import { createLettuceMeetClient } from "./lettucemeet/client"
import { LettuceMeetError, type LettuceMeetFailure } from "./lettucemeet/failure"

export const LETTUCE_MEET_PROVIDER = "lettucemeet"

export const LETTUCE_MEET_SERVER = "https://api.lettucemeet.com"

export const LETTUCE_MEET_TOKEN_FIELD = "session-token"

const TOKEN_HELP: ConnectorText = {
  en: "Sign in at lettucemeet.com. Open the browser console and run copy(localStorage.getItem('akoko:session_token')), or copy the value of akoko:session_token in Local Storage, then paste it here. The token can expire. When LettuceMeet rejects it (HTTP 401), copy a new token and reconnect this account.",
  ja: "lettucemeet.com にサインインします。ブラウザのコンソールで copy(localStorage.getItem('akoko:session_token')) を実行するか、Local Storage の akoko:session_token の値をコピーして、ここに貼ります。トークンは期限切れになることがあります。LettuceMeet が受け付けなくなったとき（HTTP 401）は、新しいトークンをコピーして、このアカウントをつなぎ直します。",
}

export function refusalOf(failure: LettuceMeetFailure): ConnectorText {
  switch (failure.kind) {
    case "unauthenticated":
      return {
        en: "LettuceMeet did not accept the session token. Sign in at lettucemeet.com again and copy a new token.",
        ja: "LettuceMeet がセッショントークンを受け付けませんでした。lettucemeet.com にサインインし直して、新しいトークンをコピーしてください。",
      }
    case "limited":
      return {
        en: "LettuceMeet is busy now. Try again later.",
        ja: "LettuceMeet が混んでいます。少し待ってから試してください。",
      }
    case "busy":
      return {
        en: "LettuceMeet could not check the token now. Try again later.",
        ja: "LettuceMeet が今はトークンを確かめられませんでした。少し待ってから試してください。",
      }
    case "invalid":
      return {
        en: "LettuceMeet could not check the token. Check that it was copied correctly and try again.",
        ja: "LettuceMeet がトークンを確かめられませんでした。正しくコピーしたか確かめて、もう一度試してください。",
      }
    case "unexpected":
      return {
        en: "LettuceMeet's answer did not have the expected shape. LettuceMeet may have changed its API.",
        ja: "LettuceMeet の応答が想定した形と違いました。LettuceMeet の API が変わった可能性があります。",
      }
    case "forbidden":
      return {
        en: "LettuceMeet refused the token for this account.",
        ja: "LettuceMeet がこのアカウントのトークンを断りました。",
      }
    case "not-found":
      return {
        en: "LettuceMeet did not find the account for this token.",
        ja: "LettuceMeet がこのトークンのアカウントを見つけられませんでした。",
      }
    case "too-large":
      return {
        en: "LettuceMeet's answer was too large to check the token.",
        ja: "LettuceMeet の応答が大きすぎて、トークンを確かめられませんでした。",
      }
  }
}

export function lettucemeetProvider(): CredentialConnectionProvider<LettuceMeetAccess> {
  return {
    kind: "credential",
    id: LETTUCE_MEET_PROVIDER,
    name: "LettuceMeet",
    server: { kind: "fixed", url: LETTUCE_MEET_SERVER },
    fields: [
      {
        key: LETTUCE_MEET_TOKEN_FIELD,
        kind: "secret",
        label: { en: "Session token", ja: "セッショントークン" },
        help: TOKEN_HELP,
        pattern: "^[\\x21-\\x7e]+$",
        maxLength: 4096,
      },
    ],
    http: {
      secret: LETTUCE_MEET_TOKEN_FIELD,
      authorization: { kind: "bearer" },
      rejected: [401],
    },
    async verify(check, signal): Promise<CredentialVerification> {
      const client = createLettuceMeetClient(createLettuceMeetApi(check.http))
      try {
        const user = await client.me(signal)
        return {
          ok: true,
          account: {
            subject: user.id,
            ...(user.name === "" ? {} : { name: user.name }),
            ...(user.email === "" ? {} : { email: user.email }),
          },
          ...(user.name !== ""
            ? { label: user.name }
            : user.email !== ""
              ? { label: user.email }
              : {}),
        }
      } catch (error) {
        if (error instanceof LettuceMeetError) {
          return { ok: false, reason: refusalOf(error.failure) }
        }
        throw error
      }
    },
    open(opened) {
      return {
        me: opened.info.account.subject,
        name: opened.info.account.name ?? opened.info.label,
        client: createLettuceMeetClient(createLettuceMeetApi(opened.http)),
      }
    },
  }
}
