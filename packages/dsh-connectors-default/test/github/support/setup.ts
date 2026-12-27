import { createHash } from "node:crypto"
import type { ConnectionProvider, ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import { afterEach } from "vitest"
import { githubConnector } from "../../../src/github/host/connector"
import { githubProvider } from "../../../src/github/host/provider"
import { BOT_CLASSIC, createFakeGitHub, type FakeGitHub } from "../../fakes/fake-github/index"
import {
  botSubject,
  connectedView,
  connectionsSetup,
  type LedgerAction,
  manualClock,
  OWNER,
  settle,
  type TestEnvironment,
} from "../../support/harness"

const opened: FakeGitHub[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

async function startFake(): Promise<FakeGitHub> {
  const fake = await createFakeGitHub()
  opened.push(fake)
  return fake
}

function providerOf(): ConnectionProvider {
  return githubProvider({
    fetch: (url, init) => fetch(url, init),
    deadline: (ms) => AbortSignal.timeout(ms),
  }) as ConnectionProvider
}

export async function githubProviderSetup() {
  const fake = await startFake()
  const provider = providerOf()
  const setup = connectionsSetup({
    providers: [provider],
    connectors: [],
    fetch: async () => {
      throw new Error("no OAuth here")
    },
  })
  const attempt = (token = BOT_CLASSIC, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "github",
      services: ["github"],
      server: fake.url,
      values: { token },
      plainHttp: true,
      subject: botSubject("b1"),
      ...request,
    })
  const connect = async (token = BOT_CLASSIC, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(token, request))
  return { ...setup, fake, provider, attempt, connect }
}

export async function githubSetup(options: { readonly now?: () => number } = {}) {
  const fake = await startFake()
  const clock = manualClock(options.now?.() ?? 1_000_000)
  const provider = providerOf()
  const connector = githubConnector({
    now: clock.now,
    digest: (value) => createHash("sha256").update(value).digest("hex"),
  })
  const setup = connectionsSetup({
    providers: [provider],
    connectors: [connector as ConnectorDefinition<unknown, unknown>],
    fetch: async () => {
      throw new Error("no OAuth here")
    },
    now: clock.now,
  })
  const attempt = (token = BOT_CLASSIC, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "github",
      services: ["github"],
      server: fake.url,
      values: { token },
      plainHttp: true,
      subject: botSubject("b1"),
      ...request,
    })
  const connect = async (token = BOT_CLASSIC, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(token, request))
  const ready = async (token = BOT_CLASSIC) => {
    const view = await connect(token)
    await setup.settings.configure(
      botSubject("b1"),
      connector as ConnectorDefinition<unknown, unknown>,
      { enabled: true, values: {} },
    )
    await settle()
    return view
  }
  const call = (tool: string, args: Record<string, unknown>, account = "bot") => ({
    botId: "b1",
    sessionId: "main-1",
    caller: "main" as const,
    connectorId: "github",
    tool,
    args: { account, ...args } as never,
  })
  const run = (tool: string, args: Record<string, unknown>, account = "bot") =>
    setup.broker.call(call(tool, args, account), new AbortController().signal)
  const approve = async (actionId: string) => {
    await setup.broker.recordDecision({
      botId: "b1",
      actionId,
      decision: "approve",
      origin: { kind: "web" },
    })
    const action = setup.ledger.get(actionId)
    if (action === undefined) throw new Error(`no action ${actionId}`)
    return action
  }
  return {
    ...setup,
    fake,
    provider,
    connector,
    clock,
    attempt,
    connect,
    ready,
    call,
    run,
    approve,
  }
}

export type GitHubProviderSetup = Awaited<ReturnType<typeof githubProviderSetup>>
export type GitHubSetup = Awaited<ReturnType<typeof githubSetup>>

export const fieldsOf = (action: {
  readonly preview: {
    readonly fields: readonly { readonly label: string; readonly value: string }[]
  }
}) => Object.fromEntries(action.preview.fields.map((field) => [field.label, field.value]))

export const failureOf = (action: LedgerAction) =>
  action.status.state === "failed" ? action.status.reason : undefined

export type { FakeGitHub, TestEnvironment }
