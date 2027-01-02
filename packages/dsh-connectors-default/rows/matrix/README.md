# @loutres/dsh-connectors-default/matrix

Read and write Matrix rooms with the connected Matrix accounts. It lists rooms, reads messages, threads, relations and members, searches, and sends, edits, redacts and reacts to messages. It also downloads and sends files, joins and leaves rooms, and creates rooms and direct chats. Changes ask first. End-to-end encrypted rooms are listed, but their messages are not read or sent as events. Row id `connector-matrix`.

## Connecting

The account has a homeserver URL and an access token. The token is checked with `GET /_matrix/client/v3/account/whoami`. Guest accounts are not supported.

The connector sends the token only to the homeserver you enter. It does not send it to media servers after a redirect.

A Matrix access token can expire or be signed out. Some homeservers, such as ones with Matrix Authentication Service, issue short-lived tokens. This connector does not refresh tokens. When the token stops working, connect the account again with a new access token. The token is a secret: anyone with it can act as the account.

## Choosing the rooms

By default the connector uses every room of the account. To limit it, open the connector's settings and list room ids in **Rooms**, such as `!abc:example.org, !def:example.org`. A target, such as one bot, can have its own value.

The limit applies to the tools and to the events. When rooms are set, direct chats, invites, and joining or making other rooms are off. **Also use direct chats** and **Also use invites and new rooms** turn them on. The model cannot change these settings.

## Choosing the events

Events are sent for mentions, direct messages, replies in threads the account took part in, and invites. Turn on **Send every message as an event** to also get every other message of the rooms above. Edits, reactions and messages of encrypted rooms are never sent. Busy rooms send many events, so a bot that is told of each one uses its model more often.

## Saving files

To save a media file, the tool needs the message that has it, so the connector can check its room.
