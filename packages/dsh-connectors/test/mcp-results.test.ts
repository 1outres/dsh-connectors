import { describe, expect, it } from "vitest"
import type { ConnectorCaller, ImageInput } from "../src/contract"
import { mcpResult } from "../src/mcp/results"

const acceptedCaller = (images: ImageInput[]): ConnectorCaller => ({
  sessionId: "session",
  async admitImage(image) {
    images.push(image)
    return {
      ok: true,
      image: { id: "img-1", width: 1, height: 1, source: { width: 1, height: 1 } },
    }
  },
})

describe("the MCP result conversion", () => {
  it("joins text, resources and structure, and passes images on", async () => {
    const images: ImageInput[] = []
    const result = await mcpResult(
      {
        isError: false,
        content: [
          { type: "text", text: "done" },
          { type: "image", data: "AAAA", mimeType: "image/png" },
          { type: "audio", data: "AAAA", mimeType: "audio/wav" },
          { type: "resource_link", uri: "file:///a.txt", name: "a.txt", description: "A file" },
          { type: "resource", resource: { kind: "text", uri: "file:///b.txt", text: "hello" } },
          { type: "resource", resource: { kind: "blob", uri: "file:///c.bin", blob: "AAAA" } },
        ],
        structuredContent: { total: 1 },
      },
      acceptedCaller(images),
    )
    expect(images).toEqual([{ mediaType: "image/png", data: new Uint8Array([0, 0, 0]) }])
    expect(result).toEqual({
      text: [
        "done",
        "Audio (audio/wav, 3 bytes) was not passed on",
        "a.txt: file:///a.txt\nA file",
        "hello",
        "The file (3 bytes) was not passed on",
      ].join("\n\n"),
      images: [{ id: "img-1", width: 1, height: 1, source: { width: 1, height: 1 } }],
      data: { total: 1 },
    })
  })

  it("says when an image could not be passed on", async () => {
    const rejected = await mcpResult(
      { isError: false, content: [{ type: "image", data: "AAAA", mimeType: "image/png" }] },
      {
        sessionId: "session",
        async admitImage() {
          return { ok: false, reason: "the model does not see images" }
        },
      },
    )
    expect(rejected).toEqual({
      text: "The image (image/png) was not passed to the model: the model does not see images",
    })
    const noCaller = await mcpResult(
      { isError: false, content: [{ type: "image", data: "AAAA", mimeType: "image/png" }] },
      undefined,
    )
    expect(noCaller).toEqual({
      text: "The image (image/png) was not passed to the model: an approved action's result has no model to show it to",
    })
  })

  it("turns a server error into a tool error and refuses bad content", async () => {
    await expect(
      mcpResult({ isError: true, content: [{ type: "text", text: "it failed" }] }, undefined),
    ).rejects.toThrow("it failed")
    await expect(mcpResult({ isError: true, content: [] }, undefined)).rejects.toThrow(
      "The MCP server reported an error",
    )
    await expect(
      mcpResult(
        { isError: false, content: [{ type: "image", data: "!!", mimeType: "image/png" }] },
        undefined,
      ),
    ).rejects.toThrow("not base64")
    await expect(
      mcpResult(
        { isError: false, content: [{ type: "image", data: "AAAA", mimeType: "video/mp4" }] },
        undefined,
      ),
    ).rejects.toThrow("video/mp4")
  })
})
