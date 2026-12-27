# @loutres/dsh-connectors-default/matrix

Read and write Matrix rooms with the connected Matrix accounts. It lists rooms, reads messages, threads, relations and members, searches, and sends, edits, redacts and reacts to messages. It also downloads and sends files, joins and leaves rooms, and creates rooms and direct chats. Changes ask first. End-to-end encrypted rooms are listed, but their messages are not read or sent as events. Row id `connector-matrix`.

## Connecting

The account has a homeserver URL and an access token. The token is checked with `GET /_matrix/client/v3/account/whoami`. Guest accounts are not supported.

The connector sends the token only to the homeserver you enter. It does not send it to media servers after a redirect.

A Matrix access token can expire or be signed out. Some homeservers, such as ones with Matrix Authentication Service, issue short-lived tokens. This connector does not refresh tokens. When the token stops working, connect the account again with a new access token. The token is a secret: anyone with it can act as the account.
