# @loutres/dsh-connectors-default/lettucemeet-provider

The LettuceMeet session token account provider of the default connectors. Row id `connector-lettucemeet-provider`.

## Getting a session token

1. Sign in at [lettucemeet.com](https://lettucemeet.com).
2. Open the browser's developer tools. In the Console, run `copy(localStorage.getItem('akoko:session_token'))`. You can also open Application → Local Storage and copy the value of `akoko:session_token`.
3. Paste the token into the Session token field when you connect the account.

The token can expire. If LettuceMeet returns HTTP 401, copy a new token and reconnect the account. The token is a secret. Do not share it.
