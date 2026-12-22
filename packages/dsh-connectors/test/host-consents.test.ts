import { describe, expect, it } from "vitest"
import { hubFixture } from "./support/hub"

describe("process consents", () => {
  it("lists pending requests once, grants them and clears the pending request", async () => {
    const fixture = hubFixture()
    const changes: string[] = []
    const off = fixture.hub.consents.subscribe(() => {
      changes.push("changed")
    })
    const request = {
      entryId: "e1",
      digest: "d1",
      argv: ["node", "server.js"],
      cwd: "sub",
      envKeys: ["A", "B"],
    }
    fixture.runtime.consents.request(request)
    fixture.runtime.consents.request(request)
    expect(fixture.hub.consents.pending()).toEqual([request])
    expect(fixture.hub.consents.granted("e1", "d1")).toBe(false)
    await fixture.hub.consents.grant("e1", "d1")
    expect(fixture.hub.consents.granted("e1", "d1")).toBe(true)
    expect(fixture.hub.consents.pending()).toEqual([])
    expect(fixture.consentRecords.get(JSON.stringify(["e1", "d1"]))).toMatchObject({
      entryId: "e1",
      digest: "d1",
    })
    expect(changes.length).toBeGreaterThanOrEqual(2)
    off()
  })

  it("does not grant again without changing anything and refuses empty pairs", async () => {
    const fixture = hubFixture()
    let changes = 0
    fixture.hub.consents.subscribe(() => {
      changes += 1
    })
    await fixture.hub.consents.grant("e1", "d1")
    const first = changes
    await fixture.hub.consents.grant("e1", "d1")
    expect(changes).toBe(first)
    await expect(fixture.hub.consents.grant("", "d1")).rejects.toThrow(
      "a consent needs an entry id and a digest",
    )
    await expect(fixture.hub.consents.grant("e1", "")).rejects.toThrow(
      "a consent needs an entry id and a digest",
    )
  })

  it("revokes all grants and pending requests of one entry only", async () => {
    const fixture = hubFixture()
    await fixture.hub.consents.grant("e1", "d1")
    await fixture.hub.consents.grant("e1", "d2")
    await fixture.hub.consents.grant("e2", "d3")
    fixture.runtime.consents.request({
      entryId: "e1",
      digest: "d4",
      argv: ["echo"],
      cwd: "/work",
      envKeys: [],
    })
    let changes = 0
    fixture.hub.consents.subscribe(() => {
      changes += 1
    })
    await fixture.hub.consents.revoke("e1")
    expect(fixture.hub.consents.granted("e1", "d1")).toBe(false)
    expect(fixture.hub.consents.granted("e1", "d2")).toBe(false)
    expect(fixture.hub.consents.granted("e2", "d3")).toBe(true)
    expect(fixture.hub.consents.pending()).toEqual([])
    expect(changes).toBe(1)
  })
})
