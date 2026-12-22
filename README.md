# dsh-connectors

The connector platform for DeepSeek Harness.

This repository holds two npm packages:

- `@loutres/dsh-connectors` in `packages/dsh-connectors`: the connector platform. It provides the Host service `connectorHub` and the connector settings pages. Its row id is `connector-hub`.
- `@loutres/dsh-connectors-default` in `packages/dsh-connectors-default`: the default connectors. It depends on the platform package and inserts the same `connector-hub` row in its `cordis.patch.yml`.

The design is in [docs/specs/connector-platform.md](docs/specs/connector-platform.md). See [CONTRIBUTING.md](CONTRIBUTING.md) for the development commands and the rules.
