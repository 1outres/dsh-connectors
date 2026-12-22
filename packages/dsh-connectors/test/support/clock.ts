export interface FakeClock {
  now(): number
  later(ms: number, work: () => void): () => void
  advance(ms: number): Promise<void>
  flush(): Promise<void>
}

interface Task {
  readonly at: number
  readonly order: number
  readonly work: () => void
  cancelled: boolean
}

export function fakeClock(start = 10_000): FakeClock {
  let time = start
  let order = 0
  const tasks: Task[] = []

  const flush = async () => {
    for (let round = 0; round < 40; round += 1) await Promise.resolve()
    await new Promise<void>((resolve) => setImmediate(resolve))
    for (let round = 0; round < 40; round += 1) await Promise.resolve()
  }

  const dueAt = (target: number) => {
    const due = tasks.filter((task) => !task.cancelled && task.at <= target)
    due.sort((left, right) => left.at - right.at || left.order - right.order)
    return due[0]
  }

  return {
    now: () => time,
    later(ms, work) {
      const task: Task = {
        at: time + ms,
        order: ++order,
        work,
        cancelled: false,
      }
      tasks.push(task)
      return () => {
        task.cancelled = true
      }
    },
    async advance(ms) {
      const target = time + ms
      for (;;) {
        const due = dueAt(target)
        if (due === undefined) break
        tasks.splice(tasks.indexOf(due), 1)
        time = Math.max(time, due.at)
        due.work()
        await flush()
      }
      time = target
      await flush()
    },
    flush,
  }
}
