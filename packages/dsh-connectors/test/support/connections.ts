import type {
  ConnectionInfo,
  ConnectorAccountRule,
  ConnectorConnection,
  Disposer,
} from "../../src/contract"
import type { ConnectionGateway, OpenedConnection } from "../../src/host/connection-gateway"

export interface Opening {
  readonly id: string
  readonly rule: ConnectorAccountRule
  readonly signal: AbortSignal
}

export interface FakeConnections {
  readonly gateway: ConnectionGateway
  infos: Map<string, ConnectionInfo>
  usableIds: Set<string>
  readonly openings: Opening[]
  readonly releases: string[]
  notify(): void
  close(id: string): void
}

export function connectionInfo(
  id: string,
  email: string,
  label = email,
  over: Partial<ConnectionInfo> = {},
): ConnectionInfo {
  return {
    id,
    provider: "acme",
    method: "oauth",
    services: ["wiki"],
    label,
    account: { subject: id, email },
    status: "active",
    createdAt: 1,
    authorizedAt: 1,
    ...over,
  }
}

export function fakeConnections(
  options: {
    readonly infos?: readonly ConnectionInfo[]
    readonly usable?: readonly string[]
    readonly open?: (id: string, rule: ConnectorAccountRule) => OpenedConnection | undefined
  } = {},
): FakeConnections {
  const infos = new Map((options.infos ?? []).map((info) => [info.id, info]))
  const usableIds = new Set(options.usable ?? [...infos.keys()])
  const openings: Opening[] = []
  const releases: string[] = []
  const listeners = new Set<() => void>()
  const gateway: ConnectionGateway = {
    info(id) {
      return infos.get(id)
    },
    usable(_rule, ids) {
      return ids.filter((id) => usableIds.has(id))
    },
    async open(id, rule, signal) {
      openings.push({ id, rule, signal })
      const configured = options.open?.(id, rule)
      if (configured !== undefined) return configured
      const info = infos.get(id)
      if (info === undefined) {
        return { ok: false, reason: { en: `no connection "${id}"` } }
      }
      const access = { token: async () => "token" }
      const connection: ConnectorConnection<unknown> = { info, access }
      return {
        ok: true,
        connection,
        async release() {
          releases.push(id)
        },
      }
    },
    subscribe(listener): Disposer {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  return {
    gateway,
    infos,
    usableIds,
    openings,
    releases,
    notify() {
      for (const listener of [...listeners]) listener()
    },
    close(id) {
      infos.delete(id)
      usableIds.delete(id)
      for (const listener of [...listeners]) listener()
    },
  }
}
