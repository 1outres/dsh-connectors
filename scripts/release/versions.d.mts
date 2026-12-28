import type { WorkspaceEntry } from "./workspace.mjs"

export const CONTRACT_VERSION_PATH: string
export function contractVersionOf(source: string): string
export function readContractVersion(root: string): string
export function versionProblems(tag: string, manifests: WorkspaceEntry[]): string[]
export function contractVersionProblems(contractVersion: string): string[]
export function baseDependencyProblems(manifests: WorkspaceEntry[]): string[]
export function releaseProblems(
  tag: string,
  manifests: WorkspaceEntry[],
  contractVersion: string,
): string[]
