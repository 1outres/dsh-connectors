import type { EntryView, HubPage } from "../../shared/hub-views"
import { useFace } from "../face"
import { BlockRow, Button, ButtonRow, Code, Group, NoteRow, Row, StatusPill } from "../ui"
import { readinessShown } from "./texts"
import { useAction } from "./use-action"

export function ReadinessGroup(props: { readonly page: HubPage; readonly entry: EntryView }) {
  const face = useFace()
  const { t } = face
  const { page, entry } = props
  const action = useAction()
  const readiness = entry.readiness
  const shown = readinessShown(t, readiness)
  if (page.subject.kind !== "target" || readiness === undefined || shown === undefined) return null
  if (readiness.state === "ready") return null
  const target = page.subject.target
  const retry = () => void action.run(() => face.client.entries.retry(target, entry.id))
  const hint =
    entry.state.kind === "built" && entry.state.definition.hint !== undefined
      ? face.text(entry.state.definition.hint)
      : undefined
  const detail =
    readiness.state === "failed" || readiness.state === "unavailable"
      ? readiness.reason
      : readiness.state === "preparing" && readiness.stage.kind === "running"
        ? (readiness.stage.step ?? hint)
        : hint
  return (
    <Group title={t("readiness.title")} marks={{ "data-dshc-readiness": readiness.state }}>
      <Row
        label={shown.label}
        {...(detail === undefined ? {} : { meta: detail })}
        {...(readiness.state === "failed" ? { metaTone: "danger" as const } : {})}
        trailing={
          <>
            <StatusPill tone={shown.tone} label={shown.label} />
            {(readiness.state === "failed" || readiness.state === "unavailable") && (
              <Button
                variant="row"
                disabled={action.busy}
                onClick={retry}
                marks={{ "data-dshc-retry": "" }}
              >
                {action.busy ? t("readiness.retrying") : t("readiness.retry")}
              </Button>
            )}
          </>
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
