import { useRef } from "react"
import type { ConnectorReadiness } from "../../contract"
import type { EntryView, HubPage } from "../../shared/hub-views"
import type { Translate } from "../dsh"
import { useFace } from "../face"
import { useObservable } from "../hooks"
import {
  REVEAL_TARGET,
  type ReadinessDetail,
  type ReadinessFix,
  readinessDetail,
  readinessFix,
  reveal,
  showsReadinessGroup,
} from "../models/readiness"
import { BlockRow, Button, ButtonRow, Code, Group, NoteRow, Row } from "../ui"
import { asSentence, readinessShown } from "./texts"
import { useAction } from "./use-action"

function useHasAccounts(entry: EntryView): boolean {
  const face = useFace()
  const accounts = useObservable(face.client.accounts)
  const provider =
    entry.state.kind === "built" ? entry.state.definition.accounts?.provider : undefined
  if (accounts.status !== "ready" || provider === undefined) return false
  return accounts.value.connections.some((connection) => connection.provider === provider)
}

function detailText(
  t: Translate,
  detail: ReadinessDetail,
  readiness: ConnectorReadiness,
  hint: string | undefined,
): string | undefined {
  switch (detail.kind) {
    case "reason":
      return asSentence(detail.reason)
    case "accounts":
      return t("readiness.detail.accounts")
    case "consent":
      return t("readiness.detail.consent")
    case "hint":
      return readiness.state === "preparing" && readiness.stage.kind === "running"
        ? (readiness.stage.step ?? hint)
        : hint
  }
}

function FixButton(props: {
  readonly fix: ReadinessFix
  readonly busy: boolean
  retry(): void
  open(selector: string): void
}) {
  const { t } = useFace()
  const { fix, busy } = props
  switch (fix.kind) {
    case "retry":
      return (
        <Button
          variant="row"
          disabled={busy}
          onClick={props.retry}
          marks={{ "data-dshc-retry": "" }}
        >
          {busy ? t("readiness.retrying") : t("readiness.retry")}
        </Button>
      )
    case "accounts":
      return (
        <Button
          variant="row"
          onClick={() => props.open(REVEAL_TARGET.accounts)}
          marks={{ "data-dshc-fix": "accounts" }}
        >
          {fix.signIn ? t("readiness.signIn") : t("readiness.chooseAccount")}
        </Button>
      )
    case "consent":
      return (
        <Button
          variant="row"
          onClick={() => props.open(REVEAL_TARGET.consent)}
          marks={{ "data-dshc-fix": "consent" }}
        >
          {t("readiness.review")}
        </Button>
      )
    case "none":
      return null
  }
}

export function ReadinessGroup(props: { readonly page: HubPage; readonly entry: EntryView }) {
  const face = useFace()
  const { t } = face
  const { page, entry } = props
  const action = useAction()
  const anchor = useRef<HTMLSpanElement>(null)
  const hasAccounts = useHasAccounts(entry)
  const readiness = entry.readiness
  const shown = readinessShown(t, readiness)
  if (page.subject.kind !== "target" || readiness === undefined || shown === undefined) return null
  if (!showsReadinessGroup(readiness)) return null
  const target = page.subject.target
  const hint =
    entry.state.kind === "built" && entry.state.definition.hint !== undefined
      ? face.text(entry.state.definition.hint)
      : undefined
  const detail = detailText(t, readinessDetail(readiness), readiness, hint)
  const open = (selector: string) => {
    if (anchor.current !== null) reveal(anchor.current, selector)
  }
  return (
    <Group title={t("readiness.title")} marks={{ "data-dshc-readiness": readiness.state }}>
      <Row
        label={shown.label}
        {...(detail === undefined ? {} : { meta: detail })}
        {...(readiness.state === "failed" ? { metaTone: "danger" as const } : {})}
        trailing={
          <span ref={anchor} className="dshc-fix">
            <FixButton
              fix={readinessFix(readiness, hasAccounts)}
              busy={action.busy}
              retry={() => void action.run(() => face.client.entries.retry(target, entry.id))}
              open={open}
            />
          </span>
        }
      />
      {action.error !== null && <NoteRow text={action.error} tone="danger" />}
    </Group>
  )
}

export function ConsentGroup(props: { readonly entry: EntryView }) {
  const face = useFace()
  const { t } = face
  const { entry } = props
  const action = useAction()
  const runsPrograms =
    entry.state.kind === "built" && entry.state.definition.capabilities.includes("process")
  if (!runsPrograms && entry.consents.length === 0) return null
  return (
    <Group title={t("consent.title")} marks={{ "data-dshc-consent": "" }}>
      {entry.consents.map((request) => (
        <BlockRow
          key={request.digest}
          label={t("consent.ask")}
          meta={t("consent.why")}
          metaTone="warning"
          marks={{ "data-dshc-consent-request": request.digest }}
          trailing={
            <Button
              variant="primary"
              disabled={action.busy}
              onClick={() =>
                void action.run(() => face.client.entries.grantConsent(entry.id, request.digest))
              }
              marks={{ "data-dshc-consent-grant": "" }}
            >
              {t("consent.grant")}
            </Button>
          }
        >
          <dl className="dshc-facts">
            <dt>{t("consent.command")}</dt>
            <dd>
              <Code>{request.argv.join(" ")}</Code>
            </dd>
            {request.cwd !== undefined && (
              <>
                <dt>{t("consent.cwd")}</dt>
                <dd>
                  <Code>{request.cwd}</Code>
                </dd>
              </>
            )}
            <dt>{t("consent.env")}</dt>
            <dd>
              {request.envKeys.length === 0 ? t("consent.noEnv") : request.envKeys.join(", ")}
            </dd>
          </dl>
        </BlockRow>
      ))}
      {entry.consents.length === 0 && <NoteRow text={t("consent.none")} />}
      {action.error !== null && <NoteRow text={action.error} tone="danger" />}
      <ButtonRow
        label={t("consent.revoke")}
        tone="danger"
        disabled={action.busy}
        onClick={() => void action.run(() => face.client.entries.revokeConsent(entry.id))}
        marks={{ "data-dshc-consent-revoke": "" }}
      />
    </Group>
  )
}
