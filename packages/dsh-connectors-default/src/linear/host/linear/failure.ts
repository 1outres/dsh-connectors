import type { ConnectorText } from "@loutres/dsh-connectors/contract"

export type LinearFailure =
  | { readonly kind: "rejected"; readonly status: number }
  | {
      readonly kind: "forbidden"
      readonly status: number
      readonly messages: readonly string[]
    }
  | {
      readonly kind: "not-found"
      readonly status: number
      readonly messages: readonly string[]
    }
  | { readonly kind: "invalid"; readonly status: number; readonly messages: readonly string[] }
  | {
      readonly kind: "limited"
      readonly status: number
      readonly retryAfterSeconds: number | undefined
      readonly resetAt: string | undefined
      readonly messages: readonly string[]
    }
  | { readonly kind: "too-large"; readonly limit: number }
  | { readonly kind: "unexpected"; readonly where: string; readonly problem: string }
  | { readonly kind: "failed"; readonly status: number; readonly messages: readonly string[] }

const sentences = (messages: readonly string[]) => messages.join("; ")

const waitText = (failure: Extract<LinearFailure, { readonly kind: "limited" }>): string => {
  if (failure.retryAfterSeconds !== undefined) {
    return `Try again in ${failure.retryAfterSeconds} seconds.`
  }
  if (failure.resetAt !== undefined) {
    return `The limit resets at ${failure.resetAt}.`
  }
  return "Try again later."
}

export function describeFailure(failure: LinearFailure): string {
  switch (failure.kind) {
    case "rejected":
      return `Linear did not accept the key (HTTP ${failure.status}). The user must enter the key again in the Connectors settings.`
    case "forbidden":
      return failure.messages.length === 0
        ? "Linear: this account cannot see this, or the key's permissions do not allow this."
        : `Linear: this account cannot see this, or the key's permissions do not allow this: ${sentences(failure.messages)}.`
    case "not-found":
      return "Linear: not found, or this account cannot see it."
    case "invalid":
      return failure.messages.length === 0
        ? "Linear: the input is not valid."
        : `Linear: ${sentences(failure.messages)}.`
    case "limited":
      return `Linear: too many requests. ${waitText(failure)}`
    case "too-large":
      return `Linear's answer was larger than ${failure.limit / 1024 / 1024} MiB; ask for less.`
    case "unexpected":
      return `Linear's answer to ${failure.where} did not have the expected shape: ${failure.problem}.`
    case "failed":
      return failure.messages.length === 0
        ? `Linear answered HTTP ${failure.status}.`
        : `Linear answered HTTP ${failure.status}: ${sentences(failure.messages)}.`
  }
}

export class LinearError extends Error {
  override readonly name = "LinearError"
  constructor(readonly failure: LinearFailure) {
    super(describeFailure(failure))
  }
}

const refused = (messages: readonly string[], fallback: string): string =>
  messages.length === 0 ? fallback : sentences(messages)

export function refusalOf(failure: LinearFailure): ConnectorText {
  switch (failure.kind) {
    case "rejected":
      return {
        en: "Linear did not accept the key. Check that it is a personal API key and has not been revoked.",
        ja: "Linear がキーを受け付けませんでした。個人用の API キーか、取り消されていないかを確かめてください。",
      }
    case "forbidden":
      return {
        en: `Linear refused the key: ${refused(failure.messages, "no permission")}.`,
        ja: `Linear がキーを断りました（${refused(failure.messages, "権限がない")}）。`,
      }
    case "not-found":
      return {
        en: "Linear could not find the account for this key.",
        ja: "Linear がこのキーのアカウントを見つけられませんでした。",
      }
    case "invalid":
      return {
        en: `Linear could not check the key: ${refused(failure.messages, "the input is not valid")}.`,
        ja: `Linear がキーを確かめられませんでした（${refused(failure.messages, "入力が正しくありません")}）。`,
      }
    case "limited":
      return {
        en: `Linear is busy: ${refused(failure.messages, "too many requests")}. Try again later.`,
        ja: `Linear が混んでいます（${refused(failure.messages, "要求が多すぎます")}）。少し待ってから試してください。`,
      }
    case "too-large":
      return {
        en: "Linear's answer was too large to check the key.",
        ja: "Linear の応答が大きすぎて、キーを確かめられませんでした。",
      }
    case "unexpected":
      return {
        en: "Linear's answer could not be read.",
        ja: "Linear の応答を読み取れませんでした。",
      }
    case "failed":
      return {
        en: `Linear could not check the key (HTTP ${failure.status}): ${refused(failure.messages, "unknown error")}.`,
        ja: `Linear がキーを確かめられませんでした（HTTP ${failure.status}、${refused(failure.messages, "不明なエラー")}）。`,
      }
  }
}
