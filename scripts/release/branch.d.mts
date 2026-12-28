export function branchProblems(
  commit: string,
  branchRefs: readonly string[],
  contains: (commit: string, ref: string) => boolean,
): string[]
