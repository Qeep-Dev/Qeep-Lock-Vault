# QEEP

Personal vault with hash-based authorization and a withdrawal delay you control. Built on Robinhood Chain.

Start with [CLAUDE.md](CLAUDE.md) (phases, decisions, handoff format), then [PRD.md](PRD.md), [USER_FLOWS.md](USER_FLOWS.md), [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md), and [ARCHITECTURE.md](ARCHITECTURE.md). The approved sources are `QEEP — Developer Brief.md` and `qeep-v2x1.html`; they are never modified.

## Requirements

Node 22.11 or later, pnpm 9.15.

## Web app (`apps/web`)

```bash
pnpm install
pnpm dev                 # http://localhost:3000
pnpm lint && pnpm typecheck
pnpm build && pnpm start
pnpm check:claims        # prohibited public claims (AC-43)
```

Configuration: copy `apps/web/.env.example` to `apps/web/.env.local`. Without a production domain every page is `noindex`.

### Routes

| Route | Content |
| --- | --- |
| `/` | Landing page |
| `/demo/overview`, `/demo/deposit`, `/demo/withdrawals`, `/demo/security`, `/demo/setup` | Demo vault with fictional data (noindex) |
| `/app` | Live app entry; shows integration status and the path to the demo (noindex) |
| `/app/states` | Live UI states as labelled mocks (noindex, not built for Mainnet) |
| `/how-it-works` | How it works |

### Tests

```bash
cd apps/web
pnpm exec playwright install chromium
pnpm build
pnpm exec playwright test --project=desktop --project=mobile   # E2E, axe, SEO, PWA
pnpm exec playwright test --project=parity                     # visual parity vs qeep-v2x1.html (DR-52)

# Production indexing configuration, with an example origin until the domain exists (DR-48)
export NEXT_DIST_DIR=.next-prodcheck NEXT_PUBLIC_SITE_URL=https://qeep.example NEXT_PUBLIC_ALLOW_INDEXING=true
pnpm build && PORT=3001 pnpm exec playwright test --project=prod-check
```

The demo is a simulation: no wallet, no network, no real cryptography. Do not send real assets to any address shown in it.

## Backend (`services/*`, `/api/v1`)

Phase 2 packages: `services/db` (schema, migrations, read queries, subscriptions), `services/indexer` (event indexer, fixture chain), `services/timekeeper` (notification planner and delivery). The read API lives in `apps/web/src/app/api/v1`. Details: [ARCHITECTURE.md](ARCHITECTURE.md) sections 7–10.

```bash
pnpm test                 # all Vitest suites on PGlite (in-process Postgres, no credentials)
pnpm lint && pnpm typecheck

# With the dedicated QEEP Supabase project configured in services/.env.local (see services/.env.example):
pnpm db:verify-target                                   # read-only: host, project ref, schemas
QEEP_DB_TARGET_CONFIRM=<project-ref> pnpm db:migrate    # explicit, never at startup
pnpm test:supabase                                      # same suites, schema qeep_test only
QEEP_DB_SCHEMA=qeep_dev pnpm indexer:run -- --fixture basic   # simulated data, refused in schema qeep
pnpm indexer:rebuild -- --chain <id>
pnpm timekeeper:run -- --once                           # log transport; Telegram waits for DR-44
```

Event names and payloads are provisional until the compiled contract ABI exists (P3, DR-29). Fixture results are not testnet evidence.
