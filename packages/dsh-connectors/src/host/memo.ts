export interface Memo {
  get<T>(key: string, compute: () => T): T
  invalidate(): void
}

export function createMemo(): Memo {
  let version = 0
  let cache = new Map<string, unknown>()
  return {
    get<T>(key: string, compute: () => T): T {
      if (cache.has(key)) return cache.get(key) as T
      const started = version
      const value = compute()
      if (version === started) cache.set(key, value)
      return value
    },
    invalidate() {
      version += 1
      cache = new Map()
    },
  }
}
