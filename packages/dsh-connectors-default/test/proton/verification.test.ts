import { describe, expect, it } from "vitest"
import { PROTON_VERIFICATION } from "../../src/proton/host/proton/connector"

describe("the Proton Mail sender verification text", () => {
  it("is said in Proton's words", () => {
    expect(PROTON_VERIFICATION).toEqual({
      en: "Mail whose sender Proton could not verify (DMARC for mail from outside Proton, Proton's own mark for mail inside it)",
      ja: "Proton が送信元を確認できなかったメール（Proton の外からのメールは DMARC、Proton の中のメールは Proton の印で確かめます）",
    })
  })
})
