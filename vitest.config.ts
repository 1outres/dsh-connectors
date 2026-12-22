import { fileURLToPath } from "node:url"
import { configDefaults, defineConfig } from "vitest/config"

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@loutres\/dsh-connectors$/,
        replacement: fileURLToPath(
          new URL("./packages/dsh-connectors/src/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@loutres\/dsh-connectors\/([a-z0-9-]+)$/,
        replacement: fileURLToPath(
          new URL("./packages/dsh-connectors/src/modules/$1.ts", import.meta.url),
        ),
      },
      {
        find: /^@loutres\/dsh-connectors-default\/([a-z0-9-]+)$/,
        replacement: fileURLToPath(
          new URL("./packages/dsh-connectors-default/src/$1/index.ts", import.meta.url),
        ),
      },
    ],
  },
  test: {
    include: ["packages/*/test/**/*.test.ts", "test/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "test/fixtures/**"],
  },
})
