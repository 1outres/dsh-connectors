export const TEXT_LOADERS = { ".txt": "text" }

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
