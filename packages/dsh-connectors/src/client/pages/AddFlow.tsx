import { useMemo, useState } from "react"
import type { ConnectorJson } from "../../contract"
import type { HubOverview, HubPage } from "../../shared/hub-views"
import { AccountsChooser } from "../accounts/AccountsChooser"
import { ConnectorIcon } from "../ConnectorIcon"
import { useFace } from "../face"
import {
  type AddDraft,
  newEntryRequest,
  pageTargetKind,
  type ScopeChoice,
} from "../models/add-flow"
import { SlotSeat } from "../seats"
import { SOURCE_INPUT_SLOT, type SourceInputProps } from "../slot-contract"
import { BackRow, Button, Group, NoteRow, PageTitle, Row, Segmented, Switch } from "../ui"
import { pageTexts } from "./texts"
import { useAction } from "./use-action"

export function AddInput(props: {
  readonly page: HubPage
  readonly overview: HubOverview
  readonly source: string
  onBack(): void
  onChosen(input: ConnectorJson): void
}) {
  const face = useFace()
  const { t } = face
  const { page, overview } = props
  const source = overview.sources.find((item) => item.id === props.source)
  const texts = pageTexts(face, overview, page)
  const owner: SourceInputProps | undefined = useMemo(
    () =>
      source === undefined
        ? undefined
        : {
            subject: page.subject,
            page,
            source,
            ui: face.ui,
            text: face.text,
            choose: props.onChosen,
            cancel: props.onBack,
            explain: texts.block,
          },
    [source, page, face, props.onChosen, props.onBack, texts.block],
  )
  return (
    <div className="dshc-page" data-dshc-add-input={props.source}>
      <BackRow label={texts.pageTitle(page)} onBack={props.onBack} />
      <PageTitle>
        {source === undefined
          ? t("add.title")
          : t("add.titleOf", { source: face.text(source.label) })}
      </PageTitle>
      {owner === undefined ? (
        <NoteRow text={t("add.sourceGone")} tone="warning" />
      ) : (
        <SlotSeat
          seats={face.seats}
          slot={SOURCE_INPUT_SLOT}
          entryKey={props.source}
          owner={owner}
          fallback={<NoteRow text={t("add.noInput")} tone="warning" />}
        />
      )}
    </div>
  )
}

export function AddOptions(props: {
  readonly page: HubPage
  readonly overview: HubOverview
  readonly draft: AddDraft
  onBack(): void
  onAdded(entryId: string): void
}) {
  const face = useFace()
  const { t } = face
  const { page, overview } = props
  const [draft, setDraft] = useState(props.draft)
  const action = useAction()
  const texts = pageTexts(face, overview, page)
  const kind = pageTargetKind(page.subject)
  const source = overview.sources.find((item) => item.id === draft.source)
  const connectorId =
    typeof draft.input === "object" && draft.input !== null && !Array.isArray(draft.input)
      ? (draft.input as { readonly connector?: unknown }).connector
      : undefined
  const choice = page.catalog.find((item) => item.id === connectorId)
  const save = async () => {
    let added: string | undefined
    const ok = await action.run(async () => {
      const result = await face.client.entries.addEntry(newEntryRequest(page.subject, draft))
      if (result.ok) added = result.entryId
      return result
    })
    if (ok && added !== undefined) props.onAdded(added)
  }
  const scopes: { readonly value: ScopeChoice; readonly label: string }[] = [
    { value: "target", label: texts.thisPlace(kind) },
    { value: "global", label: texts.everyPlace(kind) },
  ]
  return (
    <div className="dshc-page" data-dshc-add-options="">
      <BackRow label={t("add.back")} onBack={props.onBack} />
      <PageTitle>{t("add.options")}</PageTitle>
      <Group>
        <Row
          label={
            choice === undefined
              ? face.text(source?.label ?? { en: draft.source })
              : face.text(choice.name)
          }
          meta={
            choice === undefined
              ? face.text(source?.description ?? { en: "" })
              : face.text(choice.description)
          }
          leading={
            <ConnectorIcon
              icon={choice?.icon ?? source?.icon ?? { kind: "builtin", name: "connector" }}
            />
          }
        />
      </Group>
      {page.subject.kind === "target" && (
        <Group title={t("add.where")}>
          <Row
            label={t("add.whereLabel")}
            trailing={
              <Segmented
                value={draft.scope}
                choices={scopes}
                label={t("add.where")}
                onChange={(scope) => setDraft({ ...draft, scope })}
                marks={{ "data-dshc-add-scope": "" }}
              />
            }
          />
        </Group>
      )}
      {draft.scope === "global" && (
        <Group title={t("add.initially")} marks={{ "data-dshc-add-initially": "" }}>
          {overview.kinds.map((targetKind) => (
            <Row
              key={targetKind.id}
              label={texts.everyPlace(targetKind.id)}
              meta={t("add.initiallyMeta")}
              trailing={
                <Switch
                  checked={draft.initially[targetKind.id] === true}
                  label={texts.everyPlace(targetKind.id)}
                  onChange={(on) =>
                    setDraft({ ...draft, initially: { ...draft.initially, [targetKind.id]: on } })
                  }
                />
              }
            />
          ))}
        </Group>
      )}
      {choice?.accounts !== undefined && (
        <AccountsChooser
          rule={choice.accounts}
          connector={choice.id}
          selected={draft.accounts}
          busy={action.busy}
          onChange={(accounts) => setDraft({ ...draft, accounts })}
        />
      )}
      {action.error !== null && <NoteRow text={action.error} tone="danger" />}
      <div className="dshc-actions dshc-actions-page">
        <Button variant="secondary" onClick={props.onBack} disabled={action.busy}>
          {t("action.back")}
        </Button>
        <Button
          variant="primary"
          onClick={() => void save()}
          disabled={action.busy}
          marks={{ "data-dshc-add-save": "" }}
        >
          {action.busy ? t("action.saving") : t("action.add")}
        </Button>
      </div>
    </div>
  )
}
