import { useMemo, useState } from "react"
import type { ConnectorJson } from "../../contract"
import type { HubOverview, HubPage, PageSubject } from "../../shared/hub-views"
import { ConnectorIcon } from "../ConnectorIcon"
import { useFace } from "../face"
import { useObservable } from "../hooks"
import { IconConnectors, IconPlus } from "../icons"
import { type AddDraft, startDraft } from "../models/add-flow"
import { entryGroups } from "../models/rows"
import { SlotSeat } from "../seats"
import { INQUIRIES_NOTICE, PAGE_NOTICES_SLOT, type PageNoticesProps } from "../slot-contract"
import { Button, EmptyState, ErrorText, Group, Menu, PageTitle, Row } from "../ui"
import { AddInput, AddOptions } from "./AddFlow"
import { EntryDetail } from "./EntryDetail"
import { EntryRow } from "./EntryRow"
import { pageTexts } from "./texts"

export type PageView =
  | { readonly kind: "list" }
  | { readonly kind: "input"; readonly source: string }
  | { readonly kind: "options"; readonly draft: AddDraft }
  | { readonly kind: "entry"; readonly entryId: string }

export interface TargetPageProps {
  readonly subject: PageSubject
}

export function TargetPage({ subject }: TargetPageProps) {
  const face = useFace()
  const { t } = face
  const overview = useObservable(face.client.overview)
  const state = useObservable(face.client.page(subject))
  const [view, setView] = useState<PageView>({ kind: "list" })
  if (state.status === "loading" || overview.status === "loading") {
    return (
      <Group>
        <Row label={t("page.loading")} />
      </Group>
    )
  }
  if (state.status === "failed")
    return <ErrorText>{t("page.unavailable", { message: state.message })}</ErrorText>
  if (overview.status === "failed") {
    return <ErrorText>{t("page.unavailable", { message: overview.message })}</ErrorText>
  }
  const page = state.value
  const back = () => setView({ kind: "list" })
  switch (view.kind) {
    case "input":
      return (
        <AddInput
          page={page}
          overview={overview.value}
          source={view.source}
          onBack={back}
          onChosen={(input: ConnectorJson) =>
            setView({
              kind: "options",
              draft: startDraft(subject, overview.value.kinds, view.source, input),
            })
          }
        />
      )
    case "options":
      return (
        <AddOptions
          page={page}
          overview={overview.value}
          draft={view.draft}
          onBack={() => setView({ kind: "input", source: view.draft.source })}
          onAdded={(entryId) => setView({ kind: "entry", entryId })}
        />
      )
    case "entry": {
      const entry = page.entries.find((item) => item.id === view.entryId)
      if (entry !== undefined) {
        return <EntryDetail page={page} overview={overview.value} entry={entry} onBack={back} />
      }
      return <EntryList page={page} overview={overview.value} setView={setView} />
    }
    case "list":
      return <EntryList page={page} overview={overview.value} setView={setView} />
  }
}

function AddMenu(props: {
  readonly overview: HubOverview
  readonly setView: (view: PageView) => void
}) {
  const face = useFace()
  return (
    <Menu
      label={face.t("add.menu")}
      trigger={<IconPlus size={16} />}
      marks={{ "data-dshc-add": "" }}
      items={props.overview.sources.map((source) => ({
        id: source.id,
        label: face.text(source.label),
        detail: face.text(source.description),
        leading: <ConnectorIcon icon={source.icon} size={16} />,
        run: () => props.setView({ kind: "input", source: source.id }),
      }))}
    />
  )
}

function EntryList(props: {
  readonly page: HubPage
  readonly overview: HubOverview
  readonly setView: (view: PageView) => void
}) {
  const face = useFace()
  const { t } = face
  const { page, overview, setView } = props
  const texts = pageTexts(face, overview, page)
  const groups = entryGroups(page)
  const kind = page.subject.kind === "global" ? page.subject.targetKind : page.subject.target.kind
  const firstSource = overview.sources[0]
  const notices: PageNoticesProps = useMemo(
    () => ({ subject: page.subject, page, ui: face.ui, text: face.text }),
    [page, face],
  )
  return (
    <div className="dshc-page" data-dshc-page={page.subject.kind}>
      <PageTitle
        trailing={
          overview.sources.length > 0 ? (
            <AddMenu overview={overview} setView={setView} />
          ) : undefined
        }
      >
        {texts.pageTitle(page)}
      </PageTitle>
      <SlotSeat
        seats={face.seats}
        slot={PAGE_NOTICES_SLOT}
        entryKey={INQUIRIES_NOTICE}
        owner={notices}
        fallback={null}
      />
      {groups.length === 0 ? (
        <EmptyState
          icon={<IconConnectors size={28} />}
          title={t("page.empty")}
          detail={<span>{t("page.emptyDetail")}</span>}
          action={
            firstSource === undefined ? undefined : (
              <Button
                variant="secondary"
                onClick={() => setView({ kind: "input", source: firstSource.id })}
              >
                {t("page.emptyAction")}
              </Button>
            )
          }
          marks={{ "data-dshc-empty": "" }}
        />
      ) : (
        groups.map((group) => (
          <Group
            key={group.key}
            title={
              page.subject.kind === "global"
                ? undefined
                : group.key === "global"
                  ? texts.everyPlace(kind)
                  : texts.thisPlace(kind)
            }
            marks={{ "data-dshc-group": group.key }}
          >
            {group.entries.map((entry) => (
              <EntryRow
                key={entry.id}
                page={page}
                entry={entry}
                texts={texts}
                onOpen={() => setView({ kind: "entry", entryId: entry.id })}
              />
            ))}
          </Group>
        ))
      )}
    </div>
  )
}
