import type { CloudflareAccount } from "../cloudflare/answers"

export function accountNamesLabel(accounts: readonly CloudflareAccount[]): string {
  const names = accounts.map((account) => account.name)
  if (names.length <= 3) return names.join(", ")
  return `${names.slice(0, 3).join(", ")} +${names.length - 3}`
}

export function accountLabel(accounts: readonly CloudflareAccount[], tokenId: string): string {
  const short = tokenId.slice(0, 8)
  const names = accountNamesLabel(accounts)
  return names === "" ? short : `${names} (${short})`
}
