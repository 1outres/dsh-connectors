import type {
  CapabilityKey,
  ConnectorAccountRule,
  ConnectorIcon,
  ConnectorRequirements,
  ConnectorScope,
  ConnectorText,
  EntryBlock,
  TargetView,
} from "../contract"
import { isVisible, sameTarget } from "./entries"
import type { CatalogChoice, CatalogChoiceState, PageSubject } from "./hub-views"

export interface CatalogItemFacts {
  readonly id: string
  readonly name: ConnectorText
  readonly description: ConnectorText
  readonly icon: ConnectorIcon
  readonly accounts?: ConnectorAccountRule
  readonly requires?: ConnectorRequirements
}

export interface CatalogEntryFacts {
  readonly scope: ConnectorScope
  readonly connector?: string
}

export interface CatalogFacts {
  readonly items: readonly CatalogItemFacts[]
  readonly entries: readonly CatalogEntryFacts[]
  readonly targets: readonly TargetView[]
  readonly capabilities: readonly CapabilityKey[]
}

function targetKindOf(subject: PageSubject): string {
  return subject.kind === "global" ? subject.targetKind : subject.target.kind
}

function unmetBlock(
  item: CatalogItemFacts,
  subject: PageSubject,
  capabilities: readonly CapabilityKey[],
): EntryBlock | undefined {
  const allowed = item.requires?.targetKinds
  if (allowed !== undefined && !allowed.includes(targetKindOf(subject))) {
    return { kind: "target-kind", allowed: [...allowed] }
  }
  if (subject.kind === "global") return undefined
  const missing = (item.requires?.capabilities ?? []).filter((key) => !capabilities.includes(key))
  return missing.length === 0 ? undefined : { kind: "capabilities", missing }
}

function stateOf(
  item: CatalogItemFacts,
  subject: PageSubject,
  facts: CatalogFacts,
): CatalogChoiceState {
  const same = facts.entries.filter((entry) => entry.connector === item.id)
  const seen =
    subject.kind === "global"
      ? same.some((entry) => entry.scope.kind === "global")
      : same.some((entry) => isVisible(entry.scope, subject.target))
  if (seen) return { kind: "added" }
  if (subject.kind === "global") {
    const holders = facts.targets.filter((target) =>
      same.some((entry) => entry.scope.kind === "target" && sameTarget(entry.scope.target, target)),
    )
    if (holders.length > 0) return { kind: "added-elsewhere", targets: holders }
  }
  const block = unmetBlock(item, subject, facts.capabilities)
  return block === undefined ? { kind: "available" } : { kind: "unmet", block }
}

export function catalogChoices(subject: PageSubject, facts: CatalogFacts): CatalogChoice[] {
  return [...facts.items]
    .sort((left, right) => left.name.en.localeCompare(right.name.en))
    .map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description,
      icon: item.icon,
      ...(item.accounts === undefined ? {} : { accounts: item.accounts }),
      state: stateOf(item, subject, facts),
    }))
}
