import { type FormEvent, useEffect, useId, useMemo, useState } from "react"
import type {
  ConnectionAttemptDetail,
  ConnectionAttemptView,
  ConnectionProviderView,
  CredentialField,
  ManagedSignInStep,
} from "../../contract"
import { credentialFieldRequired } from "../../shared/accounts-fields"
import { useFace } from "../face"
import { useObservable } from "../hooks"
import { useAttempt } from "../pages/use-action"
import { SlotSeat } from "../seats"
import { ACCOUNT_SIGN_IN_SLOT, type AccountSignInProps } from "../slot-contract"
import { BlockRow, Button, Code, Group, NoteRow, Row, StatusPill, TextInput } from "../ui"
import { AccountNameField } from "./AccountNameField"
import { accountNameMissing, accountNameRule, labelOf } from "./account-name"
import { providerFailureText } from "./readiness"

export interface SignInTarget {
  readonly provider: ConnectionProviderView
  readonly services: readonly string[]
  readonly connectionId?: string
}

export interface SignInPanelProps extends SignInTarget {
  onDone(connectionId: string): void
  onCancel(): void
}

const startOf = (target: SignInTarget) =>
  target.connectionId === undefined
    ? { provider: target.provider.id, services: target.services }
    : { provider: target.provider.id, connectionId: target.connectionId }

export function SignInPanel(props: SignInPanelProps) {
  const { method } = props.provider
  switch (method.kind) {
    case "oauth":
      return method.client.kind === "registered" || method.client.configured ? (
        <OAuthSignIn {...props} />
      ) : (
        <OAuthClientForm {...props} />
      )
    case "credential":
    case "secret":
      return <KeyForm {...props} />
    case "managed":
      return <ManagedSignIn {...props} />
  }
}

function Actions(props: {
  readonly busy: boolean
  readonly submitLabel: string
  readonly form?: string
  onCancel(): void
}) {
  const { t } = useFace()
  return (
    <div className="dshc-actions">
      <Button variant="secondary" onClick={props.onCancel} disabled={props.busy}>
        {t("action.cancel")}
      </Button>
      <Button variant="primary" type="submit" form={props.form} disabled={props.busy}>
        {props.submitLabel}
      </Button>
    </div>
  )
}

function OAuthClientForm(props: SignInPanelProps) {
  const face = useFace()
  const { t } = face
  const { provider } = props
  const method = provider.method.kind === "oauth" ? provider.method : undefined
  const [clientId, setClientId] = useState(method?.client.clientId ?? "")
  const [secret, setSecret] = useState("")
  const attempt = useAttempt()
  const id = useId()
  if (method === undefined) return null
  const callback = `${window.location.origin}${method.callbackPath}`
  const save = async (event: FormEvent) => {
    event.preventDefault()
    await attempt.run(() =>
      face.client.accountActions.configureClient(provider.id, {
        clientId: clientId.trim(),
        clientSecret: secret === "" ? { op: "keep" } : { op: "set", value: secret },
      }),
    )
  }
  return (
    <form
      id={id}
      onSubmit={(event) => void save(event)}
      className="dshc-sign-in"
      data-dshc-oauth-client=""
    >
      <NoteRow text={t("signIn.oauthClient", { provider: provider.name })} />
      <BlockRow label={t("signIn.callback")}>
        <Code>{callback}</Code>
      </BlockRow>
      <BlockRow label={t("signIn.clientId")}>
        <TextInput value={clientId} onChange={setClientId} label={t("signIn.clientId")} autoFocus />
      </BlockRow>
      <BlockRow label={t("signIn.clientSecret")}>
        <TextInput value={secret} onChange={setSecret} label={t("signIn.clientSecret")} secret />
      </BlockRow>
      {attempt.error !== null && <NoteRow text={attempt.error} tone="danger" />}
      <Row
        label=""
        trailing={
          <Actions
            busy={attempt.busy || clientId.trim() === ""}
            submitLabel={t("action.save")}
            form={id}
            onCancel={props.onCancel}
          />
        }
      />
    </form>
  )
}

function attemptOf(attempts: readonly ConnectionAttemptView[], attemptId: string | undefined) {
  return attemptId === undefined ? undefined : attempts.find((attempt) => attempt.id === attemptId)
}

