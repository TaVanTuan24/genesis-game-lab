# Genesis Game Evolution Laboratory

Public MIT repository for Genesis Game Evolution Laboratory.

## Status

This repository is a minimal pnpm workspace skeleton.

- No game engine has been implemented yet.
- No UI has been implemented yet.
- No runtime AI provider has been implemented yet.
- The MVP baseline is offline JSON/mock data.
- Local runs and CI do not require secrets or API keys.

`GENESIS_RUNTIME_MODE` is `offline-mock` (see `.env.example`).

## Documentation

- [GEN-M0-003: Genome v0 and the deterministic simulation contract](docs/rfc/GEN-M0-003-genome-v0-and-simulation-contract.md) — proposed data specification, simulation contract, and sample fixtures.
- [GEN-M0-003 manual paper-traces](docs/rfc/GEN-M0-003-paper-traces.md) — hand-checked traces and static validation errors.

GEN-M0-003 does not add a game engine, parser, validator, Studio UI, or runtime AI provider. The status list above is unchanged.

## Toolchain

| Tool | Pin |
| --- | --- |
| Node.js | 24.22.3 (`.node-version` and `engines.node`) |
| pnpm | 10.34.6 (`packageManager` and `engines.pnpm`) |

## Workspace layout

```text
apps/studio              @genesis/studio
packages/core            @genesis/core
packages/evolution       @genesis/evolution
```

Each package is private ESM. Its public surface is bootstrap metadata only:

- `name`
- `stage` (`m0-bootstrap`)
- `implemented` (`false`)
- `runtimeMode` (`offline-mock`)
- `description`

## Commands

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

`pnpm smoke` runs the same Vitest smoke tests as `pnpm test`.

## License

Released under the [MIT License](./LICENSE).
