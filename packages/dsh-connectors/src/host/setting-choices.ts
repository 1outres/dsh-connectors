import type {
  ConnectorAccountRule,
  ConnectorSettingChoiceSource,
  ConnectorText,
  SettingChoices,
} from "../contract"
import type { SettingChoicesAccount } from "../shared/hub-views"
import type { ConnectionGateway } from "./connection-gateway"

export const SETTING_CHOICES_TIMEOUT_MS = 60_000

export interface SettingChoicesRequest {
  readonly source: ConnectorSettingChoiceSource<unknown>
  readonly rule: ConnectorAccountRule
  readonly accounts: readonly string[]
}

export interface SettingChoicesLoader {
  load(request: SettingChoicesRequest): Promise<readonly SettingChoicesAccount[]>
}

export interface SettingChoicesDeps {
  readonly gateway: ConnectionGateway
  readonly later: (ms: number, work: () => void) => () => void
}

type Loaded =
  | { readonly ok: true; readonly choices: SettingChoices }
  | { readonly ok: false; readonly problem: ConnectorText }

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createSettingChoices(deps: SettingChoicesDeps): SettingChoicesLoader {
  const loadOne = async (
    { source, rule }: SettingChoicesRequest,
    connectionId: string,
  ): Promise<Loaded> => {
    const timeout = new AbortController()
    const cancel = deps.later(SETTING_CHOICES_TIMEOUT_MS, () => {
      timeout.abort(new Error("loading the choices took too long"))
    })
    try {
      const opened = await deps.gateway.open(connectionId, rule, timeout.signal)
      if (!opened.ok) return { ok: false, problem: opened.reason }
      try {
        const choices = await source.load({
          connection: opened.connection,
          signal: timeout.signal,
        })
        return { ok: true, choices }
      } finally {
        await opened.release()
      }
    } catch (error) {
      return { ok: false, problem: { en: messageOf(error) } }
    } finally {
      cancel()
    }
  }
  return {
    load(request) {
      return Promise.all(
        request.accounts.map(async (connectionId) => ({
          connectionId,
          label: deps.gateway.info(connectionId)?.label ?? connectionId,
          ...(await loadOne(request, connectionId)),
        })),
      )
    },
  }
}
