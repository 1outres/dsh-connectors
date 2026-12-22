export function wire(ctx: { effect(setup: () => () => void): void }): void {
  ctx.effect(() => {
    return () => {
      void Promise.resolve()
    }
  })
}
