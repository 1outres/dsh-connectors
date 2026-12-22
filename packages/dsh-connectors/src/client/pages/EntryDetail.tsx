import { useMemo, useState } from "react"
import type { ConnectorJson } from "../../contract"
import type { EntryEdit, EntryView, HubOverview, HubPage } from "../../shared/hub-views"
import { AccountsChooser } from "../accounts/AccountsChooser"
import { ConnectorIcon } from "../ConnectorIcon"
import { useFace } from "../face"
import { entryIcon, entryName, rowStatusOf, switchLocked } from "../models/rows"
import { accountsChanged } from "../models/tools"
import { SlotSeat } from "../seats"
import { ENTRY_SECTION_SLOT, type EntrySectionProps } from "../slot-contract"
import {
  BackRow,
  Button,
  ButtonRow,
  Group,
  NoteRow,
  PageTitle,
  Row,
  StatusPill,
  Switch,
} from "../ui"
import { SettingsGroup } from "./SettingsGroup"
import { ConsentGroup, ReadinessGroup } from "./StatusGroups"
import { ToolsGroup } from "./ToolsGroup"
import { type PageTexts, pageTexts, statusShown, subjectKind } from "./texts"
import { useAction } from "./use-action"

export interface EntryDetailProps {
  readonly page: HubPage
  readonly overview: HubOverview
  readonly entry: EntryView
  onBack(): void
}

export function EntryDetail(props: EntryDetailProps) {
  const face = useFace()
  const { t } = face
  const { page, overview, entry } = props
  const texts = pageTexts(face, overview, page)
  const name = face.text(entryName(entry))
  const switchAction = useAction()
  const accountsAction = useAction()
  const settingsAction = useAction()
  const toolsAction = useAction()
  const editWith =
    (action: ReturnType<typeof useAction>) =>
    (edit: EntryEdit): Promise<boolean> =>
      action.run(() => face.client.entries.editEntry(page.subject, entry.id, edit))
  const kind = subjectKind(page.subject)
  const status = statusShown(t, rowStatusOf(entry))
  const overriddenHere =
    page.subject.kind === "target" && entry.scope.kind === "global" && entry.switch.overridden
  const definition = entry.state.kind === "built" ? entry.state.definition : undefined
  return (
    <div className="dshc-page" data-dshc-entry-detail={entry.id}>
      <BackRow label={texts.pageTitle(page)} onBack={props.onBack} />
      <PageTitle
        trailing={
          <>
            {status !== undefined && <StatusPill tone={status.tone} label={status.label} />}
            <Switch
              checked={entry.switch.on}
              label={t("row.switch", { name })}
              disabled={switchAction.busy || switchLocked(entry)}
              onChange={(on) => void editWith(switchAction)({ kind: "switch", on })}
              marks={{ "data-dshc-switch": "" }}
            />
          </>
        }
      >
        <span className="dshc-title-with-icon">
          <ConnectorIcon icon={entryIcon(entry, overview.sources)} size={18} />
          <span title={definition === undefined ? undefined : face.text(definition.description)}>
            {name}
          </span>
        </span>
      </PageTitle>
      {switchAction.error !== null && <NoteRow text={switchAction.error} tone="danger" />}
      <ScopeNote
        page={page}
        entry={entry}
        texts={texts}
        busy={switchAction.busy}
        overridden={overriddenHere}
        onUseGlobal={() => void editWith(switchAction)({ kind: "switch-reset" })}
      />
      {entry.blocks.length > 0 && (
        <Group marks={{ "data-dshc-blocks": "" }}>
          {entry.blocks.map((block) => (
            <NoteRow
              key={JSON.stringify(block)}
              text={texts.block(block)}
              {...(block.kind === "build-problem" && block.unfinished === true
                ? {}
                : { tone: "warning" as const })}
            />
          ))}
        </Group>
      )}
      <ReadinessGroup page={page} entry={entry} />
      <ConsentGroup entry={entry} />
      {page.subject.kind === "global" && overview.kinds.length > 1 && (
        <Group title={t("detail.initially")} marks={{ "data-dshc-initially": "" }}>
          {overview.kinds
            .filter((other) => other.id !== kind)
            .map((other) => (
              <Row
                key={other.id}
                label={texts.everyPlace(other.id)}
                trailing={
                  <Switch
                    checked={entry.initially[other.id] === true}
                    label={texts.everyPlace(other.id)}
                    disabled={switchAction.busy}
                    onChange={(on) =>
                      void switchAction.run(() =>
                        face.client.entries.editEntry(
                          { kind: "global", targetKind: other.id },
                          entry.id,
                          { kind: "switch", on },
                        ),
                      )
                    }
                  />
                }
              />
            ))}
        </Group>
      )}
      {definition?.accounts !== undefined && entry.connector !== undefined && (
        <AccountsChooser
          rule={definition.accounts}
          connector={entry.connector}
          selected={entry.values.accounts}
          busy={accountsAction.busy}
          error={accountsAction.error}
          onChange={(accounts) => void editWith(accountsAction)({ kind: "accounts", accounts })}
          {...(accountsChanged(page.subject, entry)
            ? { onReset: () => void editWith(accountsAction)({ kind: "accounts-reset" }) }
            : {})}
        />
      )}
      {definition !== undefined && (
        <SettingsGroup
          subject={page.subject}
          entry={entry}
          fields={definition.settings}
          error={settingsAction.error}
          edit={editWith(settingsAction)}
        />
      )}
      <ToolsGroup
        subject={page.subject}
        entry={entry}
        error={toolsAction.error}
        edit={editWith(toolsAction)}
      />
      <EntrySections page={page} entry={entry} />
      <RemoveGroup entry={entry} name={name} onRemoved={props.onBack} />
    </div>
  )
}

