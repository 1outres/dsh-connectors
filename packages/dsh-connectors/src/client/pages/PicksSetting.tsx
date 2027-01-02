import { type ReactNode, useId, useState } from "react"
import type { PicksSettingField, SettingChoice, SettingPicks } from "../../contract"
import type { EntryEdit, EntryView, PageSubject } from "../../shared/hub-views"
import { useFace } from "../face"
import { IconAlert, IconClose, IconSearch } from "../icons"
import {
  choiceSections,
  type PickRow,
  pickRows,
  sharedNames,
  typedPick,
  withoutPicks,
  withPickLevel,
  withPicks,
} from "../models/picks"
import { AddRow, BlockRow, Button, NoteRow, Row, Segmented, Select } from "../ui"
import { type ChoicesState, usePicksDraft, useSettingChoices } from "./use-picks"

export interface PicksSettingProps {
  readonly subject: PageSubject
  readonly entry: EntryView
  readonly field: PicksSettingField
  readonly stored: SettingPicks
  readonly reset: ReactNode
  edit(edit: EntryEdit): Promise<boolean>
}

export function PicksSetting(props: PicksSettingProps) {
  const face = useFace()
  const { t } = face
  const { field, entry, subject } = props
  const draft = usePicksDraft(props.stored, (value) =>
    props.edit({ kind: "setting", key: field.key, value }),
  )
  const [adding, setAdding] = useState(false)
  const { value, change } = draft
  const limited = value.mode === "picked"
  const feed = useSettingChoices({
    subject,
    entryId: entry.id,
    settingKey: field.key,
    accounts: entry.values.accounts,
    wanted: limited,
  })
  const label = face.text(field.label)
  return (
    <>
      <BlockRow
        label={label}
        {...(field.description === undefined ? {} : { detail: face.text(field.description) })}
        marks={{ "data-dshc-setting": field.key }}
        trailing={props.reset}
      >
        <div>
          <Segmented
            value={value.mode}
            label={label}
            choices={[
              { value: "all", label: face.text(field.texts.all) },
              { value: "picked", label: face.text(field.texts.picked) },
            ]}
            onChange={(mode) => change({ ...value, mode })}
          />
        </div>
      </BlockRow>
      {limited ? (
        <>
          <PickedList field={field} value={value} state={feed.state} onChange={change} />
          {adding ? (
            <PicksPanel
              field={field}
              value={value}
              state={feed.state}
              onChange={change}
              onLoad={feed.load}
              onClose={() => setAdding(false)}
            />
          ) : (
            <AddRow
              label={face.text(field.texts.add)}
              onAdd={() => setAdding(true)}
              marks={{ "data-dshc-picks-add": field.key }}
            />
          )}
        </>
      ) : (
        <Row
          label={t("picks.level")}
          density="compact"
          trailing={
            <LevelSelect
              field={field}
              value={value.level}
              label={t("picks.level")}
              onChange={(level) => change({ ...value, level })}
            />
          }
        />
      )}
    </>
  )
}

function LevelSelect(props: {
  readonly field: PicksSettingField
  readonly value: string
  readonly label: string
  onChange(level: string): void
}) {
  const face = useFace()
  return (
    <Select
      value={props.value}
      label={props.label}
      choices={props.field.levels.map((level) => ({
        value: level.value,
        label: face.text(level.label),
      }))}
      onChange={props.onChange}
    />
  )
}

export interface PickedListProps {
  readonly field: PicksSettingField
  readonly value: SettingPicks
  readonly state: ChoicesState
  onChange(value: SettingPicks): void
}

