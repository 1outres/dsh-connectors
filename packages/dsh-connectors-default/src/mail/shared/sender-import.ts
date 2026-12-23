import {
  parseSenderMatch,
  parseSenderUnknown,
  SENDER_VERDICTS,
  type SenderMatch,
  type SenderPolicy,
  type SenderRule,
  type SenderRuleOrigin,
} from "./senders"

function onlyKeys(input: object, allowed: readonly string[], message: string): void {
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new Error(message)
}

function matchOf(input: unknown): SenderMatch {
  const match = parseSenderMatch(input)
  onlyKeys(input as object, ["kind", "value"], "a sender match has an unknown field")
  return match
}

function originOf(input: unknown): SenderRuleOrigin {
  if (typeof input !== "object" || input === null) {
    throw new Error("a sender rule's origin is an object")
  }
  onlyKeys(input, ["surface", "who", "place"], "a sender rule's origin has an unknown field")
  const { surface, who, place } = input as {
    readonly surface?: unknown
    readonly who?: unknown
    readonly place?: unknown
  }
  if (typeof surface !== "string" || surface === "") {
    throw new Error("a sender rule's origin has no surface")
  }
  if (who !== undefined && (typeof who !== "string" || who === "")) {
    throw new Error("a sender rule's origin has an empty person")
  }
  if (place !== undefined && (typeof place !== "string" || place === "")) {
    throw new Error("a sender rule's origin has an empty place")
  }
  return {
    surface,
    ...(who === undefined ? {} : { who }),
    ...(place === undefined ? {} : { place }),
  }
}

function ruleOf(input: unknown): SenderRule {
  if (typeof input !== "object" || input === null) throw new Error("a sender rule is an object")
  onlyKeys(input, ["match", "verdict", "decidedAt", "origin"], "a sender rule has an unknown field")
  const { match, verdict, decidedAt, origin } = input as {
    readonly match?: unknown
    readonly verdict?: unknown
    readonly decidedAt?: unknown
    readonly origin?: unknown
  }
  if (!SENDER_VERDICTS.includes(verdict as never)) {
    throw new Error("a sender rule's verdict is allow or deny")
  }
  if (typeof decidedAt !== "number" || !Number.isInteger(decidedAt) || decidedAt < 0) {
    throw new Error("a sender rule's decidedAt is not a time in milliseconds")
  }
  return {
    match: matchOf(match),
    verdict: verdict as SenderRule["verdict"],
    decidedAt,
    origin: originOf(origin),
  }
}

export function parseSenderPolicy(input: unknown): SenderPolicy {
  if (typeof input !== "object" || input === null) throw new Error("a sender policy is an object")
  onlyKeys(input, ["unknown", "rules"], "a sender policy has an unknown field")
  const { unknown, rules } = input as { readonly unknown?: unknown; readonly rules?: unknown }
  if (!Array.isArray(rules)) throw new Error("a sender policy's rules are a list")
  const parsed: SenderRule[] = []
  for (const item of rules as unknown[]) {
    const rule = ruleOf(item)
    if (
      parsed.some(
        (each) => each.match.kind === rule.match.kind && each.match.value === rule.match.value,
      )
    ) {
      throw new Error(`${rule.match.value} is listed twice`)
    }
    parsed.push(rule)
  }
  return { unknown: parseSenderUnknown(unknown), rules: parsed }
}
