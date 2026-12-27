import type { SessionClass } from "../contract"

export function sessionClassKnown(
  sessionClasses: readonly SessionClass[] | undefined,
  id: string,
): boolean {
  return (sessionClasses ?? []).some((candidate) => candidate.id === id)
}

export function sessionClassMatches(
  sessionClasses: readonly SessionClass[],
  sessionClass: string | undefined,
  required: string | undefined,
): boolean {
  if (required === undefined) return true
  if (sessionClass === undefined) return false
  if (sessionClass === required) return true
  const current = sessionClasses.find((candidate) => candidate.id === sessionClass)
  return current?.within?.includes(required) === true
}

export function sessionClassOffered(
  sessionClasses: readonly SessionClass[],
  sessionClass: string | undefined,
  required: string | undefined,
): boolean {
  if (required === undefined || sessionClass === undefined) return true
  return sessionClassMatches(sessionClasses, sessionClass, required)
}

export function sessionClassProblem(
  sessionClasses: readonly SessionClass[] | undefined,
): string | undefined {
  const classes = sessionClasses ?? []
  const ids = new Set<string>()
  for (const candidate of classes) {
    if (typeof candidate.id !== "string" || candidate.id.trim() === "") {
      return "every session class needs an id"
    }
    if (ids.has(candidate.id)) {
      return `session class "${candidate.id}" appears more than once`
    }
    ids.add(candidate.id)
  }
  for (const candidate of classes) {
    const within = candidate.within
    if (within === undefined) continue
    if (!Array.isArray(within) || within.some((id) => typeof id !== "string" || id.trim() === "")) {
      return `the session class "${candidate.id}" must list session class ids in within`
    }
    for (const id of within) {
      if (!ids.has(id)) {
        return `the session class "${candidate.id}" is within an unknown session class "${id}"`
      }
    }
  }
  const byId = new Map(classes.map((candidate) => [candidate.id, candidate]))
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string): string | undefined => {
    if (visited.has(id)) return undefined
    if (visiting.has(id)) return `session class "${id}" is inside a cycle of within`
    visiting.add(id)
    for (const next of byId.get(id)?.within ?? []) {
      const problem = visit(next)
      if (problem !== undefined) return problem
    }
    visiting.delete(id)
    visited.add(id)
    return undefined
  }
  for (const candidate of classes) {
    const problem = visit(candidate.id)
    if (problem !== undefined) return problem
  }
  return undefined
}