export function PickedList(props: PickedListProps) {
  const face = useFace()
  const { t } = face
  const { field, value, state } = props
  const rows = pickRows(value, state.status === "ready" ? state.accounts : undefined)
  if (rows.length === 0) {
    return (
      <NoteRow
        text={face.text(field.texts.none)}
        tone="warning"
        marks={{ "data-dshc-picks-none": "" }}
      />
    )
  }
  const meta = (row: PickRow): string =>
    row.missing
      ? face.text(field.texts.missing)
      : [row.place, row.detail, row.warning]
          .flatMap((part) => (part === undefined ? [] : [face.text(part)]))
          .join(" · ")
  return (
    <div className="dshc-picks" data-dshc-picks={field.key}>
      <p className="dshc-picks-count">{t("picks.count", { count: rows.length })}</p>
      <ul className="dshc-picks-list">
        {rows.map((row) => {
          const note = meta(row)
          return (
            <li key={row.id}>
              <Row
                label={row.name}
                density="compact"
                description={row.id}
                {...(note === "" ? {} : { meta: note })}
                {...(row.missing || row.warning !== undefined ? { metaTone: "warning" } : {})}
                marks={{ "data-dshc-pick": row.id }}
                trailing={
                  <>
                    <LevelSelect
                      field={field}
                      value={row.level}
                      label={t("picks.levelOf", { name: row.name })}
                      onChange={(level) => props.onChange(withPickLevel(value, row.id, level))}
                    />
                    <Button
                      variant="icon"
                      label={t("picks.remove", { name: row.name })}
                      onClick={() => props.onChange(withoutPicks(value, [row.id]))}
                    >
                      <IconClose size={14} />
                    </Button>
                  </>
                }
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export interface PicksPanelProps extends PickedListProps {
  onLoad(): void
  onClose(): void
  readonly query?: string
}

export function PicksPanel(props: PicksPanelProps) {
  const face = useFace()
  const { t } = face
  const { field, value, state, onChange } = props
  const [query, setQuery] = useState(props.query ?? "")
  const accounts = state.status === "ready" ? state.accounts : []
  const { sections, hidden } = choiceSections(accounts, query)
  const typed = typedPick(field, value, accounts, query)
  const picked = new Set(value.picks.map((pick) => pick.id))
  const full = value.picks.length >= field.maxPicks
  const search = face.text(field.texts.search)
  const shared = sharedNames(sections.flatMap((section) => section.choices))
  return (
    <div className="dshc-picks-panel" data-dshc-picks-panel={field.key}>
      <div className="dshc-picks-search">
        <IconSearch size={14} />
        <input
          type="text"
          className="dshc-ui-popover-input"
          aria-label={search}
          placeholder={search}
          value={query}
          data-dshc-autofocus=""
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <Button variant="row" onClick={props.onClose} marks={{ "data-dshc-picks-done": "" }}>
          {t("picks.done")}
        </Button>
      </div>
      {state.status === "failed" && <LoadProblem text={state.message} onLoad={props.onLoad} />}
      {accounts.map((account) =>
        account.ok ? null : (
          <LoadProblem
            key={account.connectionId}
            text={t("picks.failed", {
              account: account.label,
              problem: face.text(account.problem),
            })}
            onLoad={props.onLoad}
          />
        ),
      )}
      {full && <NoteRow text={t("picks.full", { max: field.maxPicks })} tone="warning" />}
      {typed !== undefined && !full && (
        <NoteRow
          text={typed}
          trailing={
            <Button
              variant="row"
              onClick={() => {
                onChange(withPicks(field, value, [{ id: typed }]))
                setQuery("")
              }}
              marks={{ "data-dshc-picks-typed": "" }}
            >
              {t("picks.addId")}
            </Button>
          }
        />
      )}
      <div className="dshc-picks-choices">
        {(state.status === "idle" || state.status === "loading") && (
          <p className="dshc-picks-note" role="status">
            {t("picks.loading")}
          </p>
        )}
        {accounts.some((account) => account.ok) && sections.length === 0 && typed === undefined && (
          <p className="dshc-picks-note">{t("picks.noMatch")}</p>
        )}
        {sections.map((section) => (
          <ChoiceGroup
            key={section.key}
            label={section.label === undefined ? undefined : face.text(section.label)}
            choices={section.choices}
            picked={picked}
            shared={shared}
            full={full}
            onAdd={(choices) => onChange(withPicks(field, value, choices))}
            onRemove={(ids) => onChange(withoutPicks(value, ids))}
          />
        ))}
        {hidden > 0 && <p className="dshc-picks-note">{t("picks.hidden", { count: hidden })}</p>}
      </div>
    </div>
  )
}

function LoadProblem(props: { readonly text: string; onLoad(): void }) {
  const { t } = useFace()
  return (
    <NoteRow
      text={props.text}
      tone="danger"
      trailing={
        <Button variant="row" onClick={props.onLoad}>
          {t("picks.again")}
        </Button>
      }
    />
  )
}

function ChoiceGroup(props: {
  readonly label: string | undefined
  readonly choices: readonly SettingChoice[]
  readonly picked: ReadonlySet<string>
  readonly shared: ReadonlySet<string>
  readonly full: boolean
  onAdd(choices: readonly SettingChoice[]): void
  onRemove(ids: readonly string[]): void
}) {
  const { t } = useFace()
  const id = useId()
  const { label, choices, picked } = props
  const usable = choices.filter((choice) => choice.warning === undefined)
  const every = usable.length > 0 && usable.every((choice) => picked.has(choice.id))
  return (
    <section aria-labelledby={label === undefined ? undefined : id}>
      {label !== undefined && (
        <div className="dshc-picks-group">
          <span id={id} className="dshc-picks-group-label">
            {label}
          </span>
          {usable.length > 1 && (
            <Button
              variant="row"
              disabled={!every && props.full}
              onClick={() =>
                every ? props.onRemove(usable.map((choice) => choice.id)) : props.onAdd(usable)
              }
            >
              {every ? t("picks.clearGroup") : t("picks.pickGroup")}
            </Button>
          )}
        </div>
      )}
      {choices.map((choice) => (
        <ChoiceRow
          key={choice.id}
          choice={choice}
          idShown={props.shared.has(choice.name)}
          checked={picked.has(choice.id)}
          disabled={props.full && !picked.has(choice.id)}
          onChange={(checked) => (checked ? props.onAdd([choice]) : props.onRemove([choice.id]))}
        />
      ))}
    </section>
  )
}

function ChoiceRow(props: {
  readonly choice: SettingChoice
  readonly idShown: boolean
  readonly checked: boolean
  readonly disabled: boolean
  onChange(checked: boolean): void
}) {
  const face = useFace()
  const { choice } = props
  return (
    <label className="dshc-picks-choice" title={choice.id} data-dshc-choice={choice.id}>
      <input
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
      <span className="dshc-picks-choice-text">
        <span className="dshc-picks-choice-name">{choice.name}</span>
        {props.idShown && <span className="dshc-picks-choice-id">{choice.id}</span>}
        {choice.warning !== undefined && (
          <span className="dshc-picks-choice-warning">
            <IconAlert size={12} />
            {face.text(choice.warning)}
          </span>
        )}
      </span>
      {choice.detail !== undefined && (
        <span className="dshc-picks-choice-detail">{face.text(choice.detail)}</span>
      )}
    </label>
  )
}
