import { useState } from "react"
import { PERMISSIONS, type Permission } from "../../contract"
import type { EntryEdit, EntryView, PageSubject } from "../../shared/hub-views"
import { useFace } from "../face"
import { IconRefresh } from "../icons"
import {
  accountChoiceKey,
  type PermissionChoiceKey,
  type PermissionChoicesState,
  permissionServerValues,
  shownAccountPermission,
  shownToolPermission,
  toolChoiceKey,
} from "../models/permission-choices"
import { permissionRows, type ToolPermissionRows } from "../models/tools"
import { Button, Group, NoteRow, Row, Segmented, Tag } from "../ui"
import { useConnections } from "./EntryRow"
import { usePermissionChoices } from "./use-permission-choices"

export interface ToolsGroupProps {
  readonly subject: PageSubject
  readonly entry: EntryView
  readonly error: string | null
  edit(edit: EntryEdit): Promise<boolean>
}

export function ToolsGroup(props: ToolsGroupProps) {
  const connections = useConnections() ?? []
  const tools = permissionRows(props.subject, props.entry, connections)
  const values = permissionServerValues(props.entry, tools)
  const choices = usePermissionChoices({ page: props.entry, values })
  if (tools.length === 0) return null
  return (
    <ToolsGroupView
      error={props.error}
      tools={tools}
      state={choices.state}
      edit={props.edit}
      choose={choices.choose}
      reset={choices.reset}
    />
  )
}

export interface ToolsGroupViewProps {
  readonly error: string | null
  readonly tools: readonly ToolPermissionRows[]
  readonly state: PermissionChoicesState
  edit(edit: EntryEdit): Promise<boolean>
  choose(
    key: PermissionChoiceKey,
    permission: Permission,
    save: () => Promise<boolean>,
  ): Promise<void>
  reset(key: PermissionChoiceKey): void
}

export function ToolsGroupView(props: ToolsGroupViewProps) {
  const { t } = useFace()
  return (
    <Group
      title={t("tools.title", { count: props.tools.length })}
      marks={{ "data-dshc-tools": "" }}
    >
      {props.error !== null && <NoteRow text={props.error} tone="danger" />}
      {props.tools.map((tool) => (
        <ToolLine key={tool.row.tool.name} {...props} tool={tool} />
      ))}
    </Group>
  )
}

function usePermissionLabels() {
  const { t } = useFace()
  return PERMISSIONS.map((permission) => ({
    value: permission,
    label: t(`permission.${permission}`),
  }))
}

function ToolLine(props: ToolsGroupViewProps & { readonly tool: ToolPermissionRows }) {
  const face = useFace()
  const { t } = face
  const { row, accounts } = props.tool
  const choices = usePermissionLabels()
  const [open, setOpen] = useState(accounts.some((account) => account.changed))
  const toolKey = toolChoiceKey(row.tool.name)
  const shown = shownToolPermission(props.state, row.tool.name, row.effective)
  const pick = (permission: Permission) =>
    void props.choose(toolKey, permission, () =>
      props.edit({ kind: "permission", tool: row.tool.name, permission }),
    )
  return (
    <>
      <Row
        label={row.tool.name}
        description={row.tool.description}
        meta={row.tool.description}
        density="compact"
        marks={{ "data-dshc-tool": row.tool.toolName, "data-effective": shown }}
        trailing={
          <>
            {row.changed && (
              <>
                <Tag>{t("tools.changed")}</Tag>
                <Button
                  variant="icon"
                  label={t("tools.reset", { permission: t(`permission.${row.tool.permission}`) })}
                  onClick={() => {
                    props.reset(toolKey)
                    void props.edit({ kind: "permission-reset", tool: row.tool.name })
                  }}
                  marks={{ "data-dshc-tool-reset": row.tool.toolName }}
                >
                  <IconRefresh size={14} />
                </Button>
              </>
            )}
            {accounts.length > 1 && (
              <Button variant="row" expanded={open} onClick={() => setOpen(!open)}>
                {t("tools.perAccount")}
              </Button>
            )}
            <Segmented
              value={shown}
              choices={choices.map((choice) =>
                choice.value === row.tool.permission
                  ? { ...choice, title: t("permission.default") }
                  : choice,
              )}
              label={row.tool.name}
              onChange={pick}
            />
          </>
        }
      />
      {open &&
        accounts.map((account) => {
          const accountKey = accountChoiceKey(row.tool.name, account.connectionId)
          const exception = account.changed ? account.effective : undefined
          const shownAccount = shownAccountPermission(
            props.state,
            row.tool.name,
            account.connectionId,
            exception,
            row.effective,
          )
          return (
            <Row
              key={account.connectionId}
              label={account.name}
              density="compact"
              marks={{
                "data-dshc-tool-account": `${row.tool.toolName}:${account.connectionId}`,
                "data-effective": shownAccount,
              }}
              leading={<span className="dshc-indent" aria-hidden="true" />}
              trailing={
                <>
                  {account.changed && (
                    <Button
                      variant="icon"
                      label={t("tools.resetAccount")}
                      onClick={() => {
                        props.reset(accountKey)
                        void props.edit({
                          kind: "permission-reset",
                          tool: row.tool.name,
                          account: account.connectionId,
                        })
                      }}
                    >
                      <IconRefresh size={14} />
                    </Button>
                  )}
                  <Segmented
                    value={shownAccount}
                    choices={choices}
                    label={`${row.tool.name} · ${account.name}`}
                    onChange={(permission) =>
                      void props.choose(accountKey, permission, () =>
                        props.edit({
                          kind: "permission",
                          tool: row.tool.name,
                          account: account.connectionId,
                          permission,
                        }),
                      )
                    }
                  />
                </>
              }
            />
          )
        })}
    </>
  )
}
