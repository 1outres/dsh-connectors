export interface Lock {
  run<T>(work: () => Promise<T>): Promise<T>
}

export function createLock(): Lock {
  let tail: Promise<void> = Promise.resolve()
  const ignore = () => {}
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      const result = tail.then(work)
      tail = result.then(ignore, ignore)
      return result
    },
  }
}
