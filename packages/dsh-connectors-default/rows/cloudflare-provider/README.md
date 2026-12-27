# @loutres/dsh-connectors-default/cloudflare-provider

The Cloudflare user API token account provider of the default connectors. Row id `connector-cloudflare-provider`.

## Create a token

1. Open the Cloudflare dashboard and go to My Profile > API Tokens.
2. Choose Create Token and make a user API token. Do not use the Global API Key or an account-owned token.
3. Limit the token to the accounts and zones you want this connector to use.
4. Add the permissions from the table below.
5. Paste the token value into the Cloudflare connection form. The value is stored as the `api-token` secret and is not shown in labels, logs or approval snapshots.

Account Settings Read is required. The account names in the connection label come only from `GET /accounts`. Without this permission, or when the token has no account in its scope, the connection is refused and names Account Settings Read.

A read-only token can use the Read permission instead of Edit. In that case, the tools that change Cloudflare content fail with the API's 403 response.

| Scope   | Permission         | Access | Used for                                                  |
| ------- | ------------------ | ------ | --------------------------------------------------------- |
| Account | Account Settings   | Read   | Account list and display names. Required.                 |
| Account | Workers Scripts    | Edit   | Workers, versions, deployments and bindings.              |
| Account | Cloudflare Pages   | Edit   | Pages projects, deployments, logs, retries and rollbacks. |
| Account | Workers KV Storage | Edit   | KV namespaces, keys and values.                           |
| Account | D1                 | Edit   | D1 databases, schemas and SQL.                            |
| Account | Workers R2 Storage | Edit   | R2 buckets and objects.                                   |
| Zone    | Zone               | Read   | Zone list and details.                                    |
| Zone    | Zone Settings      | Read   | Zone settings.                                            |
| Zone    | DNS                | Edit   | DNS records.                                              |
| Zone    | Cache Purge        | Purge  | Cache purges.                                             |

The connection label contains the account names and the first 8 characters of the token id. The platform adds the host of the connection in parentheses.
