# Design rules

`pnpm lint` and `pnpm test` enforce the design of `packages/dsh-connectors/src` and `packages/dsh-connectors-default/src`. Paths under `host/`, `shared/` and `client/` are directories inside a package's `src/` or a row's folder.

| #   | Rule                                                                                                                      | Where it may happen (exceptions)                                                                     | How  |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---- |
| 9   | `shared/` imports no `host/`, `client/`, `node:*`, `@deepseek-ai/*`                                                       |                                                                                                      | I    |
| 10  | `client/` imports no `host/`, `node:*`                                                                                    |                                                                                                      | I    |
| 11  | `host/` imports no `client/`                                                                                              |                                                                                                      | I    |
| 13  | A `Context` parameter under `host/`                                                                                       |                                                                                                      | G    |
| 14  | `node:fs`, `node:os` / `node:crypto`                                                                                      | `src/index.ts`, which wires the Host                                                                 | I    |
| 15  | Deep imports of another package's `src/` or `lib/`                                                                        |                                                                                                      | I    |
| 20  | `#private` members in a `Service` / `TypertRemoteService` (use a Symbol key)                                              |                                                                                                      | G    |
| 21  | A `remove` method on a `TypertRemoteService`                                                                              |                                                                                                      | G    |
| 22  | `declare module "@deepseek-ai/cordis"`                                                                                    |                                                                                                      | G    |
| 23  | `allow:` in `tools.restrict()` (use `deny`)                                                                               |                                                                                                      | G    |
| 24  | `as unknown as`                                                                                                           | `src/index.ts` of a package or row                                                                   | G    |
| 26  | `setTimeout`, `setInterval`, `Date.now`, `Math.random` under `host/`                                                      |                                                                                                      | G, I |
| 29  | Non-`readonly` properties in `shared/` types                                                                              |                                                                                                      | G    |
| 31  | `document.body` in `client/`                                                                                              |                                                                                                      | G    |
| 32  | Color literals (`#rgb`, `rgb()`, `hsl()`…) in `client/styles*.ts`, `client/ui/styles*.ts` (use `var(--dsw-alias-*)`)      |                                                                                                      | G    |
| 73  | Comments in code                                                                                                          | none: only `# noqa: CODE`, bare shellcheck directives and `// @ts-expect-error` in tests are allowed | C    |
| 74  | `biome-ignore` with a reason, a range, a block form or a broad category, or suppressing a rule that carries a design rule | `// biome-ignore lint/<group>/<rule>: -` only                                                        | C    |
| 75  | `@ts-ignore`, `@ts-nocheck`, a described `@ts-expect-error`, or `@ts-expect-error` outside a test                         | bare `// @ts-expect-error` in a test only                                                            | C    |
| 98  | `void` or a function passed by name in an `effect` disposer, or a floating promise                                        |                                                                                                      | G, B |

How: **G** is a GritQL plugin under `.biome/plugins/`, **I** is a Biome restricted import or global rule, **B** is Biome's `noFloatingPromises`, and **C** is the comment checker under `scripts/comments/`.

## Why

- **9-11**: `shared/` is pure and also runs in the browser; `client/` has no Node runtime; `host/` does not run in the browser.
- **13**: Host modules receive the narrow functions they need from the package's `index.ts`, which keeps them testable without Cordis.
- **14**: the composition root injects file system access, random ids and time, so modules stay deterministic in tests.
- **15**: internal paths change without notice; import the package's public entry instead.
- **20**: Cordis calls service methods with a proxy as `this`, where reading a `#private` member throws.
- **21**: the browser mounts a Remote under a namespace service that already owns `remove`, so a Remote method of that name is shadowed.
- **22**: augmenting Cordis' `Context` breaks its declaration merging under this repository's TypeScript; read services through typed accessors.
- **23**: an `allow` list also hides the tools a preset contributes from an ancestor scope.
- **24**: a double cast silences real type errors.
- **26**: `src/index.ts` injects `now`, `newId` and `later`, so Host modules stay deterministic in tests.
- **29**: these values cross the Host/browser boundary and are stored, so nothing may mutate them in place.
- **31**, **32**: the page belongs to DSH; rendering goes through slots and portals, and theme tokens make light and dark themes apply.
- **73-75**: a comment drifts from the code it describes and nothing checks it; the reason `-` satisfies Biome, which refuses an empty one; `@ts-ignore` keeps silencing after the error is gone, and `@ts-nocheck` turns off a whole file.
- **98**: Cordis waits for a promise a disposer returns and logs its failure; a promise dropped with `void` is not waited for and its failure is not caught.

## What is not enforced yet

The rules of the connector platform design are added with the code they apply to. Stage 1 checks the layout, package metadata, bundle patches, comments and these general rules. Stage 2 checks the connector platform rules in `packages/dsh-connectors/test`; the rules of later stages are not enforced yet.
