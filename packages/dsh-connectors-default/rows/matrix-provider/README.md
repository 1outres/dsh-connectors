# @loutres/dsh-connectors-default/matrix-provider

The Matrix access token account provider of the default connectors. Row id `connector-matrix-provider`.

The account has a homeserver URL and an access token. The token is checked with `GET /_matrix/client/v3/account/whoami`, and guest accounts are refused. The provider does not refresh tokens. Short-lived tokens from Matrix Authentication Service need to be copied again when they expire. The token is a secret: anyone with it can act as the account.
