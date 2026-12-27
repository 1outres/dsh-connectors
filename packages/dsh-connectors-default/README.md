# @loutres/dsh-connectors-default

The default connectors of the connector platform of DeepSeek Harness: Cloudflare, Cosense (Scrapbox), GitHub, Gmail, Google Calendar, Google Drive, LettuceMeet, Linear, Mattermost, Matrix, Notion, Outline, Redmine and Proton Mail.

The package lists `@loutres/dsh-connectors` in `dependencies`, and its `cordis.patch.yml` inserts the base bundle's `connector-hub` row first, so installing this bundle also loads the platform. After it, the patch inserts these rows:

| Row id                           | Row                                                    | What it does                                                                                               |
| -------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `connector-default`              | `@loutres/dsh-connectors-default`                      | Loads the browser bundle (the sender policy section) and serves the sender policy Remote.                  |
| `connector-mail`                 | `@loutres/dsh-connectors-default/mail`                 | The mail parts and the sender policy service the mail connectors share.                                    |
| `connector-google`               | `@loutres/dsh-connectors-default/google`               | The Google account provider (OAuth).                                                                       |
| `connector-outline-provider`     | `@loutres/dsh-connectors-default/outline-provider`     | The Outline account provider (API key).                                                                    |
| `connector-redmine-provider`     | `@loutres/dsh-connectors-default/redmine-provider`     | The Redmine account provider (API key).                                                                    |
| `connector-mattermost-provider`  | `@loutres/dsh-connectors-default/mattermost-provider`  | The Mattermost account provider (access token).                                                            |
| `connector-lettucemeet-provider` | `@loutres/dsh-connectors-default/lettucemeet-provider` | The LettuceMeet account provider (session token).                                                          |
| `connector-cloudflare-provider`  | `@loutres/dsh-connectors-default/cloudflare-provider`  | The Cloudflare account provider (API token).                                                               |
| `connector-proton-provider`      | `@loutres/dsh-connectors-default/proton-provider`      | The Proton account provider, through Proton Mail Bridge on the Host.                                       |
| `connector-notion-provider`      | `@loutres/dsh-connectors-default/notion-provider`      | The Notion account provider (API token).                                                                   |
| `connector-github-provider`      | `@loutres/dsh-connectors-default/github-provider`      | The GitHub account provider (personal access token).                                                       |
| `connector-linear-provider`      | `@loutres/dsh-connectors-default/linear-provider`      | The Linear account provider (personal API key).                                                            |
| `connector-scrapbox-provider`    | `@loutres/dsh-connectors-default/scrapbox-provider`    | The Cosense account provider (personal access token).                                                      |
| `connector-matrix-provider`      | `@loutres/dsh-connectors-default/matrix-provider`      | The Matrix account provider (access token).                                                                |
| `connector-gmail`                | `@loutres/dsh-connectors-default/gmail`                | Gmail: read, label and draft mail; sending and other visible changes ask first.                            |
| `connector-gcal`                 | `@loutres/dsh-connectors-default/gcal`                 | Google Calendar: read calendars, check free time and keep personal events.                                 |
| `connector-gdrive`               | `@loutres/dsh-connectors-default/gdrive`               | Google Drive: search, read and save files.                                                                 |
| `connector-outline`              | `@loutres/dsh-connectors-default/outline`              | Outline: search and read the wiki, write private drafts.                                                   |
| `connector-redmine`              | `@loutres/dsh-connectors-default/redmine`              | Redmine: search and read issues, projects, time entries and wiki pages.                                    |
| `connector-mattermost`           | `@loutres/dsh-connectors-default/mattermost`           | Mattermost: read channels, threads and messages; post and change them after approval.                      |
| `connector-lettucemeet`          | `@loutres/dsh-connectors-default/lettucemeet`          | LettuceMeet: read polls and answers, and manage polls and answers with approval.                           |
| `connector-cloudflare`           | `@loutres/dsh-connectors-default/cloudflare`           | Cloudflare: read accounts, zones, DNS, Workers, Pages, R2, KV and D1; changes ask first.                   |
| `connector-proton`               | `@loutres/dsh-connectors-default/proton`               | Proton Mail: read, file, label and draft mail.                                                             |
| `connector-notion`               | `@loutres/dsh-connectors-default/notion`               | Notion: search and read pages, data sources, comments and users; changes ask first.                        |
| `connector-github`               | `@loutres/dsh-connectors-default/github`               | GitHub: search and read repositories, issues, pull requests, Actions and notifications; changes ask first. |
| `connector-linear`               | `@loutres/dsh-connectors-default/linear`               | Linear: read issues, projects, cycles and documents, write after approval.                                 |
| `connector-scrapbox`             | `@loutres/dsh-connectors-default/scrapbox`             | Cosense: search and read pages, and change them with approval.                                             |
| `connector-matrix`               | `@loutres/dsh-connectors-default/matrix`               | Matrix: read and write rooms, threads and files; encrypted rooms are not read.                             |

GitHub accounts use a personal access token. Fine-grained tokens reach narrow repository access; notifications and events need a classic token with the `notifications` scope. See [GitHub connector setup](../../docs/github-connector-setup.md).

Each connector shows the icon of its row. The mail connectors (Gmail and Proton Mail) add a section to their detail page in the connector settings: for each account they use, choose how to treat unknown senders and keep a list of addresses and domains to allow or deny. Senders waiting for an answer appear at the top of the connector pages.

An account's sender policy can be imported once, while the account has no policy yet. The import keeps the choice for unknown senders and every rule with its match, verdict, decision time and origin. It refuses an account that already has a policy and a policy that is not valid. Open sender inquiries are not imported: the next mail from such a sender opens a new inquiry, and the account's owner is asked again.

The public module `@loutres/dsh-connectors-default/mail-service` exports `connectorDefaultMailOf(ctx)` and the `MailImports` type with the sender policy types, so another package can import a sender policy through the `connectorDefaultMail` service.

The package uses only the public modules of the platform: `@loutres/dsh-connectors/contract`, `/service` and `/client`.
