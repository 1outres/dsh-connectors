import type { NativeBridge } from "./native"
import type { ServerConfigFile } from "./supervisor"

export function createServerConfigFile(
  native: Pick<NativeBridge, "readTextFile" | "remove" | "watch">,
): ServerConfigFile {
  return {
    read: (path) => native.readTextFile(path),
    remove: (path) => native.remove(path, { force: true }),
    watch: (path, listener) => native.watch(path, listener),
  }
}
