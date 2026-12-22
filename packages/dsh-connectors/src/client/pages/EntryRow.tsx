import type { ConnectionView } from "../../contract"
import type { EntryView, HubPage } from "../../shared/hub-views"
import { ConnectorIcon } from "../ConnectorIcon"
import type { Translate } from "../dsh"
import { useFace } from "../face"
import { useObservable } from "../hooks"
import {
  entryIcon,
  entryName,
  type RowMeta,
  rowMetaOf,
  rowStatusOf,
  switchLocked,
} from "../models/rows"
import { Button, NavRow, type RowTone, StatusPill, Switch } from "../ui"
import { statusShown } from "./texts"
import { useAction } from "./use-action"

interface MetaShown {
  readonly text: string
  readonly tone?: RowTone
}

export function metaShown(
  t: Translate,
  text: (value: { readonly en: string; readonly ja?: string }) => string,
  meta: RowMeta,
): MetaShown | undefined {
  switch (meta.kind) {
    case "summary":
      return { text: meta.text }
    case "accounts":
      return { text: meta.names.join(", ") }
    case "no-account":
      return { text: t("row.noAccount") }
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
  onOpen(): void
}) {
  const face = useFace()
  const { t } = face
  const { page, entry } = props
  const connections = useConnections()
  const overview = useObservable(face.client.overview)
  const sources = overview.status === "ready" ? overview.value.sources : []
  const action = useAction()
  const name = face.text(entryName(entry))
  const meta =
    action.error !== null
      ? { text: action.error, tone: "danger" as const }
      : metaShown(t, face.text, rowMetaOf(entry, connections))
  const status = statusShown(t, rowStatusOf(entry))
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
      leading={<ConnectorIcon icon={entryIcon(entry, sources)} />}
      {...(meta === undefined ? {} : { meta: meta.text, metaTone: meta.tone })}
      onOpen={props.onOpen}
      marks={{ "data-dshc-entry": entry.id }}
      trailing={
        <>
          {status !== undefined && <StatusPill tone={status.tone} label={status.label} />}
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
