import { useState } from "react"
import type { AsksSnapshot, AskView } from "../../shared/hub-views"
import type { ApprovalDetailRuntime, Translate } from "../dsh"
import type { Loaded } from "../feeds"
import { useObservable } from "../hooks"
import { askOf, type StartedCall, startedCallOf } from "../models/approval"
import type { Observable } from "../observable"

export const BODY_FOLD = 400

export interface ApprovalDetailFace {
  readonly asks: Observable<Loaded<AsksSnapshot>>
}

export function commandOf(call: StartedCall | undefined): string | undefined {
  if (call === undefined) return undefined
  try {
    const args = JSON.parse(call.argsRaw) as Record<string, unknown>
    const command = call.name === "terminal_send" ? args.text : args.command
    return typeof command === "string" && command.length > 0 ? command : undefined
  } catch {
    return undefined
  }
}

export function ApprovalDetail(
  props: ApprovalDetailRuntime & ApprovalDetailFace & { readonly t: Translate },
) {
  const { callId, useChat, t } = props
  const asks = useObservable(props.asks)
  const name = useChat((snapshot) => startedCallOf(snapshot, callId)?.name)
  const argsRaw = useChat((snapshot) => startedCallOf(snapshot, callId)?.argsRaw)
  const call = name === undefined || argsRaw === undefined ? undefined : { name, argsRaw }
  const ask = askOf(asks.status === "ready" ? asks.value.asks : [], call)
  if (ask !== undefined) return <AskPreview t={t} ask={ask} />
  return commandOf(call) ?? null
}

export function AskPreview({ t, ask }: { readonly t: Translate; readonly ask: AskView }) {
  const [whole, setWhole] = useState(false)
  const body = ask.body
  const folded = body !== undefined && body.length > BODY_FOLD && !whole
  return (
    <div className="dshc-ask" data-dshc-ask={ask.toolName}>
      <p className="dshc-ask-title">{ask.title}</p>
      {(ask.account !== undefined || ask.fields.length > 0) && (
        <dl className="dshc-facts" aria-label={t("ask.fields")}>
          {ask.account !== undefined && (
            <>
              <dt>{t("ask.account")}</dt>
              <dd>{ask.account}</dd>
            </>
          )}
          {ask.fields.map((field) => (
            <div key={field.label} className="dshc-fact">
              <dt>{field.label}</dt>
              <dd>{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {body !== undefined && (
        <div className="dshc-ask-body">
          <pre>{folded ? `${body.slice(0, BODY_FOLD)}…` : body}</pre>
          {body.length > BODY_FOLD && (
            <button
              type="button"
              className="dshc-ui-button"
              data-variant="row"
              aria-expanded={whole}
              onClick={() => setWhole(!whole)}
            >
              {t(whole ? "ask.fold" : "ask.all")}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
