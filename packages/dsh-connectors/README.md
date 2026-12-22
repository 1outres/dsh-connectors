# @loutres/dsh-connectors

The connector platform of DeepSeek Harness. It provides the Host service `connectorHub` that connector plugins register with, and the connector settings pages.

The bundle inserts one row, `connector-hub`. The row is the plugin at `src/index.ts`. It opens the storage domain `dsh_connectors`, builds the hub, registers the built-in `catalog` source through the public `registerSource` method, and provides the Host service `connectorHub`.

The package exports the contract types from `./contract` and the typed `connectorHubOf` accessor from `./service`.

`@loutres/dsh-connectors-default` lists this package in its `dependencies` and inserts the same row in its `cordis.patch.yml`.
