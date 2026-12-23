import type { Context } from "@deepseek-ai/cordis"
import {
  connectorDefaultMailOf,
  type MailImports,
  type SenderPolicy,
} from "@loutres/dsh-connectors-default/mail-service"
import { describe, expect, it } from "vitest"

describe("connectorDefaultMailOf", () => {
  it("returns the connectorDefaultMail service", async () => {
    const imported: { readonly connectionId: string; readonly policy: SenderPolicy }[] = []
    const service = {
      importPolicy: async (connectionId: string, policy: SenderPolicy) => {
        imported.push({ connectionId, policy })
      },
    }
    const ctx = {
      get: (name: string) => (name === "connectorDefaultMail" ? service : undefined),
    } as unknown as Context
    const mail: MailImports = connectorDefaultMailOf(ctx)
    const policy: SenderPolicy = {
      unknown: "ask",
      rules: [
        {
          match: { kind: "address", value: "ann@example.com" },
          verdict: "allow",
          decidedAt: 10,
          origin: { surface: "web" },
        },
      ],
    }
    await mail.importPolicy("conn-1", policy)
    expect(imported).toEqual([{ connectionId: "conn-1", policy }])
  })

  it("refuses when the connectorDefaultMail service is not available", () => {
    const ctx = { get: () => undefined } as unknown as Context
    expect(() => connectorDefaultMailOf(ctx)).toThrow(
      'the "connectorDefaultMail" service is not available; inject it',
    )
  })
})
