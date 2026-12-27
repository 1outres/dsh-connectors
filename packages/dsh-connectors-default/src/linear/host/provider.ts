import type {
  CredentialConnectionProvider,
  CredentialVerification,
} from "@loutres/dsh-connectors/contract"
import type { LinearAccess } from "./access"
import { createLinearApi } from "./linear/api"
import { createLinearClient } from "./linear/client"
import { LinearError, refusalOf } from "./linear/failure"

export const LINEAR_PROVIDER = "linear"

export const LINEAR_GUIDE = "https://linear.app/docs/api-and-webhooks"

const MAX_SUGGESTED_LABEL = 43

function labelOf(name: string, organization: string): string {
  const label = `${name} (${organization})`
  if (label.length <= MAX_SUGGESTED_LABEL) return label
  return `${label.slice(0, MAX_SUGGESTED_LABEL - 1)}…`
}

export function linearProvider(): CredentialConnectionProvider<LinearAccess> {
  return {
    kind: "credential",
    id: LINEAR_PROVIDER,
    name: "Linear",
    guide: LINEAR_GUIDE,
    server: { kind: "fixed", url: "https://api.linear.app/graphql" },
    fields: [
      {
        key: "api-key",
        kind: "secret",
        label: { en: "API key", ja: "API キー" },
        help: {
          en: "Make it in Linear: Settings → Security & access → Personal API keys. Give it Read and Write, or limit it to the teams this connector needs.",
          ja: "Linear の「Settings → Security & access → Personal API keys」で作ります。Read と Write の権限を付けます。必要なチームだけに制限してもよいです。",
        },
        maxLength: 128,
      },
    ],
    http: {
      secret: "api-key",
      authorization: { kind: "header", name: "Authorization" },
      rejected: [401],
    },
    async verify(check, signal): Promise<CredentialVerification> {
      const client = createLinearClient(createLinearApi(check.http))
      try {
        const viewer = await client.viewer(signal)
        return {
          ok: true,
          account: {
            subject: viewer.id,
            name: viewer.name,
            ...(viewer.email === "" ? {} : { email: viewer.email }),
          },
          label: labelOf(viewer.name, viewer.organization.name),
        }
      } catch (error) {
        if (error instanceof LinearError) return { ok: false, reason: refusalOf(error.failure) }
        throw error
      }
    },
    open(opened) {
      return {
        viewerId: opened.info.account.subject,
        client: createLinearClient(createLinearApi(opened.http)),
      }
    },
  }
}
