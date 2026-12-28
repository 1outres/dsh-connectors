# @loutres/dsh-connectors

The connector platform of DeepSeek Harness. It provides the Host service `connectorHub` that connector plugins register with, and the connector settings pages.

The bundle inserts one row, `connector-hub`. The row is the plugin at `src/index.ts`. It opens the storage domain `dsh_connectors`, builds the hub, registers the built-in `catalog` source through the public `registerSource` method, and provides the Host service `connectorHub`.

The package exports the contract types from `./contract` and the typed `connectorHubOf` accessor from `./service`.

Credential providers declare an `asked` server. An asked server may give a `default` URL that starts the sign-in input. The Host sends the value that the person enters and does not fill an empty input with the default. A `CredentialRequest` names its path as one `path` or as `segments`, which the Host encodes one by one. A query value is one string or a list of strings, and the Host adds the name once for each value.

`@loutres/dsh-connectors-default` lists this package in its `dependencies` and inserts the same row in its `cordis.patch.yml`.
