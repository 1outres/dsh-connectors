import type { BuildOptions } from "esbuild"
export const TEXT_LOADERS: Readonly<Record<string, string>>
export const CHUNK_NAMES: string
export function hostBuildOptions(entry: string, outfile: string): BuildOptions
export function splitHostBuildOptions(
  entryPoints: readonly string[] | Readonly<Record<string, string>>,
  outdir: string,
): BuildOptions
export const CLIENT_EXTERNALS: readonly string[]
export function clientBuildOptions(entry: string): BuildOptions & { readonly write: false }
