const RELEASE_BRANCH = /^origin\/(?:main|release\/.+)$/

export function branchProblems(commit, branchRefs, contains) {
  if (branchRefs.some((ref) => RELEASE_BRANCH.test(ref) && contains(commit, ref))) return []
  return [
    `The tagged commit ${commit} is not on main or a release/* branch. Merge the release to main or a release branch, then tag a commit of it.`,
  ]
}
