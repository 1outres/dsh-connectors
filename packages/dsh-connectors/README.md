# @loutres/dsh-connectors

The connector platform of DeepSeek Harness. It provides the Host service `connectorHub` that connector plugins register with, and the connector settings pages.

The bundle inserts one row, `connector-hub`. The row is the plugin at `src/index.ts`. For now it exports only its name, an empty `Config` schema and an `apply` that provides nothing; stage 2 designs the connector contract.

`@loutres/dsh-connectors-default` lists this package in its `dependencies` and inserts the same row in its `cordis.patch.yml`.
