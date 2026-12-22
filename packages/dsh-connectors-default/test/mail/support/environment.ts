import type { TestEnvironment } from "../../support/harness"

export function memoryEnvironment(): TestEnvironment {
  const files = new Map<string, Uint8Array>()
  return {
    files,
    workspace: "/home/bot/workspace",
    async readFile(path) {
      const data = files.get(path)
      if (data === undefined) throw new Error(`no such file ${path}`)
      return data
    },
    async writeFile(path, data) {
      files.set(path, data)
    },
  }
}
