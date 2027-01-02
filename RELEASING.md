# Releasing dsh-connectors

A release is the two npm packages `@loutres/dsh-connectors` and `@loutres/dsh-connectors-default` of one
version. `@loutres/dsh-connectors-default` depends on `@loutres/dsh-connectors` through
`workspace:*`, so its tarball names the exact same version and installing it brings the base package.
Version 0.2.0 was published by hand from the `release/0.2` branch (tag `v0.2.0`). From now on
GitHub Actions publishes the packages.

## Flow

1. **Versions**: give both `packages/*/package.json` files the same new `version` and update the
   expected version in `test/packages.test.ts` ("shares the repository manifest conventions and
   version"). Keep `packages/dsh-connectors-default`'s
   `dependencies["@loutres/dsh-connectors"]` as `workspace:*`: pnpm turns it into the exact package
   version in the tarball.

   `CONTRACT_VERSION` in `packages/dsh-connectors/src/contract/hub.ts` is the version of the
   platform contract. It may stay behind the package version while the contract does not change;
   bump it when the contract changes. The release workflow does not require it to equal the
   package version. It checks only that it is a valid semver version and that the default package
   depends on the base package through `workspace:*`.

   Run `pnpm build && pnpm typecheck && pnpm lint && pnpm test`, then merge to `main`.
   `node scripts/release/check-versions.mjs v<version>` runs the release version check locally.

2. **Release notes**, in English, before tagging. Write them as a draft release of the coming tag:

   ```sh
   gh release create v<version> --draft --target main --title "dsh-connectors <version>" --notes-file notes.md
   ```

   When the release comes from a `release/*` branch, pass that branch as `--target`. Write for the
   people using the connectors: what they can do now and what changed for them, as a short Markdown
   list (headings, lists, links, code). The Release workflow publishes this draft as it is. Without
   a draft it creates the release with generated notes and the install line.

3. **Tag** a commit of `main`: `git tag v<version> && git push origin v<version>`. The workflow also
   accepts a commit on a `release/*` branch; use one only when a fix must ship without merging to
   `main` first, and merge it back afterwards. Do not move or delete a tag after pushing it.

4. **Actions** (`.github/workflows/release.yml`) then:
   - checks that the tag starts with `v`, names a semver version, and equals every package's
     `version`; that `CONTRACT_VERSION` is a valid semver; and that the default package depends on
     the base package through `workspace:*`;
   - checks that the tagged commit is on `origin/main` or on an `origin/release/*` branch;
   - runs CI (`.github/workflows/ci.yml`: install with the lockfile, build, typecheck, lint, test);
   - packs every package and checks that no `workspace:` range is left and that `@loutres/*`
     dependencies name the release version (peers `^<version>`);
   - runs `pnpm -r --filter './packages/*' publish --access public --provenance` in the environment
     `npm`: it publishes the base package before the default package, skips versions npm already
     has, and waits until npm serves each package before its dependents (up to 30 minutes per
     package);
   - publishes the draft release `v<version>` with its notes, or creates the release from generated
     notes, marked latest either way (nothing is done if it is published already).

   Any failed check stops the run before npm. If a run fails part-way, fix the cause outside the
   tag (npm, the environment) and use **Re-run failed jobs**: versions npm already has are skipped.
   A fix in the tree needs a new version, because npm never takes the same version twice.

## After the release

Check what npm serves:

```sh
npm view @loutres/dsh-connectors@<version> version
npm view @loutres/dsh-connectors-default@<version> version
npm view @loutres/dsh-connectors-default@<version> dependencies peerDependencies
```

The default package's dependency on `@loutres/dsh-connectors` must name the exact version. On
npmjs.com, both versions show "Published via GitHub Actions" with provenance.

## Updating dsh-bots to a new version

dsh-bots lists both packages in `dependencies` of `packages/dsh-bot-core/package.json` and
`packages/dsh-bots/package.json`, currently as `^0.5.0`. Users install only `@loutres/dsh-bots`,
which brings the connectors packages with it.

A new patch version inside the existing range is installed by npm the next time a user installs or
updates `@loutres/dsh-bots`, without a new dsh-bots release. To make dsh-bots test and release
against the new connectors version, or to pick up a new minor or major version:

1. In the dsh-bots checkout, change the two `@loutres/dsh-connectors` and
   `@loutres/dsh-connectors-default` ranges in both manifests to the new version.
2. Run `pnpm install` to update `pnpm-lock.yaml`, then run dsh-bots' build, typecheck, lint and
   tests.
3. Release dsh-bots as usual (`dsh-bots/infra/RELEASING.md`). Its published manifests carry the new
   ranges, so users get the new connectors with the next install.

## A version npm is slow to serve

npm can take more than ten minutes to serve a version after it accepted the upload. The publish
step waits up to 30 minutes for each package; past that it fails, and the run's summary lists what
npm serves. Until npm serves it, a retry fails with `409 Cannot publish over previously staged
version`.

1. Wait, and check `npm view @loutres/<package>@<version> version` until it answers.
2. Run the failed jobs again: packages on npm are skipped.
3. Only if it is still not served after a few hours: look under **Staged Packages** on npmjs.com
   (npm/cli#9889) and approve it if it is listed. If it is not, release the next patch version and
   deprecate the versions the stuck release did publish
   (`npm deprecate @loutres/<package>@<version> "use <next>"`).

Packages are published one at a time in dependency order (the base package first), so a stuck base
package keeps `@loutres/dsh-connectors-default` of that release unpublished.

## One-time setup (author)

### Repository

- The repository and its releases must be public: npm provenance requires a public repository.
- **Environment** `npm` (Settings → Environments → New environment): under _Deployment branches
  and tags_ choose _Selected branches and tags_ and add the tag pattern `v*`. Optionally add
  yourself as a required reviewer (public repositories) to approve each publish.
- **Tag ruleset** (Settings → Rules → Rulesets → New tag ruleset) targeting `v*`:
  _Restrict creations_, _Restrict updates_ and _Restrict deletions_, with yourself (or the admin
  role) in the bypass list, so nobody else can start a release or move a released tag.
- Optional: enable _Release immutability_ (Settings → General → Releases) so released tags cannot
  change.

### Trusted publishing (OIDC), no token

The workflow publishes only with npm trusted publishing and has no npm token: the publish job runs
in the environment `npm` with `id-token: write`, and pnpm exchanges the job's OIDC token for a
short-lived npm token for each package. Provenance comes with it.

For **each** package the workflow publishes (`@loutres/dsh-connectors` and
`@loutres/dsh-connectors-default`; npmjs.com → the package → **Settings** → **Trusted publishing** →
GitHub Actions):

- Organization or user: `1outres`; Repository: `dsh-connectors`;
- Workflow filename: `release.yml`; Environment name: `npm`;
- Allowed actions: also allow **npm publish** (configurations made after 2026-09-03 allow only
  `npm stage publish` by default; the workflow publishes directly).

A new configuration expires unless a publish uses it within 2 days, so configure it shortly before
the next release. That release is the test: its versions on npmjs.com show "Published via GitHub
Actions" with provenance. A package without a trusted publisher fails to publish, because there is
no token to use instead.

A trusted publisher can only be configured on a package that exists on npm. Publish the first
version of a new package once by hand (`pnpm publish --access public` in its directory, logged in
to npm), then configure its trusted publisher before the release.

Do not add an `NPM_TOKEN` secret. If you made an npm token to publish 0.2.0 by hand, revoke it on
npmjs.com (Access Tokens → the token → Delete) once trusted publishing works.
