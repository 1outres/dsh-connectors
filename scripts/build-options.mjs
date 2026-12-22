export const TEXT_LOADERS = { ".txt": "text", ".svg": "text" }

const HOST_OPTIONS = {
  bundle: true,
  packages: "external",
  external: ["@loutres/*"],
  loader: TEXT_LOADERS,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  supported: { "import-attributes": true },
  logLevel: "warning",
}

export const CHUNK_NAMES = "chunks/[name]-[hash]"

export function hostBuildOptions(entry, outfile) {
  return { ...HOST_OPTIONS, entryPoints: [entry], outfile }
}

export function splitHostBuildOptions(entryPoints, outdir) {
  return { ...HOST_OPTIONS, entryPoints, outdir, splitting: true, chunkNames: CHUNK_NAMES }
}

export const CLIENT_EXTERNALS = ["react", "react/jsx-runtime", "react-dom", "@loutres/*"]

export function clientBuildOptions(entry) {
  return {
    entryPoints: [entry],
    bundle: true,
    external: CLIENT_EXTERNALS,
    format: "cjs",
    platform: "browser",
    target: "es2020",
    jsx: "automatic",
    logLevel: "warning",
    write: false,
  }
}
