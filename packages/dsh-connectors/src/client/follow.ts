import type { StreamHandle } from "./dsh"
import type { Observable } from "./observable"

export const BASE_DELAY_MS = 1000
export const MAX_DELAY_MS = 30_000

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function nextDelay(delay: number): number {
  return Math.min(delay * 2, MAX_DELAY_MS)
}

function pause(
  ms: number,
  generation: Observable<object | undefined>,
  since: object | undefined,
): Promise<void> {
  return new Promise<void>((resolve) => {
    let off = () => {}
    const done = () => {
      clearTimeout(timer)
      off()
      resolve()
    }
    const reconnected = () => {
      const current = generation.getSnapshot()
      return current !== undefined && current !== since
    }
    const timer = setTimeout(done, ms)
    off = generation.subscribe(() => {
      if (reconnected()) done()
    })
  })
}

export interface FollowOptions<T> {
  readonly generation: Observable<object | undefined>
  open(): StreamHandle<T>
  item(value: T): void
  lost(message: string | undefined): void
}

export function followStream<T>(options: FollowOptions<T>): () => void {
  let disposed = false
  let stop: (() => void) | undefined
  void (async () => {
    let backoff = BASE_DELAY_MS
    while (!disposed) {
      const attempt = options.generation.getSnapshot()
      let failure: string | undefined
      try {
        const handle = options.open()
        stop = () => handle.dispose()
        for await (const value of handle) {
          if (disposed) return
          backoff = BASE_DELAY_MS
          options.item(value)
        }
      } catch (error) {
        failure = messageOf(error)
      } finally {
        stop = undefined
      }
      if (disposed) return
      options.lost(failure)
      await pause(backoff, options.generation, attempt)
      backoff = nextDelay(backoff)
    }
  })()
  return () => {
    disposed = true
    stop?.()
  }
}
