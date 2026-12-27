import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import cloudflareSvg from "../../../rows/cloudflare/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { CloudflareAccess } from "./access"
import { CLOUDFLARE_PROVIDER } from "./provider"
import { accountZoneTools } from "./tools/accounts-zones"
import { cacheTools } from "./tools/cache"
import { d1Tools } from "./tools/d1"
import { dnsTools } from "./tools/dns"
import { kvTools } from "./tools/kv"
import { pageTools } from "./tools/pages"
import { r2Tools } from "./tools/r2"
import { workerTools } from "./tools/workers"

export const CLOUDFLARE_CONNECTOR = "cloudflare"

export interface CloudflareConnectorOptions {
  readonly maxUploadBytes: number
  readonly maxDownloadBytes: number
}

export function cloudflareConnector(
  options: CloudflareConnectorOptions,
): ConnectorDefinition<CloudflareAccess, undefined> {
  return {
    id: CLOUDFLARE_CONNECTOR,
    name: { en: "Cloudflare" },
    description: {
      en: "Read and change Cloudflare accounts, zones, DNS, Workers, Pages, R2, KV, D1 and cache. Reads are free; changes ask you first. D1 SQL always asks, even for SELECT.",
      ja: "Cloudflare のアカウント、ゾーン、DNS、Workers、Pages、R2、KV、D1、キャッシュを読み、変更します。読み取りは自由で、変更は先に確認します。D1 の SQL は SELECT でも先に確認します。",
    },
    icon: svgIcon(cloudflareSvg),
    sessions: { bot: "main" },
    accounts: { kind: "credential", provider: CLOUDFLARE_PROVIDER },
    tools: [
      ...accountZoneTools(),
      ...dnsTools(),
      ...workerTools(),
      ...pageTools(),
      ...r2Tools(options),
      ...kvTools(options),
      ...d1Tools(options),
      ...cacheTools(),
    ],
  }
}
