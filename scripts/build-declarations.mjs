import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { BASE_DIRECTORY } from "./package-kinds.mjs"

const root = fileURLToPath(new URL("..", import.meta.url))
const tsc = join(root, "node_modules", "typescript", "bin", "tsc")
const outDir = join(root, "packages", BASE_DIRECTORY, "lib")

const entryDeclarations = {
  contract: 'export * from "./contract/index"\n',
  mcp: 'export * from "./modules/mcp"\n',
  service: 'export * from "./modules/service"\n',
  client: 'export * from "./client/index"\n',
}

export async function buildDeclarations() {
  execFileSync(process.execPath, [tsc, "-p", join(root, "tsconfig.declarations.json")], {
    cwd: root,
    stdio: "inherit",
  })
  await Promise.all(
    Object.entries(entryDeclarations).map(([name, text]) =>
      writeFile(join(outDir, `${name}.d.ts`), text),
    ),
  )
}
