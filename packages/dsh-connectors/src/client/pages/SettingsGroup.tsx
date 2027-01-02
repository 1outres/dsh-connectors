import type { ConnectorSettingField } from "../../contract"
import type { EntryEdit, EntryView, PageSubject } from "../../shared/hub-views"
import type { SettingIssue } from "../../shared/settings"
import type { Translate } from "../dsh"
import { useFace } from "../face"
import { IconRefresh } from "../icons"
import { settingShown, settingText, typedSetting } from "../models/settings"
import { settingChanged } from "../models/tools"
import { Button, Group, NoteRow, Row, Select, Switch, TextFieldRow } from "../ui"
import { PicksSetting } from "./PicksSetting"
import { failureText } from "./texts"

function issueText(t: Translate, issue: SettingIssue): string {
  switch (issue.kind) {
    case "type":
      return t("settings.issue.type")
    case "choice":
      return t("settings.issue.choice")
    case "range":
      return t("settings.issue.range", { min: issue.min, max: issue.max })
    case "length":
      return t("settings.issue.length", { max: issue.max })
    case "format":
      return t("settings.issue.format")
    case "count":
      return t("settings.issue.count", { max: issue.max })
  }
}

export interface SettingsGroupProps {
  readonly subject: PageSubject
  readonly entry: EntryView
  readonly fields: readonly ConnectorSettingField[]
  readonly error: string | null
  edit(edit: EntryEdit): Promise<boolean>
}

export function SettingsGroup(props: SettingsGroupProps) {
  const { t } = useFace()
  if (props.fields.length === 0) return null
  return (
    <Group title={t("settings.title")} marks={{ "data-dshc-settings": "" }}>
      {props.error !== null && <NoteRow text={props.error} tone="danger" />}
      {props.fields
        .filter((field) => settingShown(field, props.entry.values.settings))
        .map((field) => (
          <SettingRow key={field.key} {...props} field={field} />
        ))}
    </Group>
  )
}

function SettingRow(props: SettingsGroupProps & { readonly field: ConnectorSettingField }) {
  const face = useFace()
  const { t } = face
  const { field, entry, subject } = props
  const label = face.text(field.label)
  const value = entry.values.settings[field.key]
  const changed = settingChanged(subject, entry, field.key)
  const marks = { "data-dshc-setting": field.key }
  const reset = changed ? (
    <Button
      variant="icon"
      label={t("settings.reset")}
      onClick={() => void props.edit({ kind: "setting-reset", key: field.key })}
      marks={{ "data-dshc-setting-reset": field.key }}
    >
      <IconRefresh size={14} />
    </Button>
  ) : undefined
  const description = field.description === undefined ? undefined : face.text(field.description)
  switch (field.kind) {
    case "toggle":
      return (
        <Row
          label={label}
          {...(description === undefined ? {} : { detail: description })}
          marks={marks}
          trailing={
            <>
              {reset}
              <Switch
                checked={value === true}
                label={label}
                onChange={(checked) =>
                  void props.edit({ kind: "setting", key: field.key, value: checked })
                }
              />
            </>
          }
        />
      )
    case "choice":
      return (
        <Row
          label={label}
          {...(description === undefined ? {} : { detail: description })}
          marks={marks}
          trailing={
            <>
              {reset}
              <Select
                value={settingText(value)}
                choices={field.options.map((option) => ({
                  value: option.value,
                  label: face.text(option.label),
                }))}
                label={label}
                onChange={(picked) =>
                  void props.edit({ kind: "setting", key: field.key, value: picked })
                }
              />
            </>
          }
        />
      )
    case "picks":
      return typeof value === "object" ? (
        <PicksSetting
          subject={subject}
          entry={entry}
          field={field}
          stored={value}
          reset={subject.kind === "target" && entry.scope.kind === "global" ? reset : undefined}
          edit={props.edit}
        />
      ) : null
    case "integer":
    case "text":
      return (
        <TextFieldRow
          label={label}
          value={settingText(value)}
          meta={
            field.kind === "integer"
              ? t("settings.range", { min: field.min, max: field.max })
              : description
          }
          {...(field.kind === "text" ? { maxLength: field.maxLength } : {})}
          validate={(text) => {
            const checked = typedSetting(field, text)
            return checked.ok ? null : issueText(t, checked.issue)
          }}
          commit={async (text) => {
            const checked = typedSetting(field, text)
            if (!checked.ok) return { ok: false, message: issueText(t, checked.issue) }
            try {
              const saved = await props.edit({
                kind: "setting",
                key: field.key,
                value: checked.value,
              })
              return saved ? { ok: true } : { ok: false, message: t("settings.notSaved") }
            } catch (cause) {
              return { ok: false, message: failureText(t, cause) }
            }
          }}
          marks={marks}
        />
      )
  }
}
