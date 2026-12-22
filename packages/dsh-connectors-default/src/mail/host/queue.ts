export interface WriteQueue {
  run<T>(job: () => Promise<T>): Promise<T>
}

export function createWriteQueue(): WriteQueue {
  let tail: Promise<void> = Promise.resolve()
  const ignore = () => {}
  return {
    run<T>(job: () => Promise<T>): Promise<T> {
      const result = tail.then(job)
      tail = result.then(ignore, ignore)
      return result
    },
  }
}