function ScopeNote(props: {
  readonly page: HubPage
  readonly entry: EntryView
  readonly texts: PageTexts
  readonly busy: boolean
  readonly overridden: boolean
  onUseGlobal(): void
}) {
  const { t } = useFace()
  const { page, entry, texts } = props
  if (page.subject.kind !== "target") return null
  const kind = page.subject.target.kind
  const where =
    entry.scope.kind === "global"
      ? t("detail.addedFor", { place: texts.everyPlace(kind) })
      : t("detail.addedFor", { place: texts.thisPlace(kind) })
  return (
    <Group marks={{ "data-dshc-scope": entry.scope.kind }}>
      <Row
        label={where}
        density="compact"
        {...(props.overridden
          ? { meta: t("detail.changedHere", { place: texts.thisPlace(kind) }) }
          : {})}
        trailing={
          props.overridden ? (
            <Button
              variant="row"
              disabled={props.busy}
              onClick={props.onUseGlobal}
              marks={{ "data-dshc-use-global": "" }}
            >
              {t("row.useGlobal")}
            </Button>
          ) : undefined
        }
      />
    </Group>
  )
}

function EntrySections(props: { readonly page: HubPage; readonly entry: EntryView }) {
  const face = useFace()
  const { page, entry } = props
  const owner: EntrySectionProps = useMemo(
    () => ({
      subject: page.subject,
      entry,
      ui: face.ui,
      text: face.text,
      setInput: (input: ConnectorJson) => face.client.entries.setInput(entry.id, input),
    }),
    [page.subject, entry, face],
  )
  const keys = [
    entry.source,
    ...(entry.connector === undefined || entry.connector === entry.source ? [] : [entry.connector]),
  ]
  return (
    <>
      {keys.map((key) => (
        <SlotSeat
          key={key}
          seats={face.seats}
          slot={ENTRY_SECTION_SLOT}
          entryKey={key}
          owner={owner}
          fallback={null}
        />
      ))}
    </>
  )
}

function RemoveGroup(props: {
  readonly entry: EntryView
  readonly name: string
  onRemoved(): void
}) {
  const face = useFace()
  const { t } = face
  const [asking, setAsking] = useState(false)
  const action = useAction()
  const remove = async () => {
    const ok = await action.run(() => face.client.entries.removeEntry(props.entry.id))
    if (ok) props.onRemoved()
  }
  return (
    <Group marks={{ "data-dshc-remove": "" }}>
      {action.error !== null && <NoteRow text={action.error} tone="danger" />}
      {asking ? (
        <Row
          label={t("remove.ask", { name: props.name })}
          meta={t(props.entry.scope.kind === "global" ? "remove.whatGlobal" : "remove.whatTarget")}
          metaTone="warning"
          trailing={
            <>
              <Button variant="secondary" onClick={() => setAsking(false)} disabled={action.busy}>
                {t("action.cancel")}
              </Button>
              <Button
                variant="primary"
                tone="danger"
                onClick={() => void remove()}
                disabled={action.busy}
                marks={{ "data-dshc-remove-confirm": "" }}
              >
                {t("remove.confirm")}
              </Button>
            </>
          }
        />
      ) : (
        <ButtonRow
          label={t("remove.label")}
          tone="danger"
          onClick={() => setAsking(true)}
          marks={{ "data-dshc-remove-start": "" }}
        />
      )}
    </Group>
  )
}
