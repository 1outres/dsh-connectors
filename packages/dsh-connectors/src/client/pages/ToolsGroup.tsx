import { useState } from "react"
import { PERMISSIONS, type Permission } from "../../contract"
import type { EntryEdit, EntryView, PageSubject } from "../../shared/hub-views"
import { useFace } from "../face"
import { IconRefresh } from "../icons"
import { accountRows, type ToolRow, toolRows } from "../models/tools"
import { Button, Group, NoteRow, Row, Segmented, Tag } from "../ui"
import { useConnections } from "./EntryRow"

export interface ToolsGroupProps {
  readonly subject: PageSubject
  readonly entry: EntryView
  readonly error: string | null
  edit(edit: EntryEdit): Promise<boolean>
}

export function ToolsGroup(props: ToolsGroupProps) {
  const { t } = useFace()
  const rows = toolRows(props.subject, props.entry)
  if (rows.length === 0) return null
  return (
    <Group title={t("tools.title", { count: rows.length })} marks={{ "data-dshc-tools": "" }}>
      {props.error !== null && <NoteRow text={props.error} tone="danger" />}
      {rows.map((row) => (
        <ToolLine key={row.tool.name} {...props} row={row} />
      ))}
    </Group>
  )
}

function usePermissionChoices() {
  const { t } = useFace()
  return PERMISSIONS.map((permission) => ({
    value: permission,
    label: t(`permission.${permission}`),
  }))
}

function ToolLine(props: ToolsGroupProps & { readonly row: ToolRow }) {
  const face = useFace()
  const { t } = face
  const { row, subject, entry } = props
  const choices = usePermissionChoices()
  const connections = useConnections() ?? []
  const accounts = accountRows(subject, entry, row, connections)
  const [open, setOpen] = useState(accounts.some((account) => account.changed))
  const pick = (permission: Permission) =>
    void props.edit({ kind: "permission", tool: row.tool.name, permission })
  return (
    <>
      <Row
        label={row.tool.name}
        description={row.tool.description}
        meta={row.tool.description}
        density="compact"
        marks={{ "data-dshc-tool": row.tool.toolName, "data-effective": row.effective }}
        trailing={
          <>
            {row.changed && (
              <>
                <Tag>{t("tools.changed")}</Tag>
                <Button
                  variant="icon"
                  label={t("tools.reset", { permission: t(`permission.${row.tool.permission}`) })}
                  onClick={() => void props.edit({ kind: "permission-reset", tool: row.tool.name })}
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
              value={row.effective}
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
        accounts.map((account) => (
          <Row
            key={account.connectionId}
            label={account.name}
            density="compact"
            marks={{ "data-dshc-tool-account": `${row.tool.toolName}:${account.connectionId}` }}
            leading={<span className="dshc-indent" aria-hidden="true" />}
            trailing={
              <>
                {account.changed && (
                  <Button
                    variant="icon"
                    label={t("tools.resetAccount")}
                    onClick={() =>
                      void props.edit({
                        kind: "permission-reset",
                        tool: row.tool.name,
                        account: account.connectionId,
                      })
                    }
                  >
                    <IconRefresh size={14} />
                  </Button>
                )}
                <Segmented
                  value={account.effective}
                  choices={choices}
                  label={`${row.tool.name} · ${account.name}`}
                  onChange={(permission) =>
                    void props.edit({
                      kind: "permission",
                      tool: row.tool.name,
                      account: account.connectionId,
                      permission,
                    })
                  }
                />
              </>
            }
          />
        ))}
    </>
  )
}
