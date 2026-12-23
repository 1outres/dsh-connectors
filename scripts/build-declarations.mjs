import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { BASE_DIRECTORY, DEFAULT_DIRECTORY } from "./package-kinds.mjs"

const root = fileURLToPath(new URL("..", import.meta.url))
const tsc = join(root, "node_modules", "typescript", "bin", "tsc")

const builds = [
  {
    config: "tsconfig.declarations.json",
    outDir: join(root, "packages", BASE_DIRECTORY, "lib"),
    entries: {
      contract: 'export * from "./contract/index"\n',
      mcp: 'export * from "./modules/mcp"\n',
      service: 'export * from "./modules/service"\n',
      client: 'export * from "./client/index"\n',
    },
  },
  {
    config: "tsconfig.declarations.default.json",
    outDir: join(root, "packages", DEFAULT_DIRECTORY, "lib"),
    entries: {
      "mail-service": 'export * from "./modules/mail-service"\n',
    },
  },
]

export async function buildDeclarations() {
  for (const build of builds) {
    execFileSync(process.execPath, [tsc, "-p", join(root, build.config)], {
      cwd: root,
      stdio: "inherit",
    })
    await Promise.all(
      Object.entries(build.entries).map(([name, text]) =>
        writeFile(join(build.outDir, `${name}.d.ts`), text),
      ),
    )
  }
}
