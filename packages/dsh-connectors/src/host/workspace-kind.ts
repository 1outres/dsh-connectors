import type {
  Capabilities,
  CapabilityKey,
  CapabilityScope,
  ConnectorText,
  Disposer,
  TargetCapabilities,
  TargetKind,
  TargetLookup,
  TargetRef,
  TargetView,
} from "../contract"
import type { ConsentStore } from "./consents"
import { rootSessionOf } from "./session-root"
import type { WorkspaceFileAccess, WorkspaceFileReader } from "./workspace-files"
import { workspaceFilesRead, workspaceFilesWrite } from "./workspace-files"
import { createWorkspaceProcess, type HostSubprocess } from "./workspace-process"
import type { WorkspaceWriting } from "./workspace-write"

export interface WorkspaceTarget {
  readonly id: string
  readonly title: string
  readonly path: string
}

export interface WorkspaceKindDeps {
  readonly targets: () => readonly WorkspaceTarget[]
  readonly workspace: (id: string) => WorkspaceTarget | undefined
  readonly subscribe: (listener: () => void) => Disposer
  readonly sessionLink: (
    sessionId: string,
  ) =>
    | { readonly kind: "root" }
    | { readonly kind: "subagent"; readonly parent?: string | undefined }
    | undefined
  readonly workspaceOfSession: (sessionId: string) => string | undefined
  readonly executionHostOf: (sessionId: string) => string | undefined
  readonly readonlyFiles: () => WorkspaceFileReader | undefined
  readonly writing: WorkspaceWriting
  readonly consents: ConsentStore
  readonly hash: (text: string) => string
  readonly subprocess: () => HostSubprocess | undefined
  readonly maxDepth: number
}

const NAME: ConnectorText = { en: "Workspace", ja: "ワークスペース" }

export function createWorkspaceKind(deps: WorkspaceKindDeps): TargetKind {
  const access: WorkspaceFileAccess = {
    reader: deps.readonlyFiles,
    writing: () => deps.writing,
  }
  const workspacePathOf = (id: string): string | undefined => deps.workspace(id)?.path
  const targetOfSession = (sessionId: string): TargetLookup => {
    const root = rootSessionOf({ session: deps.sessionLink, maxDepth: deps.maxDepth }, sessionId)
    if (root === undefined) return { kind: "none" }
    const workspaceId = deps.workspaceOfSession(root)
    if (workspaceId === undefined) {
      return {
        kind: "refused",
        reason: { en: "this session does not belong to a Workspace" },
      }
    }
    const workspace = deps.workspace(workspaceId)
    if (workspace === undefined) return { kind: "none" }
    return { kind: "target", target: { kind: "workspace", id: workspace.id } }
  }
  return {
    id: "workspace",
    name: NAME,
    ownsScope: true,
    surface: { kind: "host", targetOfSession },
    approval: { kind: "inline" },
    list(): readonly TargetView[] {
      return deps.targets().map((workspace) => ({
        kind: "workspace",
        id: workspace.id,
        title: workspace.title,
      }))
    },
    subscribe(listener) {
      return deps.subscribe(listener)
    },
    capabilities(target: TargetRef): TargetCapabilities {
      const keys: CapabilityKey[] = ["files.read", "process"]
      if (deps.writing.available()) keys.push("files.write")
      return {
        keys,
        open<K extends CapabilityKey>(key: K, scope: CapabilityScope): Capabilities[K] {
          const workspace = deps.workspace(target.id)
          if (workspace === undefined)
            throw new Error(`the Workspace "${target.id}" no longer exists`)
          const hostId =
            scope.sessionId === undefined ? undefined : deps.executionHostOf(scope.sessionId)
          if (hostId !== undefined) {
            throw new Error(
              `the session "${scope.sessionId}" runs its tools on the execution host "${hostId}", so it cannot use the Workspace capability "${key}" on this machine`,
            )
          }
          switch (key) {
            case "files.read":
              return workspaceFilesRead(workspace.path, access) as Capabilities[K]
            case "files.write":
              return workspaceFilesWrite(workspace.path, scope.sessionId, access) as Capabilities[K]
            case "process":
              return createWorkspaceProcess({
                workspacePath: () => workspacePathOf(target.id),
                entryId: scope.entry.id,
                consents: deps.consents,
                hash: deps.hash,
                subprocess: deps.subprocess,
              }) as Capabilities[K]
            default:
              throw new Error(`the Workspace target has no capability "${key}"`)
          }
        },
      }
    },
  }
}
