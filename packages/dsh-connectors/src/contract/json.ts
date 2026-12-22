export type ConnectorJson =
  | null
  | boolean
  | number
  | string
  | readonly ConnectorJson[]
  | { readonly [key: string]: ConnectorJson }

export type ConnectorJsonObject = { readonly [key: string]: ConnectorJson }

export interface ConnectorText {
  readonly en: string
  readonly ja?: string
}

export type Parsed<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problem: ConnectorText }

export type Disposer = () => void
