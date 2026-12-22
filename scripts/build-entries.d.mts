export interface PackageEntry {
  readonly output: string
  readonly path: string
}
export function packageEntries(directoryName: string, packageDir: string): PackageEntry[]
export function entryPointMap(entries: readonly PackageEntry[]): Record<string, string>
export const CLIENT_EXTENSIONS: readonly string[]
export function clientEntry(packageDir: string): string | undefined
