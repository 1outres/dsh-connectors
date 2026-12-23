import type { EntrySectionProps } from "@loutres/dsh-connectors/client"
import { useCallback, useState, useSyncExternalStore } from "react"
import {
  SENDER_MATCH_KINDS,
  SENDER_UNKNOWNS,
  SENDER_VERDICTS,
  type SenderPolicyView,
  type SenderRuleOrigin,
} from "../mail/shared/senders"
import type { Observable, Translate } from "./dsh"
import type { SendersClient } from "./feed"
import { checkRule, EMPTY_RULE, policiesOf, type RuleDraft, sortedRules, waitingOf } from "./model"

export interface SendersFace {
  readonly senders: SendersClient
  readonly t: Translate
}

type Props = EntrySectionProps & SendersFace

function useObservable<T>(observable: Observable<T>): T {
  const subscribe = useCallback(
    (listener: () => void) => observable.subscribe(listener),
    [observable],
  )
  return useSyncExternalStore(subscribe, observable.getSnapshot, observable.getSnapshot)
}

function useWork(t: Translate) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      await work()
      return true
    } catch (cause) {
      setError(
        t("senders.failed", { message: cause instanceof Error ? cause.message : String(cause) }),
      )
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function originText(t: Translate, origin: SenderRuleOrigin): string {
  if (origin.place !== undefined) {
    return origin.who === undefined
      ? origin.place
      : t("senders.origin.place", { who: origin.who, place: origin.place })
  }
  if (origin.who !== undefined) return t("senders.origin.who", { who: origin.who })
  if (origin.surface === "web") return t("senders.origin.web")
  return origin.surface
}

export function SendersSection(props: Props) {
  const { t, ui } = props
  const { Group, Row, NoteRow } = ui
  const snapshot = useObservable(props.senders.snapshot)
  const accounts = props.entry.values.accounts
  if (accounts.length === 0) {
    return (
      <Group marks={{ "data-dshd-senders": "no-account" }}>
        <NoteRow text={t("senders.noAccount")} />
      </Group>
    )
  }
  if (snapshot.status === "loading") {
    return (
      <Group>
        <Row label={t("senders.loading")} />
      </Group>
    )
  }
  if (snapshot.status === "failed") {
    return (
      <Group>
        <NoteRow text={t("senders.unavailable", { message: snapshot.message })} tone="danger" />
      </Group>
    )
  }
  return (
    <>
      {policiesOf(snapshot.value, accounts).map((view) => (
        <AccountPolicy key={view.connectionId} {...props} view={view} />
      ))}
    </>
  )
}

function AccountPolicy(props: Props & { readonly view: SenderPolicyView }) {
  const { t, ui, view, senders } = props
  const { Group, Row, NoteRow, Segmented, Tag, Button } = ui
  const work = useWork(t)
  const policy = view.policy
  const waiting = waitingOf(view)
  const rules = policy === undefined ? [] : sortedRules(policy.rules)
  return (
    <Group
      title={t("senders.title", { account: view.account })}
      marks={{ "data-dshd-senders": view.connectionId }}
    >
      {policy === undefined && <NoteRow text={t("senders.noPolicy")} tone="warning" />}
      <Row
        label={t("senders.unknown")}
        {...(policy === undefined ? {} : { meta: t(`senders.unknown.${policy.unknown}`) })}
        trailing={
          <Segmented
            label={t("senders.unknown")}
            value={policy?.unknown ?? "ask"}
            choices={SENDER_UNKNOWNS.map((value) => ({ value, label: t(`senders.${value}`) }))}
            disabled={work.busy}
            onChange={(unknown) =>
              void work.run(() => senders.setUnknown(view.connectionId, unknown))
            }
            marks={{ "data-dshd-senders-unknown": "" }}
          />
        }
      />
      {waiting > 0 && <NoteRow text={t("senders.waiting", { count: waiting })} tone="warning" />}
      {rules.length === 0 ? (
        <Row label={t("senders.rules")} meta={t("senders.noRules")} />
      ) : (
        rules.map((rule) => (
          <Row
            key={`${rule.match.kind}:${rule.match.value}`}
            label={rule.match.value}
            meta={t("senders.ruleMeta", {
              kind: t(`senders.kind.${rule.match.kind}`),
              origin: originText(t, rule.origin),
            })}
            density="compact"
            marks={{ "data-dshd-senders-rule": rule.match.value }}
            trailing={
              <>
                <Tag>{t(`senders.${rule.verdict}`)}</Tag>
                <Button
                  variant="row"
                  disabled={work.busy}
                  onClick={() =>
                    void work.run(() => senders.removeRule(view.connectionId, rule.match))
                  }
                  marks={{ "data-dshd-senders-remove": rule.match.value }}
                >
                  {t("senders.remove")}
                </Button>
              </>
            }
          />
        ))
      )}
      <AddRule {...props} />
      {work.error !== null && <NoteRow text={work.error} tone="danger" />}
    </Group>
  )
}

function AddRule(props: Props & { readonly view: SenderPolicyView }) {
  const { t, ui, view, senders } = props
  const { BlockRow, NoteRow, Select, Segmented, TextInput, Button } = ui
  const [draft, setDraft] = useState<RuleDraft>(EMPTY_RULE)
  const work = useWork(t)
  const checked = checkRule(draft)
  const problem =
    !checked.ok && checked.problem !== "empty" ? t(`senders.problem.${checked.problem}`) : undefined
  const add = async () => {
    if (!checked.ok) return
    const done = await work.run(() => senders.putRules(view.connectionId, [checked.change]))
    if (done) setDraft(EMPTY_RULE)
  }
  return (
    <BlockRow
      label={t("senders.addLabel")}
      {...(problem === undefined ? {} : { meta: problem, metaTone: "danger" as const })}
      marks={{ "data-dshd-senders-add": "" }}
    >
      <div className="dshd-senders-add">
        <Select
          label={t("senders.addLabel")}
          value={draft.kind}
          choices={SENDER_MATCH_KINDS.map((kind) => ({
            value: kind,
            label: t(`senders.kind.${kind}`),
          }))}
          disabled={work.busy}
          onChange={(kind) => setDraft({ ...draft, kind })}
          marks={{ "data-dshd-senders-kind": "" }}
        />
        <TextInput
          value={draft.value}
          label={t("senders.value")}
          placeholder={draft.kind === "address" ? "ann@example.com" : "example.com"}
          disabled={work.busy}
          onChange={(value) => setDraft({ ...draft, value })}
          marks={{ "data-dshd-senders-value": "" }}
        />
        <Segmented
          label={t("senders.verdict")}
          value={draft.verdict}
          choices={SENDER_VERDICTS.map((value) => ({ value, label: t(`senders.${value}`) }))}
          disabled={work.busy}
          onChange={(verdict) => setDraft({ ...draft, verdict })}
          marks={{ "data-dshd-senders-verdict": "" }}
        />
        <Button
          variant="secondary"
          disabled={work.busy || !checked.ok}
          onClick={() => void add()}
          marks={{ "data-dshd-senders-submit": "" }}
        >
          {work.busy ? t("senders.adding") : t("senders.add")}
        </Button>
      </div>
      {checked.ok && checked.freemail && (
        <NoteRow
          text={t("senders.freemail", { value: checked.change.match.value })}
          tone="warning"
          marks={{ "data-dshd-senders-freemail": "" }}
        />
      )}
      {work.error !== null && <NoteRow text={work.error} tone="danger" />}
    </BlockRow>
  )
}
