import type { ConnectionView } from "../../contract"
import type { EntryView, HubPage } from "../../shared/hub-views"
import { ConnectorIcon } from "../ConnectorIcon"
import type { Translate } from "../dsh"
import { useFace } from "../face"
import { useObservable } from "../hooks"
import { entryName, type RowMeta, rowMetaOf, switchLocked } from "../models/rows"
import { Button, NavRow, type RowTone, StatusPill, Switch } from "../ui"
import { type PageTexts, readinessShown } from "./texts"
import { useAction } from "./use-action"

interface MetaShown {
  readonly text: string
  readonly tone?: RowTone
}

export function metaShown(
  t: Translate,
  text: (value: { readonly en: string; readonly ja?: string }) => string,
  texts: PageTexts,
  meta: RowMeta,
): MetaShown | undefined {
  switch (meta.kind) {
    case "block":
      return { text: texts.block(meta.block), tone: "warning" }
    case "failed":
      return { text: meta.reason, tone: "danger" }
    case "unavailable":
      return { text: meta.reason, tone: "warning" }
    case "summary":
      return { text: meta.text }
    case "accounts":
      return { text: meta.names.join(", ") }
    case "no-account":
      return { text: t("row.noAccount"), tone: "warning" }
    case "description":
      return { text: text(meta.text) }
    case "none":
      return undefined
  }
}

export function useConnections(): readonly ConnectionView[] | undefined {
  const face = useFace()
  const accounts = useObservable(face.client.accounts)
  return accounts.status === "ready" ? accounts.value.connections : undefined
}

export function EntryRow(props: {
  readonly page: HubPage
  readonly entry: EntryView
  readonly texts: PageTexts
  onOpen(): void
}) {
  const face = useFace()
  const { t } = face
  const { page, entry, texts } = props
  const connections = useConnections()
  const action = useAction()
  const name = face.text(entryName(entry))
  const meta =
    action.error !== null
      ? { text: action.error, tone: "danger" as const }
      : metaShown(t, face.text, texts, rowMetaOf(entry, connections))
  const readiness = entry.switch.on ? readinessShown(t, entry.readiness) : undefined
  const overridden =
    page.subject.kind === "target" && entry.scope.kind === "global" && entry.switch.overridden
  const edit = (on: boolean | undefined) =>
    action.run(() =>
      face.client.entries.editEntry(
        page.subject,
        entry.id,
        on === undefined ? { kind: "switch-reset" } : { kind: "switch", on },
      ),
    )
  return (
    <NavRow
      label={name}
      leading={
        entry.state.kind === "built" ? (
          <ConnectorIcon icon={entry.state.definition.icon} />
        ) : (
          <ConnectorIcon icon={{ kind: "builtin", name: "connector" }} />
        )
      }
      {...(meta === undefined ? {} : { meta: meta.text, metaTone: meta.tone })}
      onOpen={props.onOpen}
      marks={{ "data-dshc-entry": entry.id }}
      trailing={
        <>
          {readiness !== undefined && entry.readiness?.state !== "ready" && (
            <StatusPill tone={readiness.tone} label={readiness.label} />
          )}
          {overridden && (
            <Button
              variant="row"
              disabled={action.busy}
              onClick={() => void edit(undefined)}
              marks={{ "data-dshc-use-global": "" }}
            >
              {t("row.useGlobal")}
            </Button>
          )}
          <Switch
            checked={entry.switch.on}
            label={t("row.switch", { name })}
            disabled={action.busy || switchLocked(entry)}
            onChange={(on) => void edit(on)}
            marks={{ "data-dshc-switch": "" }}
          />
        </>
      }
    />
  )
}
