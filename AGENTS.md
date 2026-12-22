# Contributor and agent rules

These rules apply to people and automated agents working in this public repository.

## Workspace scope

- Change only this repository.
- Keep the pnpm workspace layout: `packages/*` and `apps/*`.
- `@genesis/core` exports bootstrap metadata plus the M1-001 Genome v0 parser, static validator, canonicalization, and hashing APIs; `packages/evolution` and `apps/studio` export bootstrap metadata only.
- Do not add a game engine, a UI, a runtime AI provider, or inference calls.

## Offline baseline

- The MVP baseline is offline JSON and mock data.
- Keep `GENESIS_RUNTIME_MODE=offline-mock`.
- Do not call external model APIs.

## Secrets and private data

- Do not commit secrets, API keys, tokens, credentials, or private personal data.
- `.env.example` lists non-secret defaults. Real `.env` files stay untracked.
- Local runs and CI must succeed with no secrets configured.

## Pull requests

- Land changes through pull requests into `main`.
- Do not force-push.
- Do not rewrite published history.

## Local git identity

- Set git identity on this clone only. Do not change global git configuration.
- Example:

```bash
git config --local user.name "Your Name"
git config --local user.email "you@example.com"
```

- Do not put private email addresses in tracked files.
