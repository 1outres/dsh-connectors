import { describe, expect, it } from "vitest"
import type { ImageInput } from "../src/contract"
import { createImageCaller, type ImageRef, type ImageServices } from "../src/host/images"

const input: ImageInput = { mediaType: "image/png", data: new Uint8Array([1, 2]) }

function services(
  log: string[],
  over: {
    readonly attachments?: Partial<ImageServices["attachments"]>
    readonly llm?: Partial<ImageServices["llm"]>
  } = {},
): ImageServices {
  return {
    attachments: {
      async saveImages(inputs) {
        log.push(`save ${inputs.length}`)
        return [
          {
            attachmentId: "att-1",
            mediaType: "image/png",
            bytes: 2,
            width: 2,
            height: 3,
            originalDimensions: { width: 4, height: 5 },
          } satisfies ImageRef,
        ]
      },
      async readImageRequest(ref, _target, signal) {
        log.push(`read ${ref.attachmentId} signal=${signal !== undefined}`)
        return { width: 1, height: 2 }
      },
      ...over.attachments,
    },
    llm: {
      async resolveModelInfo(provider, model, signal) {
        log.push(`info ${provider}/${model} signal=${signal !== undefined}`)
        return { inputModalities: ["text", "image"] }
      },
      imageRequestTarget(provider, model, ref) {
        log.push(`target ${provider}/${model}/${ref.attachmentId}`)
        return { provider, model }
      },
      ...over.llm,
    },
  }
}

describe("the Host image caller", () => {
  it("admits an image with the model dimensions and the source dimensions", async () => {
    const log: string[] = []
    let ids = 0
    const caller = createImageCaller(
      {
        services: () => services(log),
        route: () => ({ provider: "p", model: "m" }),
        newId: () => `img-${++ids}`,
      },
      "s1",
      new AbortController().signal,
    )
    expect(await caller.admitImage(input)).toEqual({
      ok: true,
      image: { id: "img-1", width: 1, height: 2, source: { width: 4, height: 5 } },
    })
    expect(log).toEqual([
      "info p/m signal=true",
      "save 1",
      "target p/m/att-1",
      "read att-1 signal=true",
    ])
  })

  it("uses the stored dimensions when the source has none", async () => {
    const log: string[] = []
    const caller = createImageCaller(
      {
        services: () =>
          services(log, {
            attachments: {
              saveImages: async (): Promise<readonly ImageRef[]> => [
                { attachmentId: "a", mediaType: "image/png", bytes: 1, width: 7, height: 8 },
              ],
              readImageRequest: async () => ({ width: 3, height: 4 }),
            },
          }),
        route: () => ({ provider: "p", model: "m" }),
        newId: () => "img",
      },
      "s1",
      new AbortController().signal,
    )
    expect(await caller.admitImage(input)).toEqual({
      ok: true,
      image: { id: "img", width: 3, height: 4, source: { width: 7, height: 8 } },
    })
  })

  it("refuses with clear reasons when services, route or model do not allow images", async () => {
    const noServices = createImageCaller(
      { services: () => undefined, route: () => ({ provider: "p", model: "m" }), newId: () => "x" },
      "s1",
      new AbortController().signal,
    )
    expect(await noServices.admitImage(input)).toEqual({
      ok: false,
      reason: "DSH's attachment store is not available",
    })
    const noRoute = createImageCaller(
      { services: () => services([]), route: () => undefined, newId: () => "x" },
      "s1",
      new AbortController().signal,
    )
    expect(await noRoute.admitImage(input)).toEqual({
      ok: false,
      reason: "the calling model could not be resolved",
    })
    const textOnly = createImageCaller(
      {
        services: () =>
          services([], { llm: { resolveModelInfo: async () => ({ inputModalities: ["text"] }) } }),
        route: () => ({ provider: "p", model: "m" }),
        newId: () => "x",
      },
      "s1",
      new AbortController().signal,
    )
    expect(await textOnly.admitImage(input)).toEqual({
      ok: false,
      reason: 'the model "m" does not take images',
    })
  })

  it("refuses when the attachment store stores nothing and reports failures", async () => {
    const empty = createImageCaller(
      {
        services: () => services([], { attachments: { saveImages: async () => [] } }),
        route: () => ({ provider: "p", model: "m" }),
        newId: () => "x",
      },
      "s1",
      new AbortController().signal,
    )
    expect(await empty.admitImage(input)).toEqual({
      ok: false,
      reason: "the attachment store stored nothing",
    })
    const failing = createImageCaller(
      {
        services: () =>
          services([], {
            attachments: {
              saveImages: async () => {
                throw new Error("disk full")
              },
            },
          }),
        route: () => ({ provider: "p", model: "m" }),
        newId: () => "x",
      },
      "s1",
      new AbortController().signal,
    )
    expect(await failing.admitImage(input)).toEqual({
      ok: false,
      reason: "the image was not admitted: disk full",
    })
  })

  it("forwards cancellation", async () => {
    const control = new AbortController()
    const caller = createImageCaller(
      {
        services: () =>
          services([], {
            llm: {
              resolveModelInfo: async () => {
                control.abort()
                return { inputModalities: ["image"] }
              },
            },
          }),
        route: () => ({ provider: "p", model: "m" }),
        newId: () => "x",
      },
      "s1",
      control.signal,
    )
    await expect(caller.admitImage(input)).rejects.toMatchObject({ name: "AbortError" })
  })
})
