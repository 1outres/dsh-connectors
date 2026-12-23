# Contributing to dsh-connectors

There are two npm packages under `packages/`: `@loutres/dsh-connectors` (the connector platform) and `@loutres/dsh-connectors-default` (the default connectors). Each is a bundle of its own. `@loutres/dsh-connectors-default` lists `@loutres/dsh-connectors` in `dependencies`, and its `cordis.patch.yml` inserts the base bundle's row `connector-hub` too, so installing the default bundle brings the platform.

## Requirements

- DeepSeek Harness `>=0.3.0-rc.1 <0.4.0-0` (every package's `engines.dsh`). The tree is checked against 0.3.0-rc.4: every `@deepseek-ai/dsh-*` dependency a manifest names is pinned to 0.3.0-rc.4 and must be inside that range.
- Node.js 24.22.3 or a newer 24.x, pnpm 12 (`nix develop` provides Node 24, pnpm, git and python3).

## Development

```
pnpm install
pnpm build        # packages/*/src -> packages/*/lib (esbuild)
pnpm dev          # watch mode
pnpm typecheck
pnpm lint
pnpm test
```

Install a local checkout into DSH with `pnpm link-profile <profile>`: it adds `packages/dsh-connectors`, `packages/dsh-connectors-default` and the checkout root to the profile. Link the root too, so DSH uses its own copies of the peer dependencies for every workspace package, as with an npm install.

## Packages

| Package                           | Row id                                                    | What it does                                                                                                                                                                                                                                                      |
| --------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@loutres/dsh-connectors`         | `connector-hub`                                           | The connector platform. Its row is the plugin at `src/index.ts`. The row opens and closes the storage domain `dsh_connectors`, registers the `catalog` source, and provides the Host service `connectorHub` (`@loutres/dsh-connectors/service` has the accessor). |
| `@loutres/dsh-connectors-default` | `connector-default` and one row per connector or provider | The default connectors. Its patch inserts the base bundle's `connector-hub` row first, then its root row and the connector rows (see its README).                                                                                                                 |

`packages/dsh-connectors/src/index.ts` is the base plugin row. A file under `packages/dsh-connectors/src/modules/<name>.ts` is built to `lib/<name>.js` and exported as `./<name>`; the public modules (`contract`, `service`, `mcp`, `kit`) are published this way.

The default package builds its public modules under `packages/dsh-connectors-default/src/modules/` the same way, with a declaration next to the module. `./mail-service` exports `connectorDefaultMailOf(ctx)` and the `MailImports` type for the `connectorDefaultMail` service.

A package with `src/client/index.tsx` also builds a browser bundle, `lib/client.js`, which registers itself with DSH's module loader under the package name; the manifest exports it as `./client` and declares `dsh.client`. For the base package this is the connector pages in DSH's settings and the public client module `@loutres/dsh-connectors/client` (the target and accounts page components and the slot contracts `connectorHub.source.input`, `connectorHub.entry.section`, `connectorHub.entry.targetSection`, `connectorHub.account.signIn` and `connectorHub.page.notices`). The browser talks to the Host through the Remote: `src/host/remote/` holds the handlers (owner check and strict input schemas), and `src/remote/services.ts` holds the thin Remote service classes, which take a Cordis `Context` and so live outside `host/`.

The default package also has a root row at `packages/dsh-connectors-default/src/index.ts` (row id `connector-default`, exported as `.`). It stays thin: it serves the sender policy Remote (`src/mail/host/remote/`, `src/mail/remote/services.ts`), and, because DSH loads a package's `dsh.client` bundle only for a row named after the package root, it makes DSH load the package's browser bundle `src/client/index.tsx`. That bundle imports only `@loutres/dsh-connectors/client` from the platform and registers its screens through the slots; its `dsh.client.inject` lists `@loutres/dsh-connectors` so the platform's bundle loads first.

A default connector row lives at `packages/dsh-connectors-default/src/<name>/index.ts`, with its icon, locales and README under `packages/dsh-connectors-default/rows/<name>/`. The build writes it to `lib/<name>/index.js`, and the manifest exports it as `./<name>`, `./<name>/icon` and `./<name>/locale/*.json`.

A package imports another package only through its public entry (design rule 15). The build keeps every `@loutres/*` import and every package import external, so neither package is built into the other.

## Adding a plugin

```
pnpm new-plugin gmail   # adds the row @loutres/dsh-connectors-default/gmail with row id connector-gmail
```

The generator creates `src/<name>/index.ts` and `rows/<name>/` (icon, locale and README), adds the row's exports to `packages/dsh-connectors-default/package.json` and its row to `cordis.patch.yml`. It leaves TODO text that `pnpm test` rejects until you write the descriptions.

A plugin that uses the base service:

1. `@loutres/dsh-connectors-default` lists `@loutres/dsh-connectors` in `dependencies`, not in `peerDependencies`: DSH does not install peers, and it loads a row from a bundle only when that bundle lists the row's package in its own `dependencies`. The row imports only its types.
2. Declare `export const inject = [...]` so the row stays inactive without the services it needs.
3. Read the service with the typed `connectorHubOf(ctx)` accessor from `@loutres/dsh-connectors/service`, not with `ctx.get()` directly in every module.

## Design rules

`pnpm lint` and `pnpm test` enforce the design of both packages: see [docs/design-rules.md](docs/design-rules.md). Code comments are not allowed; names, types, tests and `docs/` carry the explanation. `pnpm lint` runs the comment checker as well.
