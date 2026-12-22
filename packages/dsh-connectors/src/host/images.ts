import type { ConnectorCaller, ImageAdmission, ImageInput } from "../contract"

export interface ImageRef {
  readonly attachmentId: string
  readonly mediaType: string
  readonly bytes: number
  readonly width: number
  readonly height: number
  readonly name?: string
  readonly originalDimensions?: { readonly width: number; readonly height: number }
}

export interface ImageServices {
  readonly attachments: {
    saveImages(inputs: readonly ImageInput[]): Promise<readonly ImageRef[]>
    readImageRequest(
      ref: ImageRef,
      target: unknown,
      signal?: AbortSignal,
    ): Promise<{ readonly width: number; readonly height: number }>
  }
  readonly llm: {
    resolveModelInfo(
      provider: string,
      model: string,
      signal?: AbortSignal,
    ): Promise<{ readonly inputModalities?: readonly string[] }>
    imageRequestTarget(provider: string, model: string, ref: ImageRef): unknown
  }
}

export interface ImageAdmissionDeps {
  readonly services: () => ImageServices | undefined
  readonly route: (
    sessionId: string,
  ) => { readonly provider: string; readonly model: string } | undefined
  readonly newId: () => string
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createImageCaller(
  deps: ImageAdmissionDeps,
  sessionId: string,
  signal: AbortSignal,
): ConnectorCaller {
  const refuse = (reason: string): ImageAdmission => ({ ok: false, reason })
  return {
    sessionId,
    async admitImage(input: ImageInput): Promise<ImageAdmission> {
      const services = deps.services()
      if (services === undefined) return refuse("DSH's attachment store is not available")
      const route = deps.route(sessionId)
      if (route === undefined) return refuse("the calling model could not be resolved")
      try {
        const info = await services.llm.resolveModelInfo(route.provider, route.model, signal)
        if (!info.inputModalities?.includes("image")) {
          return refuse(`the model "${route.model}" does not take images`)
        }
        signal.throwIfAborted()
        const [ref] = await services.attachments.saveImages([input])
        if (ref === undefined) return refuse("the attachment store stored nothing")
        const target = services.llm.imageRequestTarget(route.provider, route.model, ref)
        const sent = await services.attachments.readImageRequest(ref, target, signal)
        const source = ref.originalDimensions ?? { width: ref.width, height: ref.height }
        return {
          ok: true,
          image: {
            id: deps.newId(),
            width: sent.width,
            height: sent.height,
            source: { width: source.width, height: source.height },
          },
        }
      } catch (error) {
        signal.throwIfAborted()
        return refuse(`the image was not admitted: ${messageOf(error)}`)
      }
    },
  }
}
