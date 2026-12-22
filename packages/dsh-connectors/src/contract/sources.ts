import type { AnyConnectorDefinition, ConnectorIcon } from "./definition"
import type { ConnectorJson, ConnectorText, Disposer, Parsed } from "./json"

export type SourceBuild =
  | { readonly kind: "definition"; readonly definition: AnyConnectorDefinition }
  | { readonly kind: "problem"; readonly problem: ConnectorText; readonly unfinished?: true }

export interface SourceCatalogView {
  connector(id: string): AnyConnectorDefinition | undefined
}

export interface ConnectorSource<Input extends ConnectorJson, State extends ConnectorJson> {
  readonly id: string
  readonly label: ConnectorText
  readonly description: ConnectorText
  readonly icon: ConnectorIcon
  parseInput(raw: ConnectorJson): Parsed<Input>
  parseState(raw: ConnectorJson): Parsed<State>
  initialState(input: Input): State
  reviseState(previous: State, input: Input): State
  connectorOf(input: Input): string
  summary?(input: Input): string
  title?(input: Input): ConnectorText
  build(input: Input, state: State, catalog: SourceCatalogView): SourceBuild
}

export type AnyConnectorSource = ConnectorSource<ConnectorJson, ConnectorJson>

export function defineSource<Input extends ConnectorJson, State extends ConnectorJson>(
  source: ConnectorSource<Input, State>,
): AnyConnectorSource {
  return source
}

export interface SourceHandle {
  writeState(entryId: string, state: ConnectorJson): Promise<void>
  dispose: Disposer
}
