import { describe, expect, it } from "vitest"
import { SecretBytes } from "../src/contract"
import { redactFailure, redactMcpResult, redactorOf } from "../src/mcp/redaction"

const secretOf = (text: string) => SecretBytes.from(new TextEncoder().encode(text))

describe("redacting account variables from MCP output", () => {
  it("replaces every value of a secret", async () => {
    const redact = redactorOf([secretOf("s3cret"), secretOf("token")])
    await expect(redact("s3cret and token and s3cret")).resolves.toBe(
      "[redacted] and [redacted] and [redacted]",
    )
  })

  it("skips a secret that was wiped", async () => {
    const secret = secretOf("s3cret")
    secret.wipe()
    const redact = redactorOf([secret])
    await expect(redact("s3cret")).resolves.toBe("s3cret")
  })

  it("redacts the message and the stack of an error", async () => {
    const redact = redactorOf([secretOf("s3cret")])
    const error = new Error("the server refused s3cret")
    const redacted = await redactFailure(error, redact)
    expect(redacted).toBe(error)
    expect(error.message).toBe("the server refused [redacted]")
    expect(error.stack).toContain("[redacted]")
    expect(error.stack).not.toContain("s3cret")
  })

  it("redacts text, links, text resources and structured content of a result", async () => {
    const redact = redactorOf([secretOf("s3cret")])
    const result = await redactMcpResult(
      {
        isError: false,
        content: [
          { type: "text", text: "value s3cret" },
          { type: "resource_link", uri: "https://x/s3cret", name: "s3cret" },
          {
            type: "resource",
            resource: { kind: "text", uri: "https://x", text: "s3cret" },
          },
          { type: "image", data: "abc", mimeType: "image/png" },
        ],
        structuredContent: { token: "s3cret", nested: ["s3cret", { x: "s3cret" }] },
      },
      redact,
    )
    expect(result).toEqual({
      isError: false,
      content: [
        { type: "text", text: "value [redacted]" },
        { type: "resource_link", uri: "https://x/[redacted]", name: "[redacted]" },
        {
          type: "resource",
          resource: { kind: "text", uri: "https://x", text: "[redacted]" },
        },
        { type: "image", data: "abc", mimeType: "image/png" },
      ],
      structuredContent: { token: "[redacted]", nested: ["[redacted]", { x: "[redacted]" }] },
    })
  })
})
