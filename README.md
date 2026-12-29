# QEEP

**Qeep it. Even from quantum.** A personal vault with hash-based authorization and a withdrawal delay you control, on Robinhood Chain.

[Website](https://qeeplock.app) · [How it works](https://qeeplock.app/how-it-works) · [Demo vault](https://qeeplock.app/demo/overview) · [X](https://x.com/QeepLock)

> QEEP is in beta. Anyone can create a vault. Each new vault holds at most 0.5 ETH until June 27, 2027. Start with a small amount.

## What it does

A regular wallet needs one leaked key to be emptied. A QEEP vault needs more, and it takes time:

- **Q-Key.** Vault actions are approved with one-time WOTS+ signatures, not with the wallet key. A Q-Key holds 1,024 one-time keys, is created in the browser, and never leaves the device unencrypted. The wallet only pays gas.
- **Drip.** Every withdrawal waits between 1 hour and 7 days. During that time it can be cancelled.
- **Timekeeper.** A watcher you choose can add up to 8 hours to a pending withdrawal, once. It cannot move funds.
- **Spill.** One approval sends every listed asset to a backup address that was set in advance.

There is no recovery without the Q-Key and its backup. QEEP is not a token and is not affiliated with Robinhood.

## Contracts

| Network | Factory | Vault implementation |
| --- | --- | --- |
| Robinhood Chain (4663) | [`0x601285c2CFd0cc12F64ae0A83B0C3225b65c5856`](https://robinhoodchain.blockscout.com/address/0x601285c2CFd0cc12F64ae0A83B0C3225b65c5856) | [`0x7ac4CE627A113ea542f2B847378D29adF3C61bcd`](https://robinhoodchain.blockscout.com/address/0x7ac4CE627A113ea542f2B847378D29adF3C61bcd) |

The contracts are not upgradeable, and the factory owner has no power over existing vaults. Sources, gas, and deployment steps: [contracts/README.md](contracts/README.md). Testnet addresses: [deployments/README.md](deployments/README.md).

## Repository

| Path | Content |
| --- | --- |
| `contracts` | `QVaultFactory`, `QVault`, `WotsVerifier` (Foundry) |
| `packages/sdk` | Q-Key generation, WOTS+ signing, Merkle proofs, key journal |
| `packages/abi` | Generated contract ABI |
| `apps/web` | Website, demo vault, live app, read API (Next.js) |
| `services/db`, `services/indexer`, `services/timekeeper` | PostgreSQL schema, event indexer, Telegram notifications |

More detail: [ARCHITECTURE.md](ARCHITECTURE.md), [PRD.md](PRD.md), [USER_FLOWS.md](USER_FLOWS.md), [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md). Decisions and project status: [CLAUDE.md](CLAUDE.md).

## Requirements

Node 22.11 or later, pnpm 9.15. Foundry 1.8 for the contracts and the live app tests.

## Web app (`apps/web`)

```bash
pnpm install
pnpm dev                 # http://localhost:3000
pnpm lint && pnpm typecheck
pnpm build && pnpm start
pnpm check:claims        # prohibited public claims (AC-43)
```

Configuration: copy `apps/web/.env.example` to `apps/web/.env.local`. Without a production domain every page is `noindex`. The example file starts the demo; it needs no wallet, no database, and no keys.

### Routes

| Route | Content |
| --- | --- |
| `/` | Landing page |
| `/demo/overview`, `/demo/deposit`, `/demo/withdrawals`, `/demo/security`, `/demo/setup` | Demo vault with fictional data (noindex) |
| `/app` | Live app: vaults on this device, `/app/setup`, `/app/restore`, `/app/v/<chain>/<vault>` (noindex) |
| `/app/states` | Live UI states as labelled mocks (noindex, not built for Mainnet) |
| `/how-it-works` | How it works |

### Tests

```bash
cd apps/web
pnpm exec playwright install chromium
pnpm build
pnpm exec playwright test --project=desktop --project=mobile   # E2E, axe, SEO, PWA
pnpm exec playwright test --project=parity                     # visual parity, skipped without the local design file (DR-52)
pnpm test:e2e:live                                             # live app on a local anvil chain

# Production indexing configuration, with an example origin
export NEXT_DIST_DIR=.next-prodcheck NEXT_PUBLIC_SITE_URL=https://qeep.example NEXT_PUBLIC_ALLOW_INDEXING=true
pnpm build && PORT=3001 pnpm exec playwright test --project=prod-check
```

The demo is a simulation: no wallet, no network, no real cryptography. Do not send real assets to any address shown in it.

## Contracts (`contracts`)

```bash
pnpm --filter @qeep/contracts test        # unit, fuzz, and invariant tests
pnpm --filter @qeep/contracts coverage
```

## Backend (`services/*`, `/api/v1`)

`services/db` holds the schema, migrations, and queries; `services/indexer` reads events from the chain; `services/timekeeper` plans and sends notifications. The read API lives in `apps/web/src/app/api/v1`. Details: [ARCHITECTURE.md](ARCHITECTURE.md) sections 7–10.

```bash
pnpm test                 # all Vitest suites on PGlite (in-process Postgres, no credentials)
pnpm lint && pnpm typecheck

# With the dedicated QEEP Supabase project configured in services/.env.local (see services/.env.example):
pnpm db:verify-target                                   # read-only: host, project ref, schemas
QEEP_DB_TARGET_CONFIRM=<project-ref> pnpm db:migrate    # explicit, never at startup
QEEP_DB_SCHEMA=qeep_dev pnpm indexer:run -- --fixture basic   # simulated data, refused in schema qeep
pnpm indexer:rebuild -- --chain <id>
pnpm timekeeper:run -- --once                           # log transport by default
```
