import { useState } from "react"
import type { TargetRef } from "../../contract"
import { AccountsPage } from "../accounts/AccountsPage"
import type { SettingsSectionOwnerProps } from "../dsh"
import { activeFace, FaceContext, type HubFace, useFace } from "../face"
import { useObservable } from "../hooks"
import { IconFolder } from "../icons"
import { EmptyState, ErrorText, Group, Row, Segmented, Select } from "../ui"
import { TargetPage } from "./TargetPage"
import { WORKSPACE_KIND } from "./texts"

type Tab = "global" | "workspace" | "accounts"

export interface ConnectorsSettingsFace {
  readonly face: HubFace
}

export function ConnectorsSettings(props: SettingsSectionOwnerProps & ConnectorsSettingsFace) {
  return (
    <FaceContext.Provider value={props.face}>
      <SettingsBody />
    </FaceContext.Provider>
  )
}

function SettingsBody() {
  const face = useFace()
  const { t } = face
  const [tab, setTab] = useState<Tab>("global")
  return (
    <div className="dshc-settings" data-dshc-settings={tab}>
      <div className="dshc-tabs">
        <Segmented<Tab>
          value={tab}
          label={t("settings.tabs")}
          choices={[
            { value: "global", label: t("scope.allWorkspaces") },
            { value: "workspace", label: t("tabs.workspace") },
            { value: "accounts", label: t("tabs.accounts") },
          ]}
          onChange={setTab}
          marks={{ "data-dshc-tabs": "" }}
        />
      </div>
      {tab === "global" && <TargetPage subject={{ kind: "global", targetKind: WORKSPACE_KIND }} />}
      {tab === "workspace" && <WorkspaceTab />}
      {tab === "accounts" && <AccountsPage />}
    </div>
  )
}

function WorkspaceTab() {
  const face = useFace()
  const { t } = face
  const overview = useObservable(face.client.overview)
  const [picked, setPicked] = useState<string | undefined>(undefined)
  if (overview.status === "loading") {
    return (
      <Group>
        <Row label={t("page.loading")} />
      </Group>
    )
  }
  if (overview.status === "failed")
    return <ErrorText>{t("page.unavailable", { message: overview.message })}</ErrorText>
  const workspaces = overview.value.targets.filter((target) => target.kind === WORKSPACE_KIND)
  const current = workspaces.find((target) => target.id === picked) ?? workspaces[0]
  if (current === undefined) {
    return (
      <EmptyState
        icon={<IconFolder size={28} />}
        title={t("workspace.none")}
        detail={<span>{t("workspace.noneDetail")}</span>}
      />
    )
  }
  return (
    <>
      <Group>
        <Row
          label={t("workspace.pick")}
          trailing={
            <Select
              value={current.id}
              choices={workspaces.map((workspace) => ({
                value: workspace.id,
                label: workspace.title,
              }))}
              label={t("workspace.pick")}
              onChange={setPicked}
              marks={{ "data-dshc-workspace-picker": "" }}
            />
          }
        />
      </Group>
      <div className="dshc-tab-body">
        <TargetPage
          key={current.id}
          subject={{ kind: "target", target: { kind: WORKSPACE_KIND, id: current.id } }}
        />
      </div>
    </>
  )
}

export interface ConnectorTargetPageProps {
  readonly target: TargetRef
}

export function ConnectorTargetPage({ target }: ConnectorTargetPageProps) {
  const face = useObservable(activeFace)
  if (face === undefined) {
    return (
      <p className="dshc-ui-error" role="alert">
        The connector platform is not running in this page.
      </p>
    )
  }
  return (
    <FaceContext.Provider value={face}>
      <TargetPage
        key={`${target.kind}/${target.id}`}
        subject={{ kind: "target", target: { kind: target.kind, id: target.id } }}
      />
    </FaceContext.Provider>
  )
}
