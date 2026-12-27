import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import type {
  ConnectionInfo,
  ConnectorDefinition,
  ConnectorHub,
  InquiryOwner,
} from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import * as cloudflareRow from "../src/cloudflare/index"
import * as cloudflareProviderRow from "../src/cloudflare-provider/index"
import * as gcalRow from "../src/gcal/index"
import * as gdriveRow from "../src/gdrive/index"
import * as githubRow from "../src/github/index"
import * as githubProviderRow from "../src/github-provider/index"
import * as gmailRow from "../src/gmail/index"
import * as googleRow from "../src/google/index"
import * as lettucemeetRow from "../src/lettucemeet/index"
import * as lettucemeetProviderRow from "../src/lettucemeet-provider/index"
import * as linearRow from "../src/linear/index"
import * as linearProviderRow from "../src/linear-provider/index"
import * as mailRow from "../src/mail/index"
import { MAIL_RUNTIME_SERVICE, type MailRuntime } from "../src/mail/service"
import * as matrixRow from "../src/matrix/index"
import * as matrixProviderRow from "../src/matrix-provider/index"
import * as mattermostRow from "../src/mattermost/index"
import * as mattermostProviderRow from "../src/mattermost-provider/index"
import * as notionRow from "../src/notion/index"
import * as notionProviderRow from "../src/notion-provider/index"
import * as outlineRow from "../src/outline/index"
import * as outlineProviderRow from "../src/outline-provider/index"
import * as protonRow from "../src/proton/index"
import * as protonProviderRow from "../src/proton-provider/index"
import * as redmineRow from "../src/redmine/index"
import * as redmineProviderRow from "../src/redmine-provider/index"
import * as scrapboxRow from "../src/scrapbox/index"
import * as scrapboxProviderRow from "../src/scrapbox-provider/index"

const CONFIG = {
  development: { googleOrigin: "" },
  drive: { maxDownloadBytes: 1024, maxUploadBytes: 1024 },
}
const OUTLINE_CONFIG = { uploads: { maxBytes: 1000 }, downloads: { maxBytes: 1000 } }
const REDMINE_CONFIG = { uploads: { maxBytes: 1000 }, downloads: { maxBytes: 1000 } }
const CLOUDFLARE_CONFIG = { uploads: { maxBytes: 1000 }, downloads: { maxBytes: 1000 } }
const MATRIX_CONFIG = { uploads: { maxBytes: 1000 }, downloads: { maxBytes: 1000 } }
const MATTERMOST_CONFIG = { uploads: { maxBytes: 1000 }, downloads: { maxBytes: 1000 } }

const senders = {
  senders: () => {
    throw new Error("no sender access")
  },
  events: <H>(source: H) => source,
}

function fakeContext() {
  const services = new Map<string, unknown>()
  const connectors = new Map<string, ConnectorDefinition<unknown, unknown>>()
  const providers = new Map<string, unknown>()
  const disposers: (() => unknown)[] = []
  const owners: InquiryOwner[] = []
  const connections: ConnectionInfo[] = [
    {
      id: "conn-1",
      provider: "google",
      method: "oauth",
      services: ["gmail"],
      label: "ann@example.com",
      account: { subject: "s1", email: "ann@example.com", name: "Ann" },
      status: "active",
      createdAt: 1,
      authorizedAt: 1,
    },
  ]
  const hub = {
    registerConnector: (definition: ConnectorDefinition<unknown, unknown>) => {
      connectors.set(definition.id, definition)
      return () => {}
    },
    registerProvider: (provider: { readonly id: string }) => {
      providers.set(provider.id, provider)
      return () => {}
    },
    catalog: () =>
      [...connectors.values()].map((definition) => ({
        id: definition.id,
        name: definition.name,
        description: definition.description,
        icon: definition.icon,
      })),
    accounts: {
      connections: () => connections,
      subscribe: () => () => {},
    },
    inquiries: {
      registerOwner: (owner: InquiryOwner) => {
        owners.push(owner)
        return {
          open: async () => {
            throw new Error("no inquiries in this test")
          },
          update: async () => {
            throw new Error("no inquiries in this test")
          },
          withdraw: async () => {},
          list: () => [],
          dispose: () => {},
        }
      },
      open: () => [],
      get: () => undefined,
      answer: async () => ({ ok: false, reason: "not-found" }),
      subscribe: () => () => {},
    },
  } as unknown as ConnectorHub
  const mail: MailRuntime = {
    senders: senders as never,
    api: {} as never,
    importPolicy: async () => {
      throw new Error("no sender import in this test")
    },
  }
  const ctx = {
    get: (name: string) => {
      if (name === "connectorHub") return hub
      if (name === MAIL_RUNTIME_SERVICE) return mail
      return services.get(name)
    },
    effect: (setup: () => unknown) => {
      const disposer = setup()
      if (typeof disposer === "function") disposers.push(disposer as () => unknown)
    },
    provide: (name: string, value: unknown) => {
      services.set(name, value)
    },
    logger: { warn: () => {} },
    storageDomain: {
      open: async () => {
        const tables = new Map<string, Map<string, unknown>>()
        for (const name of ["policies", "holds", "outbox"]) tables.set(name, new Map())
        return {
          table: (name: string) => {
            const values = tables.get(name)
            if (values === undefined) throw new Error(`no table ${name}`)
            return {
              get: (key: string) => values.get(key),
              entries: () => values.entries(),
              put: async (key: string, value: unknown) => {
                values.set(key, value)
              },
              delete: async (key: string) => values.delete(key),
            }
          },
          close: async () => {},
        }
      },
    },
  }
  return {
    ctx,
    connectors,
    providers,
    services,
    owners,
    disposers,
    connections,
  }
}

