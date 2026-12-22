import { useState } from "react"
import type { ConnectionView, ConnectorAccountRule } from "../../contract"
import { useFace } from "../face"
import { useObservable } from "../hooks"
import { AddRow, Button, Group, NoteRow, Row, StatusPill, Switch } from "../ui"
import { SignInPanel } from "./SignInPanel"
import { statusShown } from "./status"

export interface AccountsChooserProps {
  readonly rule: ConnectorAccountRule
  readonly connector: string
  readonly selected: readonly string[]
  readonly busy: boolean
  readonly error?: string | null
  onChange(selected: readonly string[]): void
  onReset?(): void
}

export function AccountsChooser(props: AccountsChooserProps) {
  const face = useFace()
  const { t } = face
  const accounts = useObservable(face.client.accounts)
  const [signingIn, setSigningIn] = useState(false)
  if (accounts.status !== "ready") {
    return (
      <Group title={t("accounts.title")}>
        <Row
          label={
            accounts.status === "loading"
              ? t("page.loading")
              : t("page.unavailable", { message: accounts.message })
          }
        />
      </Group>
    )
  }
  const provider = accounts.value.providers.find((item) => item.id === props.rule.provider)
  const connections = accounts.value.connections.filter(
    (connection) => connection.provider === props.rule.provider,
  )
  const toggle = (connection: ConnectionView, on: boolean) =>
    props.onChange(
      on
        ? [...props.selected.filter((id) => id !== connection.id), connection.id]
        : props.selected.filter((id) => id !== connection.id),
    )
  return (
    <Group
      title={t("accounts.title")}
      aside={
        props.onReset === undefined ? undefined : (
          <Button
            variant="row"
            disabled={props.busy}
            onClick={props.onReset}
            marks={{ "data-dshc-accounts-reset": "" }}
          >
            {t("accounts.useGlobal")}
          </Button>
        )
      }
      marks={{ "data-dshc-accounts": props.rule.provider }}
    >
      {props.error !== undefined && props.error !== null && (
        <NoteRow text={props.error} tone="danger" />
      )}
      {provider === undefined && (
        <NoteRow
          text={t("accounts.providerMissing", { provider: props.rule.provider })}
          tone="warning"
        />
      )}
      {connections.length === 0 && provider !== undefined && !signingIn && (
        <NoteRow text={t("accounts.none", { provider: provider.name })} />
      )}
      {connections.map((connection) => {
        const status = statusShown(t, connection)
        return (
          <Row
            key={connection.id}
            label={connection.label}
            {...(connection.account.email === undefined ||
            connection.account.email === connection.label
              ? {}
              : { meta: connection.account.email })}
            marks={{ "data-dshc-account": connection.id }}
            trailing={
              <>
                {status !== undefined && <StatusPill tone={status.tone} label={status.label} />}
                <Switch
                  checked={props.selected.includes(connection.id)}
                  label={t("accounts.use", { account: connection.label })}
                  disabled={props.busy}
                  onChange={(on) => toggle(connection, on)}
                />
              </>
            }
          />
        )
      })}
      {provider !== undefined &&
        (signingIn ? (
          <SignInPanel
            provider={provider}
            services={[props.connector]}
            onCancel={() => setSigningIn(false)}
            onDone={(connectionId) => {
              setSigningIn(false)
              if (!props.selected.includes(connectionId))
                props.onChange([...props.selected, connectionId])
            }}
          />
        ) : (
          <AddRow
            label={t("accounts.signIn", { provider: provider.name })}
            onAdd={() => setSigningIn(true)}
          />
        ))}
    </Group>
  )
}
