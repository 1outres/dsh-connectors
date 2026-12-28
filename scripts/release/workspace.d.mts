export interface WorkspaceManifest {
  name: string
  version: string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

export interface WorkspaceEntry {
  path: string
  manifest: WorkspaceManifest
}

export function workspaceManifests(root: string): WorkspaceEntry[]
export function workspaceVersion(manifests: WorkspaceEntry[]): string
