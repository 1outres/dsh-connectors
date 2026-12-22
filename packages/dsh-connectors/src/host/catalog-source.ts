import { CONNECTOR_ID, type ConnectorJson, defineSource, type Parsed } from "../contract"

export const CATALOG_SOURCE_ID = "catalog"

type CatalogInput = { readonly connector: string }

function isRecord(value: ConnectorJson): value is { readonly [key: string]: ConnectorJson } {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readInput(raw: ConnectorJson): CatalogInput | undefined {
  if (!isRecord(raw)) return undefined
  const connector = raw.connector
  if (typeof connector !== "string" || !CONNECTOR_ID.test(connector)) return undefined
  return { connector }
}

function noCatalogInput(): { readonly en: string; readonly ja: string } {
  return {
    en: "the catalog input must name a connector by its id",
    ja: "カタログの入力は connector の id でコネクターを指定してください",
  }
}

function parseCatalogInput(raw: ConnectorJson): Parsed<CatalogInput> {
  const input = readInput(raw)
  return input === undefined ? { ok: false, problem: noCatalogInput() } : { ok: true, value: input }
}

export const catalogSource = defineSource<CatalogInput, null>({
  id: CATALOG_SOURCE_ID,
  label: { en: "Connector", ja: "コネクター" },
  description: {
    en: "Add a connector from the catalog.",
    ja: "登録されたコネクターから足す。",
  },
  icon: { kind: "builtin", name: "connector" },
  parseInput(raw) {
    return parseCatalogInput(raw)
  },
  parseState(raw) {
    return raw === null
      ? { ok: true, value: null }
      : {
          ok: false,
          problem: {
            en: "a catalog entry has no state",
            ja: "カタログの項目は state を持ちません",
          },
        }
  },
  initialState() {
    return null
  },
  reviseState() {
    return null
  },
  connectorOf(input) {
    return input.connector
  },
  build(input, _state, catalog) {
    const definition = catalog.connector(input.connector)
    if (definition === undefined) {
      return {
        kind: "problem",
        problem: {
          en: `connector "${input.connector}" is not installed`,
          ja: `コネクター "${input.connector}" は入っていません`,
        },
      }
    }
    return { kind: "definition", definition }
  },
})
