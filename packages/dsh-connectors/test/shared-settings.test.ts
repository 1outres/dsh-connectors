import { describe, expect, it } from "vitest"
import type { ConnectorSettingField } from "../src/contract"
import {
  checkSetting,
  checkSettingValues,
  defaultSettingValues,
  settingsProblem,
} from "../src/shared/settings"

const text: ConnectorSettingField = {
  key: "signature",
  kind: "text",
  label: { en: "Signature" },
  agent: { note: "The signature sent with mail.", change: "free" },
  maxLength: 10,
  pattern: "[a-z]+",
  default: "mail",
}

const validFields: readonly ConnectorSettingField[] = [
  {
    key: "enabled",
    kind: "toggle",
    label: { en: "Enabled" },
    agent: { note: "Turns the feature on.", change: "approve" },
    default: true,
  },
  {
    key: "mode",
    kind: "choice",
    label: { en: "Mode" },
    agent: { note: "Chooses the mode.", change: "never" },
    options: [
      { value: "fast", label: { en: "Fast" } },
      { value: "safe", label: { en: "Safe" } },
    ],
    default: "safe",
  },
  {
    key: "limit",
    kind: "integer",
    label: { en: "Limit" },
    agent: { note: "Sets the limit.", change: "free" },
    min: 1,
    max: 5,
    default: 3,
  },
  text,
]

describe("settingsProblem", () => {
  it("accepts valid setting fields", () => {
    expect(settingsProblem(validFields)).toBeUndefined()
  })

  it("refuses settings that are not a list", () => {
    expect(settingsProblem({})).toContain("list")
  })

  it("refuses a wrong or duplicate key", () => {
    expect(settingsProblem([{ ...validFields[0], key: "Bad" }])).toContain("camelCase")
    expect(settingsProblem([validFields[0], validFields[0]])).toContain("twice")
  })

  it("refuses missing labels and bad agent rules", () => {
    expect(settingsProblem([{ ...validFields[0], label: { en: " " } }])).toContain("English")
    expect(settingsProblem([{ ...validFields[0], agent: undefined }])).toContain("agent")
    expect(settingsProblem([{ ...validFields[0], agent: { note: "", change: "free" } }])).toContain(
      "agent.note",
    )
    expect(
      settingsProblem([{ ...validFields[0], agent: { note: "note", change: "always" } }]),
    ).toContain("agent.change")
  })

  it("refuses bad field defaults and ranges", () => {
    expect(settingsProblem([{ ...validFields[0], default: "yes" }])).toContain("true or false")
    expect(settingsProblem([{ ...validFields[1], options: [] }])).toContain("options")
    expect(settingsProblem([{ ...validFields[1], default: "none" }])).toContain("options")
    expect(settingsProblem([{ ...validFields[2], min: 5, max: 1 }])).toContain("min")
    expect(settingsProblem([{ ...validFields[2], default: 9 }])).toContain("default")
    expect(settingsProblem([{ ...validFields[3], maxLength: 0 }])).toContain("maxLength")
    expect(settingsProblem([{ ...validFields[3], pattern: "[" }])).toContain("pattern")
    expect(settingsProblem([{ ...validFields[3], default: "ABC" }])).toContain("default")
  })
})

describe("checkSetting", () => {
  it("checks each field kind", () => {
    expect(checkSetting(validFields[0], true)).toEqual({ ok: true, value: true })
    expect(checkSetting(validFields[0], "no")).toEqual({ ok: false, issue: { kind: "type" } })
    expect(checkSetting(validFields[1], "fast")).toEqual({ ok: true, value: "fast" })
    expect(checkSetting(validFields[1], "other")).toEqual({ ok: false, issue: { kind: "choice" } })
    expect(checkSetting(validFields[2], 3)).toEqual({ ok: true, value: 3 })
    expect(checkSetting(validFields[2], 7)).toEqual({
      ok: false,
      issue: { kind: "range", min: 1, max: 5 },
    })
    expect(checkSetting(text, "  okay  ")).toEqual({ ok: true, value: "okay" })
    expect(checkSetting(text, "toolongtext")).toEqual({
      ok: false,
      issue: { kind: "length", max: 10 },
    })
    expect(checkSetting(text, "A1")).toEqual({ ok: false, issue: { kind: "format" } })
  })
})

describe("defaultSettingValues", () => {
  it("fills every field with its default", () => {
    expect(defaultSettingValues(validFields)).toEqual({
      enabled: true,
      mode: "safe",
      limit: 3,
      signature: "mail",
    })
  })
})

describe("checkSettingValues", () => {
  it("checks and trims the given values", () => {
    expect(checkSettingValues(validFields, { signature: "  mail  ", limit: 2 })).toEqual({
      ok: true,
      values: { signature: "mail", limit: 2 },
    })
  })

  it("refuses unknown keys and bad values", () => {
    expect(checkSettingValues(validFields, { other: 1 }).ok).toBe(false)
    expect(checkSettingValues(validFields, { limit: 8 }).ok).toBe(false)
    expect(checkSettingValues(validFields, []).ok).toBe(false)
  })
})