describe("the default connector rows", () => {
  it("each declare the hub injection and their row names", () => {
    for (const row of [
      mailRow,
      googleRow,
      gmailRow,
      gcalRow,
      gdriveRow,
      linearRow,
      linearProviderRow,
      outlineRow,
      outlineProviderRow,
      lettucemeetRow,
      lettucemeetProviderRow,
      redmineRow,
      redmineProviderRow,
      mattermostRow,
      mattermostProviderRow,
      scrapboxRow,
      scrapboxProviderRow,
      protonRow,
      protonProviderRow,
      notionRow,
      notionProviderRow,
      cloudflareRow,
      cloudflareProviderRow,
      githubRow,
      githubProviderRow,
      matrixRow,
      matrixProviderRow,
    ]) {
      expect(row.inject).toContain("connectorHub")
      expect(row.name).toMatch(/^connector-[a-z0-9-]+$/)
      expect(typeof row.apply).toBe("function")
    }
  })

  it("register the Google provider and its three connectors", async () => {
    const { ctx, connectors, providers } = fakeContext()
    googleRow.apply(ctx as never, CONFIG)
    gmailRow.apply(ctx as never, CONFIG)
    gcalRow.apply(ctx as never, CONFIG)
    gdriveRow.apply(ctx as never, CONFIG)
    expect([...providers.keys()]).toEqual(["google"])
    expect([...connectors.keys()].sort()).toEqual(["gcal", "gdrive", "gmail"])
    expect(gmailRow.Config).toBe(googleRow.Config)
    expect(gcalRow.Config).toBe(googleRow.Config)
    expect(gdriveRow.Config).toBe(googleRow.Config)
    expect(gmailRow.inject).toContain(MAIL_RUNTIME_SERVICE)
  })

  it("register the Outline provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    outlineProviderRow.apply(ctx as never)
    outlineRow.apply(ctx as never, OUTLINE_CONFIG)
    expect([...providers.keys()]).toEqual(["outline"])
    expect([...connectors.keys()]).toEqual(["outline"])
    expect(outlineRow.Config).toBeDefined()
  })

  it("register the Linear provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    linearProviderRow.apply(ctx as never)
    linearRow.apply(ctx as never)
    expect([...providers.keys()]).toEqual(["linear"])
    expect([...connectors.keys()]).toEqual(["linear"])
  })

  it("register the Redmine provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    redmineProviderRow.apply(ctx as never)
    redmineRow.apply(ctx as never, REDMINE_CONFIG)
    expect([...providers.keys()]).toEqual(["redmine"])
    expect([...connectors.keys()]).toEqual(["redmine"])
    expect(redmineRow.Config).toBeDefined()
  })

  it("register the Mattermost provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    mattermostProviderRow.apply(ctx as never)
    mattermostRow.apply(ctx as never, MATTERMOST_CONFIG)
    expect([...providers.keys()]).toEqual(["mattermost"])
    expect([...connectors.keys()]).toEqual(["mattermost"])
    expect(mattermostRow.Config).toBeDefined()
  })

  it("register the LettuceMeet provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    lettucemeetProviderRow.apply(ctx as never)
    lettucemeetRow.apply(ctx as never)
    expect([...providers.keys()]).toEqual(["lettucemeet"])
    expect([...connectors.keys()]).toEqual(["lettucemeet"])
  })

  it("register the Cloudflare provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    cloudflareProviderRow.apply(ctx as never)
    cloudflareRow.apply(ctx as never, CLOUDFLARE_CONFIG)
    expect([...providers.keys()]).toEqual(["cloudflare"])
    expect([...connectors.keys()]).toEqual(["cloudflare"])
    expect(cloudflareRow.Config).toBeDefined()
  })

  it("defaults the Cloudflare upload and download limits to 20 MiB", () => {
    expect(cloudflareRow.Config({} as never)).toEqual({
      uploads: { maxBytes: 20 * 1024 * 1024 },
      downloads: { maxBytes: 20 * 1024 * 1024 },
    })
  })

  it("defaults the Mattermost upload and download limits to 10 MiB and 20 MiB", () => {
    expect(mattermostRow.Config({} as never)).toEqual({
      uploads: { maxBytes: 10 * 1024 * 1024 },
      downloads: { maxBytes: 20 * 1024 * 1024 },
    })
  })

  it("register the Cosense provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    scrapboxProviderRow.apply(ctx as never)
    scrapboxRow.apply(ctx as never)
    expect([...providers.keys()]).toEqual(["scrapbox"])
    expect([...connectors.keys()]).toEqual(["scrapbox"])
  })

  it("register the Proton connector and expose its provider row", () => {
    const { ctx, connectors } = fakeContext()
    protonRow.apply(ctx as never)
    expect([...connectors.keys()]).toEqual(["protonmail"])
    expect(protonProviderRow.name).toBe("connector-proton-provider")
    expect(protonProviderRow.inject).toEqual(["connectorHub"])
  })

  it("register the Notion provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    notionProviderRow.apply(ctx as never)
    notionRow.apply(ctx as never)
    expect([...providers.keys()]).toEqual(["notion"])
    expect([...connectors.keys()]).toEqual(["notion"])
  })

  it("register the GitHub provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    githubProviderRow.apply(ctx as never)
    githubRow.apply(ctx as never)
    expect([...providers.keys()]).toEqual(["github"])
    expect([...connectors.keys()]).toEqual(["github"])
  })

  it("register the Matrix provider and connector", () => {
    const { ctx, connectors, providers } = fakeContext()
    matrixProviderRow.apply(ctx as never)
    matrixRow.apply(ctx as never, MATRIX_CONFIG)
    expect([...providers.keys()]).toEqual(["matrix"])
    expect([...connectors.keys()]).toEqual(["matrix"])
    expect(matrixRow.Config).toBeDefined()
  })

  it("provide the sender policy service and give new accounts an ask policy", async () => {
    const { ctx, services, owners } = fakeContext()
    await mailRow.apply(ctx as never)
    const runtime = services.get(MAIL_RUNTIME_SERVICE) as MailRuntime
    expect(runtime).toBeDefined()
    expect(runtime.senders.policy("conn-1")).toEqual({ unknown: "ask", rules: [] })
    expect(owners).toHaveLength(1)
    expect(owners[0]?.id).toBe("dsh-connectors-default-senders")
  })

  it("imports a sender policy before the account appears and removes it after a disconnect", async () => {
    const { ctx, services, connections } = fakeContext()
    await mailRow.apply(ctx as never)
    const runtime = services.get(MAIL_RUNTIME_SERVICE) as MailRuntime
    const policy = {
      unknown: "allow" as const,
      rules: [
        {
          match: { kind: "address" as const, value: "friend@example.com" },
          verdict: "deny" as const,
          decidedAt: 1_000,
          origin: { surface: "channel", who: "owner-1", place: "Discord" },
        },
      ],
    }
    await expect(runtime.importPolicy("conn-2", policy)).resolves.toBeUndefined()
    expect(runtime.senders.policy("conn-2")).toEqual(policy)
    connections.push({
      id: "conn-2",
      provider: "google",
      method: "oauth",
      services: ["gmail"],
      label: "bob@example.com",
      account: { subject: "s2", email: "bob@example.com", name: "Bob" },
      status: "active",
      createdAt: 1,
      authorizedAt: 1,
    })
    await runtime.senders.sync(connections.map((connection) => connection.id))
    expect(runtime.senders.policy("conn-2")).toEqual(policy)
    connections.splice(
      connections.findIndex((connection) => connection.id === "conn-2"),
      1,
    )
    await runtime.senders.sync(connections.map((connection) => connection.id))
    expect(runtime.senders.policy("conn-2")).toBeUndefined()
  })

  it("show each connector with the icon of its row", () => {
    const { ctx, connectors } = fakeContext()
    for (const row of [
      gmailRow,
      gcalRow,
      gdriveRow,
      githubRow,
      lettucemeetRow,
      linearRow,
      notionRow,
      outlineRow,
      redmineRow,
      mattermostRow,
      cloudflareRow,
      scrapboxRow,
      matrixRow,
    ]) {
      row.apply(ctx as never, { ...CONFIG, ...OUTLINE_CONFIG })
    }
    protonRow.apply(ctx as never)
    const rowOf: Readonly<Record<string, string>> = {
      gmail: "gmail",
      gcal: "gcal",
      gdrive: "gdrive",
      linear: "linear",
      outline: "outline",
      notion: "notion",
      github: "github",
      matrix: "matrix",
      redmine: "redmine",
      mattermost: "mattermost",
      lettucemeet: "lettucemeet",
      scrapbox: "scrapbox",
      protonmail: "proton",
      cloudflare: "cloudflare",
    }
    expect([...connectors.keys()].sort()).toEqual(Object.keys(rowOf).sort())
    for (const [id, definition] of connectors) {
      const svg = readFileSync(
        fileURLToPath(new URL(`../rows/${rowOf[id]}/icon.svg`, import.meta.url)),
        "utf8",
      )
      expect(definition.icon).toEqual({
        kind: "image",
        url: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      })
    }
  })

  it("export the config schemas of the rows that had one", () => {
    for (const row of [
      googleRow,
      gmailRow,
      gcalRow,
      gdriveRow,
      outlineRow,
      redmineRow,
      mattermostRow,
      cloudflareRow,
      matrixRow,
    ]) {
      expect(row.Config).toBeDefined()
    }
    expect(protoConfigProbe()).toBeUndefined()
  })
})

function protoConfigProbe(): unknown {
  return (protonRow as { Config?: unknown }).Config
}
