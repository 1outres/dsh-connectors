export function lock(tools: { restrict(options: unknown): void }): void {
  tools.restrict({ allow: [] })
}
