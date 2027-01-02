export interface LatestSaver<T> {
  save(value: T): void
}

export interface LatestSaverDeps<T> {
  readonly write: (value: T) => Promise<boolean>
  readonly started: () => void
  readonly finished: (ok: boolean) => void
}

export function createLatestSaver<T>(deps: LatestSaverDeps<T>): LatestSaver<T> {
  let next: { readonly value: T } | undefined
  let running = false
  const drain = async (): Promise<boolean> => {
    while (next !== undefined) {
      const { value } = next
      next = undefined
      if (!(await deps.write(value))) {
        next = undefined
        return false
      }
    }
    return true
  }
  return {
    save(value) {
      next = { value }
      if (running) return
      running = true
      deps.started()
      void drain()
        .catch(() => false)
        .then((ok) => {
          running = false
          deps.finished(ok)
        })
    },
  }
}
