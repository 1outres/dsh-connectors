export interface RemoteCaller {
  readonly kind: string
}

export function requireOwner(caller: RemoteCaller | undefined, what: string): void {
  if (caller?.kind !== "owner") throw new Error(`only the owner of this DSH ${what}`)
}
