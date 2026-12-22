import type { CatalogChoice } from "../../shared/hub-views"
import type { Translate } from "../dsh"
import type { SourceInputProps } from "../slot-contract"

function reasonOf(props: SourceInputProps & { readonly t: Translate }, choice: CatalogChoice) {
  const { t } = props
  switch (choice.state.kind) {
    case "available":
      return undefined
    case "added":
      return t("catalog.addedHere")
    case "added-elsewhere":
      return t("catalog.addedElsewhere", {
        places: choice.state.targets.map((target) => target.title).join(", "),
      })
    case "unmet":
      return props.explain(choice.state.block)
  }
}

export function CatalogPicker(props: SourceInputProps & { readonly t: Translate }) {
  const { t, text, page, ui } = props
  const { Group, NavRow, Row, Tag, EmptyState, ConnectorIcon } = ui
  if (page.catalog.length === 0) {
    return (
      <EmptyState
        icon={<ConnectorIcon icon={{ kind: "builtin", name: "connector" }} size={24} />}
        title={t("catalog.none")}
        marks={{ "data-dshc-catalog-none": "" }}
      />
    )
  }
  return (
    <Group marks={{ "data-dshc-catalog": "" }}>
      {page.catalog.map((choice) => {
        const name = text(choice.name)
        const reason = reasonOf(props, choice)
        if (reason === undefined) {
          return (
            <NavRow
              key={choice.id}
              label={name}
              meta={text(choice.description)}
              leading={<ConnectorIcon icon={choice.icon} />}
              onOpen={() => props.choose({ connector: choice.id })}
              marks={{ "data-dshc-catalog-item": choice.id }}
            />
          )
        }
        const added = choice.state.kind === "added" || choice.state.kind === "added-elsewhere"
        return (
          <Row
            key={choice.id}
            label={name}
            meta={reason}
            metaTone={added ? undefined : "warning"}
            leading={<ConnectorIcon icon={choice.icon} />}
            trailing={added ? <Tag>{t("catalog.added")}</Tag> : undefined}
            marks={{ "data-dshc-catalog-item": choice.id, "data-disabled": "" }}
          />
        )
      })}
    </Group>
  )
}
