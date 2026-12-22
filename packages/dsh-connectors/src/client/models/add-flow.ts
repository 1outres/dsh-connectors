import type { ConnectorJson, ConnectorScope } from "../../contract"
import type { NewEntryRequest, PageSubject, TargetKindView } from "../../shared/hub-views"

export type ScopeChoice = "target" | "global"

export interface AddDraft {
  readonly source: string
  readonly input: ConnectorJson
  readonly scope: ScopeChoice
  readonly initially: Readonly<Record<string, boolean>>
  readonly accounts: readonly string[]
}

export function pageTargetKind(subject: PageSubject): string {
  return subject.kind === "global" ? subject.targetKind : subject.target.kind
}

export function startDraft(
  subject: PageSubject,
  kinds: readonly TargetKindView[],
  source: string,
  input: ConnectorJson,
): AddDraft {
  const own = pageTargetKind(subject)
  return {
    source,
    input,
    scope: subject.kind === "global" ? "global" : "target",
    initially: Object.fromEntries(kinds.map((kind) => [kind.id, kind.id === own])),
    accounts: [],
  }
}

export function scopeOf(subject: PageSubject, choice: ScopeChoice): ConnectorScope {
  if (choice === "target" && subject.kind === "target") {
    return { kind: "target", target: subject.target }
  }
  return { kind: "global" }
}

export function newEntryRequest(subject: PageSubject, draft: AddDraft): NewEntryRequest {
  const scope = scopeOf(subject, draft.scope)
  return {
    source: { id: draft.source, input: draft.input },
    scope,
    accounts: [...draft.accounts],
    settings: {},
    permissions: {},
    ...(scope.kind === "global" ? { initially: { ...draft.initially } } : {}),
  }
}
