import {
  checkSenderMatch,
  coversFreemail,
  type SenderMatchKind,
  type SenderPolicyView,
  type SenderRule,
  type SenderRuleChange,
  type SendersSnapshot,
  type SenderVerdict,
} from "../mail/shared/senders"

export interface RuleDraft {
  readonly kind: SenderMatchKind
  readonly value: string
  readonly verdict: SenderVerdict
}

export const EMPTY_RULE: RuleDraft = { kind: "address", value: "", verdict: "allow" }

export type RuleCheck =
  | { readonly ok: true; readonly change: SenderRuleChange; readonly freemail: boolean }
  | { readonly ok: false; readonly problem: "empty" | "address" | "domain" }

export function checkRule(draft: RuleDraft): RuleCheck {
  if (draft.value.trim() === "") return { ok: false, problem: "empty" }
  const checked = checkSenderMatch({ kind: draft.kind, value: draft.value })
  if (!checked.ok) return { ok: false, problem: draft.kind }
  return {
    ok: true,
    change: { match: checked.match, verdict: draft.verdict },
    freemail: draft.verdict === "allow" && coversFreemail(checked.match),
  }
}

export function sortedRules(rules: readonly SenderRule[]): readonly SenderRule[] {
  return [...rules].sort(
    (left, right) =>
      left.match.kind.localeCompare(right.match.kind) ||
      left.match.value.localeCompare(right.match.value),
  )
}

export function policiesOf(
  snapshot: SendersSnapshot,
  connectionIds: readonly string[],
): readonly SenderPolicyView[] {
  return connectionIds.flatMap((id) => {
    const view = snapshot.accounts.find((account) => account.connectionId === id)
    return view === undefined ? [] : [view]
  })
}

export function waitingOf(view: SenderPolicyView): number {
  return view.inquiries.filter((inquiry) => inquiry.status.state === "pending").length
}
