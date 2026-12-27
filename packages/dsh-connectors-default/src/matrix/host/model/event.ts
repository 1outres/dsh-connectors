export interface MatrixEvent {
  readonly type: string
  readonly sender: string
  readonly content: Readonly<Record<string, unknown>>
  readonly event_id?: string
  readonly origin_server_ts?: number
  readonly state_key?: string
  readonly unsigned?: Readonly<Record<string, unknown>>
}

export interface EventContent {
  readonly [key: string]: unknown
}
