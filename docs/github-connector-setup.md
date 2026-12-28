# GitHub connector setup

The GitHub connector (`connector-github`) connects to github.com or GitHub Enterprise Server with a personal access token (PAT). The provider checks the token with `GET /user` and shows the GitHub login as the account name.

## Token types

Two kinds of PAT work with the same provider. The connector does not reject a token by its format.

| Token            | Use it for                                                           | Limits                                                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fine-grained PAT | Narrow access to selected repositories and permissions               | GitHub does not accept it for the Notifications API. The notification tools and events fail with a message that names the classic token and the scope. Everything else works. |
| Classic PAT      | Notifications and events, or when a fine-grained token is not enough | Its scopes are wider. It reaches every repository the account can use.                                                                                                        |

If you need notifications and events, make a classic token with the `notifications` scope. The `repo` scope also allows notifications; use `notifications` alone if the connector only needs to read and mark notifications.

## Create a token

1. Open GitHub: Settings → Developer settings → Personal access tokens.
2. For narrow access, choose **Fine-grained tokens** and give the token only the repositories it needs.
3. For notifications and events, choose **Tokens (classic)** and add the `notifications` scope (and the other scopes the connector needs).
4. Set an expiration date. When the token expires, connect the account again with a new token.
5. In the connector settings, the GitHub API URL starts with `https://api.github.com` for github.com. Paste the token. For GitHub Enterprise Server, change the URL to `https://HOSTNAME/api/v3`.

## Repository permissions for fine-grained tokens

| Permission           | What it allows                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------ |
| Metadata: read       | Repository and organization information                                                    |
| Contents: read       | Files, directories, commits, branches and search                                           |
| Contents: write      | Creating, changing and deleting files, and creating branches                               |
| Issues: read         | Issues, comments, labels and assignees                                                     |
| Issues: write        | Creating and changing issues and comments; labels and assignees                            |
| Pull requests: read  | Pull requests, their files and reviews                                                     |
| Pull requests: write | Creating and changing pull requests, reviews and merges; pull request labels and assignees |
| Actions: read        | Workflow runs, jobs and logs                                                               |
| Actions: write       | Re-running workflows                                                                       |
| Workflows: write     | Changing files under `.github/workflows/`, with Contents: write                            |

Labels and assignees need either Issues: write or Pull requests: write. An organization may also require you to authorize the token for SSO.

Classic tokens need the `repo` scope for repository access, `notifications` for notifications, and `workflow` for changing files under `.github/workflows/`. A read-only classic token can use `public_repo` for public repositories.

## What the connector does not do

The connector reads and changes GitHub through the REST API. It does not clone or push repositories; the bot's VM uses its own git credentials for that. It cannot upload files to issues or pull requests, and it writes only UTF-8 text files through the contents API. Binary files and files larger than 1 MiB are not read as text.

Notifications and events need a classic token. With a fine-grained token, the connector does not fall back to search polling.
