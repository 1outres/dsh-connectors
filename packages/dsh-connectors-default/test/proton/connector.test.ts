import { describe, expect, it } from "vitest"
import type { MailSenders } from "../../src/mail/shared/source"
import { PROTON_VERIFICATION, protonConnector } from "../../src/proton/host/proton/connector"

const senders: MailSenders = {
  senders: () => {
    throw new Error("no sender access here")
  },
  events: (source) => source as never,
}

const connector = protonConnector({ now: () => 0, newId: () => "x", senders })

describe("the Proton Mail connector", () => {
  it("is a managed connector for the Main session and names its tools", () => {
    expect(connector).toMatchObject({
      id: "protonmail",
      name: { en: "Proton Mail" },
      sessions: { bot: "main" },
      accounts: { kind: "managed", provider: "proton" },
      icon: { kind: "image", url: expect.stringMatching(/^data:image\/svg\+xml,/) },
    })
    expect(connector.tools.some((tool) => tool.name === "search")).toBe(true)
    expect(connector.events).toBeDefined()
    expect(connector.events?.urgency).toBe("batched")
  })

  it("says how Proton Mail verifies senders in Proton's words", () => {
    expect(PROTON_VERIFICATION).toEqual({
      en: "Mail whose sender Proton could not verify (DMARC for mail from outside Proton, Proton's own mark for mail inside it)",
      ja: "Proton が送信元を確認できなかったメール（Proton の外からのメールは DMARC、Proton の中のメールは Proton の印で確かめます）",
    })
  })

  it("describes the Bridge errors in its own words", () => {
    expect(connector.description.en).toContain("Proton Mail Bridge")
  })
})
