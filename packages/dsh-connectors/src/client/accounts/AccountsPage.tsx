import { useState } from "react"
import type { ConnectionProviderView, ConnectionsSnapshot, ConnectionView } from "../../contract"
import { ActiveFace } from "../ActiveFace"
import { useFace } from "../face"
import { useObservable } from "../hooks"
import { IconKey } from "../icons"
import { useAttempt } from "../pages/use-action"
import {
  AddRow,
  Button,
  EmptyState,
  ErrorText,
  Group,
  NoteRow,
  PageTitle,
  Row,
  RowMenu,
  StatusPill,
  Tag,
  TextFieldRow,
} from "../ui"
import { SignInPanel, type SignInTarget } from "./SignInPanel"
import { statusShown } from "./status"

export function AccountsPage() {
  const face = useFace()
  const { t } = face
  const state = useObservable(face.client.accounts)
  if (state.status === "loading") {
    return (
      <Group>
        <Row label={t("page.loading")} />
      </Group>
    )
  }
  if (state.status === "failed")
    return <ErrorText>{t("page.unavailable", { message: state.message })}</ErrorText>
  const snapshot = state.value
  return (
    <div className="dshc-page" data-dshc-accounts-page="">
      <PageTitle>{t("accounts.pageTitle")}</PageTitle>
      {snapshot.providers.length === 0 ? (
        <EmptyState
          icon={<IconKey size={28} />}
          title={t("accounts.noProviders")}
          detail={<span>{t("accounts.noProvidersDetail")}</span>}
        />
      ) : (
        snapshot.providers.map((provider) => (
          <ProviderGroup key={provider.id} provider={provider} snapshot={snapshot} />
        ))
      )}
      <Removals snapshot={snapshot} />
    </div>
  )
}

export function ConnectorAccountsPage() {
  return (
    <ActiveFace>
      <AccountsPage />
    </ActiveFace>
  )
}

function servicesOf(provider: ConnectionProviderView): string[] {
  return provider.services.map((service) => service.connectorId)
}

function ProviderGroup(props: {
  readonly provider: ConnectionProviderView
  readonly snapshot: ConnectionsSnapshot
}) {
  const face = useFace()
  const { t } = face
  const { provider, snapshot } = props
  const [signIn, setSignIn] = useState<SignInTarget | undefined>(undefined)
  const forgetClient = useAttempt()
  const connections = snapshot.connections.filter(
    (connection) => connection.provider === provider.id,
  )
  const services = servicesOf(provider)
  const client = provider.method.kind === "oauth" ? provider.method.client : undefined
  return (
    <Group
      title={provider.name}
      tag={provider.development ? <Tag>{t("accounts.development")}</Tag> : undefined}
      marks={{ "data-dshc-provider": provider.id }}
    >
      {provider.services.length > 0 && (
        <NoteRow
          text={t("accounts.usedBy", {
            connectors: provider.services.map((service) => service.name).join(", "),
          })}
        />
      )}
      {connections.map((connection) => (
        <ConnectionRow
          key={connection.id}
          connection={connection}
          onSignInAgain={() => setSignIn({ provider, services, connectionId: connection.id })}
        />
      ))}
      {client?.kind === "registered" && client.configured && (
        <>
          <Row
            label={t("accounts.registeredClient")}
            meta={t("accounts.forgetClientHelp")}
            trailing={
              <Button
                variant="row"
                disabled={forgetClient.busy}
                onClick={() =>
                  void forgetClient.run(() => face.client.accountActions.forgetClient(provider.id))
                }
                marks={{ "data-dshc-account-forget-client": "" }}
              >
                {forgetClient.busy ? t("accounts.forgettingClient") : t("accounts.forgetClient")}
              </Button>
            }
          />
          {forgetClient.error !== null && <NoteRow text={forgetClient.error} tone="danger" />}
        </>
      )}
      {signIn === undefined ? (
        services.length > 0 && (
          <AddRow
            label={t("accounts.signIn", { provider: provider.name })}
            onAdd={() => setSignIn({ provider, services })}
          />
        )
      ) : (
        <SignInPanel
          {...signIn}
          onCancel={() => setSignIn(undefined)}
          onDone={() => setSignIn(undefined)}
        />
      )}
    </Group>
  )
}

function ConnectionRow(props: { readonly connection: ConnectionView; onSignInAgain(): void }) {
  const face = useFace()
  const { t } = face
  const { connection } = props
  const [renaming, setRenaming] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const attempt = useAttempt()
  const status = statusShown(t, connection)
  if (renaming) {
    return (
      <TextFieldRow
        label={t("accounts.rename")}
        value={connection.label}
        maxLength={60}
        commit={async (label) => {
          try {
            await face.client.accountActions.rename(connection.id, label)
            setRenaming(false)
            return { ok: true }
          } catch (cause) {
            return { ok: false, message: cause instanceof Error ? cause.message : String(cause) }
          }
        }}
      />
    )
  }
  const remove = async () => {
    const removal = await attempt.run(() => face.client.accountActions.disconnect(connection.id))
    if (removal !== undefined && !removal.revoked)
      setMessage(t("accounts.removedNotRevoked", { reason: removal.reason }))
  }
  const meta =
    attempt.error ??
    message ??
    (connection.statusReason !== undefined
      ? face.text(connection.statusReason)
      : connection.account.email === connection.label
        ? undefined
        : connection.account.email)
  return (
    <Row
      label={connection.label}
      {...(meta === undefined ? {} : { meta })}
      {...(attempt.error !== null
        ? { metaTone: "danger" as const }
        : message !== null
          ? { metaTone: "warning" as const }
          : {})}
      marks={{ "data-dshc-connection": connection.id }}
      trailing={
        <>
          {status !== undefined && <StatusPill tone={status.tone} label={status.label} />}
          <RowMenu
            label={t("accounts.menu", { account: connection.label })}
            disabled={attempt.busy}
            items={[
              { id: "rename", label: t("accounts.rename"), run: () => setRenaming(true) },
              { id: "again", label: t("accounts.signInAgain"), run: props.onSignInAgain },
              {
                id: "remove",
                label: t("accounts.remove"),
                tone: "danger",
                run: () => void remove(),
              },
            ]}
          />
        </>
      }
    />
  )
}

function Removals(props: { readonly snapshot: ConnectionsSnapshot }) {
  const { t } = useFace()
  if (props.snapshot.removals.length === 0) return null
  return (
    <Group title={t("accounts.removing")}>
      {props.snapshot.removals.map((removal) => (
        <Row
          key={removal.connectionId}
          label={removal.label}
          {...(removal.problem === undefined
            ? {}
            : { meta: removal.problem, metaTone: "warning" as const })}
          trailing={<StatusPill tone="busy" label={t("accounts.removingNow")} />}
        />
      ))}
    </Group>
  )
}