function OAuthSignIn(props: SignInPanelProps) {
  const face = useFace()
  const { t } = face
  const accounts = useObservable(face.client.accounts)
  const [attemptId, setAttemptId] = useState<string | undefined>(undefined)
  const [link, setLink] = useState<string | undefined>(undefined)
  const [name, setName] = useState("")
  const nameRule = accountNameRule(props)
  const attempt = useAttempt()
  const current = attemptOf(accounts.status === "ready" ? accounts.value.attempts : [], attemptId)
  const state = current?.state
  useEffect(() => {
    if (state?.kind === "connected") props.onDone(state.connectionId)
  }, [state, props.onDone])
  const start = async () => {
    const opened = window.open("about:blank", "_blank")
    const authorization = await attempt.run(() =>
      face.client.accountActions.authorize({
        provider: props.provider.id,
        services: props.services,
        ...labelOf(name),
        ...(props.connectionId === undefined ? {} : { connectionId: props.connectionId }),
      }),
    )
    if (authorization === undefined) {
      opened?.close()
      return
    }
    setAttemptId(authorization.attemptId)
    if (opened === null) setLink(authorization.url)
    else opened.location.href = authorization.url
  }
  const waiting = state?.kind === "waiting" || state?.kind === "exchanging"
  return (
    <Group marks={{ "data-dshc-oauth": props.provider.id }}>
      {state?.kind === "failed" && <NoteRow text={face.text(state.reason)} tone="danger" />}
      {attempt.error !== null && <NoteRow text={attempt.error} tone="danger" />}
      {link !== undefined && (
        <Row
          label={t("signIn.popupBlocked")}
          trailing={
            <a
              className="dshc-ui-button"
              data-variant="row"
              href={link}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("signIn.openPage")}
            </a>
          }
        />
      )}
      <AccountNameField
        rule={nameRule}
        value={name}
        onChange={setName}
        disabled={attempt.busy || waiting}
      />
      <Row
        label={waiting ? t("signIn.waiting") : t("signIn.with", { provider: props.provider.name })}
        trailing={
          <>
            {waiting && <StatusPill tone="busy" label={t("signIn.inProgress")} />}
            <Button variant="secondary" onClick={props.onCancel}>
              {t("action.cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={attempt.busy || waiting || accountNameMissing(nameRule, name)}
              onClick={() => void start()}
            >
              {t("signIn.start")}
            </Button>
          </>
        }
      />
    </Group>
  )
}

function fieldsOf(provider: ConnectionProviderView): readonly CredentialField[] {
  const { method } = provider
  return method.kind === "credential" || method.kind === "secret" ? method.fields : []
}

function KeyForm(props: SignInPanelProps) {
  const face = useFace()
  const { t } = face
  const { provider } = props
  const fields = fieldsOf(provider)
  const rule = provider.method.kind === "credential" ? provider.method.server : undefined
  const [server, setServer] = useState(rule?.kind === "asked" ? (rule.default ?? "") : "")
  const [values, setValues] = useState<Readonly<Record<string, string>>>({})
  const [name, setName] = useState("")
  const nameRule = accountNameRule(props)
  const [plain, setPlain] = useState(false)
  const attempt = useAttempt()
  const [refused, setRefused] = useState<string | null>(null)
  const id = useId()
  const again = props.connectionId !== undefined
  const missing =
    fields.some((field) => credentialFieldRequired(field) && (values[field.key] ?? "") === "") ||
    (rule?.kind === "asked" && !again && server.trim() === "") ||
    accountNameMissing(nameRule, name)
  const plainServer = rule?.kind === "asked" && server.trim().toLowerCase().startsWith("http://")
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setRefused(null)
    const shared = {
      provider: provider.id,
      values,
      ...(plain && plainServer ? { plainHttp: true as const } : {}),
      ...labelOf(name),
    }
    const result = await attempt.run(() =>
      face.client.accountActions.connectCredential(
        props.connectionId === undefined
          ? {
              ...shared,
              services: props.services,
              ...(rule?.kind === "asked" ? { server: server.trim() } : {}),
            }
          : { ...shared, connectionId: props.connectionId },
      ),
    )
    if (result === undefined) return
    if (result.connected) props.onDone(result.view.id)
    else setRefused(face.text(result.reason))
  }
  return (
    <form
      id={id}
      className="dshc-sign-in"
      onSubmit={(event) => void submit(event)}
      data-dshc-key-form={provider.id}
    >
      {rule?.kind === "asked" && !again && (
        <BlockRow
          label={face.text(rule.label)}
          {...(rule.help === undefined ? {} : { meta: face.text(rule.help) })}
        >
          <TextInput
            value={server}
            onChange={setServer}
            label={face.text(rule.label)}
            placeholder={rule.example}
            autoFocus
          />
        </BlockRow>
      )}
      {rule?.kind === "fixed" && (
        <Row label={t("signIn.server")} trailing={<Code>{rule.url}</Code>} />
      )}
      {fields.map((field) => (
        <BlockRow
          key={field.key}
          label={face.text(field.label)}
          {...(field.help === undefined ? {} : { meta: face.text(field.help) })}
        >
          <TextInput
            value={values[field.key] ?? ""}
            onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
            label={face.text(field.label)}
            secret={field.kind === "secret"}
            maxLength={field.maxLength}
          />
        </BlockRow>
      ))}
      <AccountNameField rule={nameRule} value={name} onChange={setName} />
      {plainServer && (
        <Row
          label={t("signIn.plainHttp")}
          metaTone="warning"
          meta={t("signIn.plainHttpHelp")}
          trailing={
            <input
              type="checkbox"
              checked={plain}
              aria-label={t("signIn.plainHttp")}
              onChange={(event) => setPlain(event.currentTarget.checked)}
            />
          }
        />
      )}
      {(refused ?? attempt.error) !== null && (
        <NoteRow text={refused ?? attempt.error ?? ""} tone="danger" />
      )}
      <Row
        label=""
        trailing={
          <Actions
            busy={attempt.busy || missing || (plainServer && !plain)}
            submitLabel={t("signIn.connect")}
            form={id}
            onCancel={props.onCancel}
          />
        }
      />
    </form>
  )
}

function ManagedSignIn(props: SignInPanelProps) {
  const face = useFace()
  const { t } = face
  const { provider } = props
  const [attemptId, setAttemptId] = useState<string | undefined>(undefined)
  const attempt = useAttempt()
  const readiness = provider.method.kind === "managed" ? provider.method.readiness : undefined
  if (attemptId !== undefined) {
    return (
      <ManagedAttempt {...props} attemptId={attemptId} onRestart={() => setAttemptId(undefined)} />
    )
  }
  const begin = async () => {
    const started = await attempt.run(() => face.client.accountActions.begin(startOf(props)))
    if (started !== undefined) setAttemptId(started.id)
  }
  return (
    <Group marks={{ "data-dshc-managed": provider.id }}>
      {readiness?.state === "preparing" && (
        <Row
          label={t("signIn.preparing", { provider: provider.name })}
          trailing={<StatusPill tone="busy" label={readiness.step ?? t("readiness.preparing")} />}
        />
      )}
      {readiness?.state === "failed" && (
        <NoteRow text={providerFailureText(t, readiness.code)} tone="danger" />
      )}
      {attempt.error !== null && <NoteRow text={attempt.error} tone="danger" />}
      <Row
        label={t("signIn.with", { provider: provider.name })}
        trailing={
          <>
            <Button variant="secondary" onClick={props.onCancel}>
              {t("action.cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={attempt.busy || readiness?.state !== "ready"}
              onClick={() => void begin()}
            >
              {t("signIn.start")}
            </Button>
          </>
        }
      />
    </Group>
  )
}

function ManagedAttempt(
  props: SignInPanelProps & { readonly attemptId: string; onRestart(): void },
) {
  const face = useFace()
  const { t } = face
  const state = useObservable(face.client.attempt(props.attemptId))
  const detail: ConnectionAttemptDetail | undefined =
    state.status === "ready" ? state.value : undefined
  const attemptState = detail?.attempt.state
  useEffect(() => {
    if (attemptState?.kind === "connected") props.onDone(attemptState.connectionId)
  }, [attemptState, props.onDone])
  const actions = face.client.accountActions
  const owner: AccountSignInProps = useMemo(
    () => ({
      provider: props.provider,
      attempt: detail,
      ui: face.ui,
      text: face.text,
      begin: async () => props.onRestart(),
      submit: async (stepId, values) => {
        await actions.submit(props.attemptId, stepId, values)
      },
      cancel: async () => {
        await actions.cancel(props.attemptId)
        props.onCancel()
      },
    }),
    [props.provider, detail, face, actions, props.attemptId, props.onRestart, props.onCancel],
  )
  const fallback =
    detail === undefined ? (
      <Group>
        <Row label={t("page.loading")} />
      </Group>
    ) : (
      <ManagedSteps detail={detail} owner={owner} />
    )
  return (
    <SlotSeat
      seats={face.seats}
      slot={ACCOUNT_SIGN_IN_SLOT}
      entryKey={props.provider.id}
      owner={owner}
      fallback={fallback}
    />
  )
}

export function ManagedSteps(props: {
  readonly detail: ConnectionAttemptDetail
  readonly owner: AccountSignInProps
}) {
  const face = useFace()
  const { t } = face
  const { detail, owner } = props
  if (!detail.live) {
    const { state } = detail.attempt
    return (
      <Group>
        {state.kind === "failed" && <NoteRow text={face.text(state.reason)} tone="danger" />}
        <Row
          label={state.kind === "connected" ? t("signIn.connected") : t("signIn.ended")}
          trailing={
            <Button variant="secondary" onClick={() => void owner.begin({ services: [] })}>
              {t("signIn.again")}
            </Button>
          }
        />
      </Group>
    )
  }
  return (
    <ManagedStep
      step={detail.step}
      owner={owner}
      problem={detail.problem === undefined ? undefined : face.text(detail.problem)}
      busy={detail.attempt.state.kind === "submitting"}
    />
  )
}

function ManagedStep(props: {
  readonly step: ManagedSignInStep
  readonly owner: AccountSignInProps
  readonly problem: string | undefined
  readonly busy: boolean
}) {
  const face = useFace()
  const { t } = face
  const { step, owner } = props
  const [values, setValues] = useState<Readonly<Record<string, string>>>(() =>
    step.kind === "form"
      ? Object.fromEntries(
          step.fields.map((field) => [field.key, "value" in field ? (field.value ?? "") : ""]),
        )
      : {},
  )
  const attempt = useAttempt()
  const id = useId()
  if (step.kind === "open-url") {
    return (
      <Group>
        <Row
          label={t("signIn.openUrl")}
          trailing={
            <a
              className="dshc-ui-button"
              data-variant="row"
              href={step.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("signIn.openPage")}
            </a>
          }
        />
        <Row
          label=""
          trailing={
            <>
              <Button variant="secondary" onClick={() => void owner.cancel()}>
                {t("action.cancel")}
              </Button>
              <Button
                variant="primary"
                onClick={() => void attempt.run(() => owner.submit(step.id, {}))}
              >
                {t("signIn.continue")}
              </Button>
            </>
          }
        />
      </Group>
    )
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    await attempt.run(() => owner.submit(step.id, values))
  }
  return (
    <form id={id} className="dshc-sign-in" onSubmit={(event) => void submit(event)}>
      {step.fields.map((field, index) => (
        <BlockRow key={field.key} label={t(`signIn.field.${field.kind}`)}>
          <TextInput
            value={values[field.key] ?? ""}
            onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
            label={field.key}
            type={field.kind === "email" ? "email" : field.kind === "text" ? "text" : "password"}
            autoComplete={field.kind === "code" ? "one-time-code" : "off"}
            {...(field.kind === "code" ? { inputMode: "numeric" as const } : {})}
            autoFocus={index === 0}
          />
        </BlockRow>
      ))}
      {(props.problem ?? attempt.error) !== undefined &&
        (props.problem ?? attempt.error) !== null && (
          <NoteRow text={props.problem ?? attempt.error ?? ""} tone="danger" />
        )}
      <Row
        label=""
        trailing={
          <Actions
            busy={attempt.busy || props.busy}
            submitLabel={t("signIn.continue")}
            form={id}
            onCancel={() => void owner.cancel()}
          />
        }
      />
    </form>
  )
}
