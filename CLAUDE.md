# CLAUDE.md — QEEP engineering control center

This document is the entry point for every QEEP work session. It covers context recovery, the document index, the source hierarchy, Git rules, phase sequencing, the handoff format, the source conflict register, and the **authoritative decision register**. Other documents reference IDs defined here and must not introduce new decisions without recording them in this register.

Document status: created in Phase 0 (December 10, 2026), branch `phase-0-docs`. Phase map realigned at the start of Phase 1 (December 10, 2026), branch `phase-1-frontend`. Phase 2 backend implemented on branch `phase-2-backend` (December 11, 2026). Phase 3 started on branch `phase-3-contracts` from `8ea6538` (December 11, 2026) and closed with the step 3.5 testnet handoff on branch `phase-3-testnet` (December 23, 2026). Step 3.6 (mainnet) started on branch `phase-3-mainnet` from `465345e` (December 25, 2026).

---

## 1. Context recovery order

Every new session reads in this order and stops once it has enough context:

1. **Latest handoff.** The previous phase's handoff message from the user, or the "Phase status" section below.
2. **CLAUDE.md** (this document): active phase, open decisions, prohibitions.
3. **PRD.md**: requirements and acceptance criteria for the active phase.
4. **USER_FLOWS.md**: flows and states touched by the active phase.
5. **ARCHITECTURE.md**: component boundaries, schema, interfaces, test and release plans.
6. **DESIGN_SYSTEM.md**: tokens, components, and visual rules when touching the UI.
7. **Original sources** when the documents above do not answer the question: `QEEP — Developer Brief.md`, then `qeep-v2x1.html`.
8. **The actual repository**: `git status`, `git log --oneline -10`, and directory contents. Repository evidence overrides assumptions in the documents. When they differ, record the difference and update the affected document.

Initial checks to run before starting work:

```bash
git status --short
git branch --show-current
git log --oneline -5
node --version && pnpm --version
forge --version || echo "foundry missing (only needed for the P3 contract workstream)"
```

## 2. Document index

| Document | Contents | Primary readers |
| --- | --- | --- |
| `CLAUDE.md` | Context recovery, source hierarchy, Git, phases P0–P4, handoff, conflicts `CF-xx`, decisions `DR-xx` | All sessions, PM, Head Dev |
| `PRD.md` | Users, roles, assets, MVP boundaries, requirements `REQ-*`, acceptance criteria `AC-xx`, evidence `EV-xx`, traceability matrix | Product, QA, engineering |
| `USER_FLOWS.md` | Route map, flows `UF-xx`, cross-flow states `XS-xx`, prototype vs testnet gaps | FE, QA, product |
| `DESIGN_SYSTEM.md` | Tokens, components, mobile, motion, keyboard, fallbacks, mascot, SEO markup, OG image, environment differences, PWA | FE, design |
| `ARCHITECTURE.md` | Components, canonical data, contracts, SDK, DB, API, indexer, workers, environments, SEO/cache, testing, deployment, security review | Engineering, Ops |

Sources (must not be modified):

| File | SHA-256 at Phase 0 | Role |
| --- | --- | --- |
| `QEEP — Developer Brief.md` | `8a95459a75a1055de7fb8a236ed43b733af5fe991b5a61b8b4f468ec77b2386a` | Product rules, security, acceptance, milestones |
| `qeep-v2x1.html` | `f56693925f8bda5d59d606cc92a544eed8fdc1e10b9de0318657fc5fcad7c9f7` | Approved visual design and prototype UX |

These documents cite the brief by an English rendering of the heading or label, the section position (the Nth `##` heading: 1 name and narrative, 2 problem/users/USP, 3 MVP scope, 4 technical architecture, 5 security and honest claims, 6 deliverables and milestones), and the line number in the file with the hash above.

## 3. Source hierarchy

1. **The brief** wins for product rules, the security model, acceptance criteria, and release requirements (TVL cap, coverage, gas). The release conditions in force are section 8 and PRD.md AC-41 (DR-73).
2. **The approved HTML** wins for visual design, English UI copy, screen structure, and prototype interaction behavior.
3. **The decision register (section 10)** overrides both once a decision has the status *Decided*. Decisions with the status *Assumed* are used provisionally and can be reversed.
4. **The repository** wins over the documents for current implementation facts.

Conflict rule: every conflict between sources is first recorded as `CF-xx` with its impact, and only then resolved through a `DR-xx`. No silent resolutions.

Public claims follow the brief's "Security and honest claims" section (`QEEP — Developer Brief.md`, section 5 heading, line 108). Prohibited claims must not appear in the UI, public documents, metadata, or share images.

## 4. Git rules

- Only the user makes commits. Engineering sessions do not run `git add`, `commit`, `commit --amend`, `push`, `merge`, `rebase`, `reset`, `stash`, `clean`, or delete branches.
- A session may create or switch to a phase branch when it is safe for the worktree (no changes are lost). Naming pattern: `phase-<n>-<slug>`, for example `phase-1-frontend`.
- Before switching branches: `git status --short` must show no uncommitted tracked changes, or those changes must intentionally move to the new branch.
- Source files (`QEEP — Developer Brief.md`, `qeep-v2x1.html`) are never modified. Compare their hashes from section 2 at handoff.
- Secret files never enter the repository: seeds, private keys, keystores, environment files with real values, bot tokens, database credentials.

## 5. Working security prohibitions

- Never request, accept, print, or store seed phrases, Q-Key seeds, private keys, keystore passwords, or signing secrets in chat, documents, logs, issues, or commits.
- Deployer keys are used through a local Foundry keystore or a hardware wallet owned by the key holder. Sessions only write scripts that read credentials from the user's local keystore or environment.
- Example data uses fictional addresses or public testnet addresses. The demo holds no real assets.

## 6. Phases, entry/exit criteria, and milestone map

Engineering phases are numbered P0–P4. Brief milestones are numbered M1–M3. Some acceptance criteria span phases; the exit lists below name the phase in which each AC is fully closed, and the "Phase" column of the matrix in PRD.md section 8 is the detailed reference. Map:

| Phase | Name | Brief milestone | Summary |
| --- | --- | --- | --- |
| P0 | Documentation Foundation | — | These five documents and the handoff |
| P1 | Frontend Implementation | — (prerequisite for M2) | Monorepo, Next.js, port of the approved UI, `/demo/*`, `/app` entry with honest status, live UI states as labelled mocks, SEO, baseline PWA |
| P2 | Backend and Database | — (prerequisite for M2) | PostgreSQL schema and migrations, `/api/v1` read API, event indexer, reconciliation, Timekeeper and notification workers, all on fixtures or a local environment |
| P3 | FE/BE Integration, Contracts and SDK, Testnet Deployment, Mainnet Deployment | **M1**, **M2** | Steps 3.1–3.5: contracts, WOTS+ verifier, SDK, tests and gas; ABI reconciliation; testnet deployment on 46630; live app wired to wallet, chain, SDK, and backend; demo video. Step 3.6: mainnet deployment on 4663, gated until go-live |
| P4 | Release Closeout | **M3** | After go-live: signer handover, monitoring, evidence, demo video |

### P0 — Documentation Foundation
- **Entry:** the brief and HTML are in the repository root (met).
- **Exit:** five documents in the root; conflicts and decisions recorded; every `AC-xx` has a check and an `EV-xx`; source hashes unchanged; handoff delivered. *(Met; accepted as the working baseline on December 10, 2026.)*

### P1 — Frontend Implementation
- **Entry:** DR-50 (met by the user's instruction of December 10, 2026). DR-11 accepted as a reversible routing decision for P1. Node 22 and pnpm 9 available. No dependency on DR-10, DR-40, DR-51, or any protocol decision.
- **Scope:** pnpm workspace per DR-02; `apps/web` Next.js (App Router) with TypeScript; port of the landing page and demo vault from the HTML into components; path routes (`/`, `/how-it-works` skeleton, `/demo/*`, `/app` entry); design tokens; self-hosted fonts and Three.js (DR-03); demo fixtures and demo state transitions kept separate from future live adapters; live UI states (open an existing vault, Q-Key backup and restore, wrong network, pending confirmation, stale data, offline, role-specific actions) built as clearly labelled mocks; metadata, canonical configuration, `robots.txt`, `sitemap.xml`, OG/X image; PWA manifest and offline shell; environment configuration; Playwright tests for demo flows; axe; Lighthouse where available.
- **Out of scope:** wallet connection, chain reads or writes, real signing, real Q-Key generation, storage, or recovery, SDK, DB, API, contracts.
- **Exit:** AC-27, AC-28 (Demo part), AC-29, AC-32, AC-33, AC-34, AC-35 (manifest and offline shell part), AC-43, and AC-46 (skeleton part) pass with evidence; the parity checklist in DESIGN_SYSTEM.md section 13 is green or every difference is recorded with its impact and reason; the production build succeeds.

### P2 — Backend and Database
- **Entry:** P1 complete, or started in parallel when staffing allows. DR-23, DR-24, DR-26, DR-27 decided or their assumptions accepted. Foundry is **not** an entry criterion: P2 runs on fixtures, recorded event logs, and a local PostgreSQL.
- **Scope:** `services/db` schema and versioned migrations; `/api/v1` read API; event indexer with checkpoints, reorg handling, and reconciliation against fixture chains; Timekeeper rule engine and notifier with a local log transport; API status feed for the sync banner.
- **Out of scope:** real chain endpoints (DR-40, DR-51), Telegram provisioning (DR-44), hosting (DR-43).
- **Exit:** AC-36 (fixture reorg and restart part), AC-45, AC-19 (worker logic with a local transport), and the API part of AC-31 pass; migrations run cleanly from an empty database.

### P3 — FE/BE Integration, Contracts and SDK, Testnet Deployment, Mainnet Deployment

**Steps and stop points.** Steps 3.1–3.5 closed with the testnet handoff. Step 3.6 was opened by the user's instruction of December 25, 2026 (DR-67) and runs in seven stages; each stage stops for the user's approval.

| Step | Content | Status |
| --- | --- | --- |
| 3.1 | Decision review and pinned protocol layout (DR-14..DR-16, DR-21, DR-22, DR-36, DR-37) | Done locally (December 11, 2026) |
| 3.2 | Contracts, unit/fuzz/invariant tests, coverage, gas | Done locally |
| 3.3 | SDK and cross-language test vectors | Done locally |
| 3.4 | ABI reconciliation with the P2 indexer and API; RPC source on local anvil | Done locally |
| 3.5 | Testnet integration: deployment to 46630, `deployments/46630.json`, live app wiring, hosted indexer and worker, testnet smoke test, then the **testnet handoff** | **Done, handoff delivered on December 23, 2026** (evidence in section 11). **Contracts deployed to 46630 on December 17, 2026** after the user's explicit authorization (factory `0xfd7B69058A67ccAB5F7da3c507E4cdeC21d6165E`, implementation `0xaA744b45a202C18bF500f73496dDbe18Ead7A3b1`, both verified on Blockscout; `deployments/46630.json`). **Testnet smoke test passed on December 17, 2026** (`contracts/script/SmokeTest.s.sol`, 14 transactions, vault `0x345839F49550C307612684d81816c9773052E3C0`; results in `contracts/README.md`), and the local indexer in RPC `head` mode indexed it into schema `qeep`. Hosted indexer and Timekeeper worker running on Railway since December 21, 2026 (indexer `fresh`, lag about 4 seconds; Timekeeper on the Telegram transport; webhook registered). Live app (`/app/*`: wallet, Q-Key setup, backup, restore, signing, role actions, notifications) wired and verified locally on December 22, 2026 (`pnpm --filter @qeep/web test:e2e:live` on anvil, plus a read-only check of the smoke vault on 46630). The live app runs on Vercel, and the AC-19 notification check passed on testnet on December 22, 2026 (section 11). The demo video for X is deferred (DR-71). Every further broadcast needs the user's authorization |
| 3.6.1 | Mainnet assessment and plan | Done (December 25, 2026; chain facts in section 10.6) |
| 3.6.2 | Factory constructor with gate and cap, one vault per root, deployment and Safe scripts, contract security checks | Done locally (December 25, 2026; evidence in section 11). No public broadcast |
| 3.6.3 | App and infrastructure for chain 4663 | Done locally (December 25, 2026; evidence in section 11). The mainnet database, workers, bot, and hosting projects are created by the user from the prepared configuration |
| 3.6.4 | Rehearsal on a fork of the real mainnet state | Done locally (December 29, 2026; evidence in section 11). No public broadcast |
| 3.6.5 | Mainnet deployment (the user runs every broadcast) | **Done** (December 29, 2026): factory `0x601285c2CFd0cc12F64ae0A83B0C3225b65c5856`, implementation `0x7ac4CE627A113ea542f2B847378D29adF3C61bcd`, owner Safe `0x1341BDE76d0C0A03Fb66619e2b2f68Db4d87da4a`; `deployments/4663.json`, evidence in section 11 |
| 3.6.6 | Verification, integration, smoke test | **Done** (December 29, 2026): sources verified, `https://qeeplock.app` and the workers run on 4663, the smoke test passed with real ETH; evidence in section 11 |
| 3.6.7 | Security review and go-live | **Done** (December 29, 2026): vault creation is open to everyone; evidence in section 11 |

- **Entry:** P1 and P2 complete for integration. For the contract workstream: Foundry installed and the pre-contract decisions frozen (DR-12, DR-13, DR-14, DR-15, DR-16, DR-19, DR-20 mechanism shape, DR-21, DR-22). Testnet deployment additionally needs DR-40, DR-42, and DR-51. Hosting and notifications need DR-43 and DR-44. DR-17 and DR-18 decided before local Q-Key storage ships.
- **Parallel contract workstream:** if schedule and staffing justify it, contract and SDK work may start before P1 and P2 finish, on its own branch (for example `phase-3-contracts`). Its deliverables and evidence stay under P3.
- **Scope:** Foundry `contracts/` (`WotsVerifier`, `QVault`, `QVaultFactory`); unit, fuzz, invariant tests; coverage; gas snapshot; `packages/sdk` (seed, WOTS+, Merkle, message encoder, leaf journal); shared test vectors; deployment scripts; deployment to chain 46630 and explorer verification; wagmi/viem; encrypted local Q-Key storage, backup and restore; live app `/app/*` wired to wallet, chain, SDK, and the P2 backend; indexer on anvil and testnet; deep links; network and transaction states; E2E on anvil and testnet; final `/how-it-works`; demo video material for X. Step 3.6: mainnet deployment without any QEEP token address.
- **Exit:** AC-01..AC-18, AC-20..AC-26, AC-28 (Testnet), AC-30, AC-31, AC-35, AC-36 (anvil part), AC-37, AC-38, AC-44, AC-46 pass; the contract parts of AC-39 (with a mock Stock Token), AC-40 (cap mechanism), and AC-42 (testnet deployment) pass; AC-19 passes against testnet; testnet addresses recorded in `deployments/46630.json`; an end-to-end demo is recorded (video or Playwright recording). Step 3.6 adds AC-39 to AC-42 for mainnet.

### P4 — Release Closeout
- **Entry:** step 3.6 complete (vault creation open on 4663).
- **Scope:** monitoring of the live system; signer handover with `swapOwner` (DR-49); evidence and register updates; demo video (DR-71).
- **Exit:** AC-39..AC-42 evidence stored; handover verified on chain; human sign-off recorded (section 8).

### Recommended sequence and schedule trade-off

The brief targets M1 (contracts) in week 1 and M2 (testnet demo) in week 2. With this phase map, contract work belongs to P3, so a strictly sequential P1 → P2 → P3 order delays M1 by the length of P1 and P2.

**Option (DR-10):** start the P3 contract workstream early, in parallel with P1 and P2, when a second session or engineer is available. P1 does not touch the chain, P2 runs on fixtures, and the contract workstream does not touch the UI, so the tracks are independent. Frontend work proceeds now without waiting for this staffing decision.

Rough estimates (estimates only, not commitments): P1 3–4 working days, P2 3–5 working days, P3 contract workstream 5 working days plus integration 5–7 working days, P4 follows the go-live.

## 7. Phase handoff format

Every phase closes with a handoff containing:

1. **Phase and branch.** Phase name, branch, base commit.
2. **Changed files.** Exact paths (created, modified, deleted).
3. **Verified results.** Commands run and their results (pass/fail, numbers).
4. **Pending checks.** What has not been verified yet and why.
5. **Actual blockers.** Only what truly stops the next step, with decision IDs.
6. **Decisions.** Changes to the `DR-xx` register (new, decided, recategorized).
7. **Technical readiness vs human sign-off.** Two separate lists.
8. **Next steps.** Next phase and unmet entry criteria.

The session stops after the handoff and waits for the user's instruction.

## 8. Technical readiness vs human sign-off

Engineering declares technical readiness based on evidence (`EV-xx`). Human sign-off is a separate decision and must never be inferred from technical readiness.

| Gate | Technical readiness (engineering) | Human sign-off (owner) |
| --- | --- | --- |
| Start P1 | Toolchain available | Product Owner approves the P0 documents (DR-50, met December 10, 2026) |
| Public testnet deployment | P3 contract ACs pass | Head Dev approves the deployment; Legal approves public testnet copy (DR-47) |
| Demo announcement (X video) | P3 ACs pass | Product Owner and Legal |
| Mainnet deployment (gate on) | Steps 3.6.2 to 3.6.4 complete, source committed | Product Owner, Head Dev |
| Mainnet go-live (gate off) | AC-39 to AC-42 pass, no open critical or high finding | Product Owner, Head Dev, Legal, Finance (cap) |

## 9. Source conflict register (`CF-xx`)

| ID | Conflict | Evidence | Impact | Resolution |
| --- | --- | --- | --- | --- |
| CF-01 | The brief uses the old name "QLEPSYDRA" | Brief "Problem, users, and USP" section (`QEEP — Developer Brief.md`, section 2 heading, line 26) | Copy and repository naming could become inconsistent | DR-01 |
| CF-02 | Drip "for example 1 hour to 7 days" (range) vs 4 presets (1 hour, 24 hours, 3 days, 7 days) | Brief MVP scope; HTML `DRIPS` | Contract parameters and UI validation | DR-12 |
| CF-03 | Timekeeper "up to several addresses", limits "per request and in total" vs HTML max 3, once per request, ≤8 hours | Brief MVP scope and Security; HTML `MAX_TK`, `TK_EXT` | Contract constants, griefing limits | DR-13 |
| CF-04 | Spill "sends all registered assets" vs HTML "every supported asset" | Brief `spill(sig, proof)`; HTML Security | Contract needs an asset registry; gas bounds | DR-14 |
| CF-05 | The HTML closes all active withdrawals on Spill; the brief is silent | HTML `spill()` | Contract must cancel active requests | DR-07 |
| CF-06 | The brief does not mention a database; the project role includes PostgreSQL | Brief Architecture | Status of DB data | DR-23, DR-24, ARCHITECTURE.md |
| CF-07 | The prototype uses hash routes `#app/<view>`; production needs path routes for SEO and deep links | HTML `parseHash()` | Next.js route structure | DR-11, USER_FLOWS.md section 2 |
| CF-08 | "Launch App" in the prototype opens the demo vault; the real product needs the live app | HTML `#launchApp` | Landing CTA per environment | DR-11 |
| CF-09 | Timekeeper and cancel-only actions run from the owner's UI as a simulation; in the product they use their own wallets | HTML `reqFull()` | Needs role-based views | USER_FLOWS.md UF-11, UF-12 |
| CF-10 | Copy "Design prototype", "no wallet connection", and roadmap "Now" are only true in Demo | HTML `#roadmap`, footer | Copy must change per environment | DESIGN_SYSTEM.md section 11 |
| CF-11 | HTML says "QEEP is not a token"; the brief puts tokens outside the MVP; project direction mentions a future QEEP token | HTML `#honest`; brief "Outside the MVP" label (`QEEP — Developer Brief.md`, section 3, line 69) | Public copy and mainnet configuration | DR-61 |
| CF-12 | The brief targets M1 in week 1; a frontend-first sequence delays contracts | Brief Milestones | M1/M2 schedule | DR-10 |
| CF-13 | The function signatures in the brief lack `nonce`, `validUntil`, change actions, and cancel by address | Brief Contracts | Contract interface differs from the brief | DR-15, DR-21, DR-22 |
| CF-14 | The brief asks for a "how it works" page; the prototype only has landing sections | Brief Deliverables | Additional route | DR-25 |
| CF-15 | The chain configuration in the brief cites third-party sources, not official documentation | Brief "Robinhood Chain configuration" label (`QEEP — Developer Brief.md`, section 4, line 97) | Risk of wrong parameters at deployment | DR-40 (public facts), DR-51 (provider access) |
| CF-16 | The HTML cannot change the cancel-only address or the default Drip; the brief is silent | HTML Security | Recovery capability if the cancel-only key leaks | DR-22, DR-63 |
| CF-17 | The approved scroll effect dims the `#why` statement words until they light up (`#D2D2CF` on `#F7F4ED`, contrast 1.37:1); WCAG contrast audits flag the unlit words | HTML `.say .w`; Lighthouse `color-contrast` on `/` (accessibility 97) | Readers who stop mid-scroll see low-contrast words; the full text is in the DOM and fully lit with reduced motion | DR-53 (Decided: unlit words raised to 3.24:1, reveal kept) |

Phase renumbering note (P1 start, December 10, 2026): contract and SDK work moved from P2 to P3, and backend/database work moved from P3 to P2. References to phases in CF rows and earlier handoffs written before this date use the old numbering; section 6 and the decision register use the new numbering.

## 10. Decision register (`DR-xx`)

Categories: **A** resolvable from evidence; **B** recommendation available, needs approval; **C** needs human input; **D** deferred, not blocking.
Statuses: *Decided*, *Assumed* (in use until decided, reversible), *Accepted for P1* (in force for Phase 1 work only, reversible), *Proposal* (recommended protocol behavior used for planning, mocks, and draft tests; must not be encoded as final live behavior until decided), *Open*, *Deferred*.
Owners are proposed roles: Product Owner, PM, Head Dev, Lead Engineer, Legal, Ops, Finance.

### 10.1 Category A — resolved from evidence

| ID | Decision | Evidence | Status | Independent work |
| --- | --- | --- | --- | --- |
| DR-01 | The product name is QEEP in all copy, code, and documents. "QLEPSYDRA" is not used. | Brief title, tagline, the entire HTML | Decided | All |
| DR-02 | pnpm workspace monorepo: `apps/web`, `packages/sdk`, `contracts` (Foundry), `services/indexer`, `services/timekeeper`. | pnpm 9.15.9 and Node 22.11.0 installed; the brief separates contracts, SDK, web app, bot | Decided | P1 scaffold |
| DR-03 | Fonts (Bricolage Grotesque, DM Sans) and Three.js are installed from npm and self-hosted, not loaded from a CDN. The Three.js version follows the prototype (0.164.1) unless there is a reason to upgrade. | The HTML loads from jsDelivr/unpkg; CSP and offline PWA need local assets | Decided | P1 |
| DR-04 | Values used for signing (nonce, leaf bitmap, active root, default Drip, epoch) are always read directly from the chain immediately before signing, never from the indexer. | Brief: key reuse is the number one risk; the read model can lag | Decided | P3 |
| DR-05 | The SDK uses a write-ahead journal: a leaf is marked "reserved" before broadcast; retries resend the identical signed payload; a reserved leaf is never used for another message. | Brief "No key reuse" rule (`QEEP — Developer Brief.md`, section 5, line 114) | Decided | P3 SDK |
| DR-06 | Q-Key restore syncs the leaf bitmap from the chain, then selects the next leaf above `max(onchainUsed, journalUsed) + 16`. | Brief: the SDK stores local state plus an encrypted backup; backups can be stale | Decided | P3 SDK and Q-Key restore |
| DR-07 | Spill cancels all active requests (`pending` and `ready`) by incrementing the vault `epoch`; `execute` rejects requests with an old epoch. | HTML `spill()` closes open withdrawals (CF-05) | Decided | P3 contracts; P1 demo already simulates it |
| DR-08 | Two distinct terms: **Backup address** (Spill destination, on-chain) and **Q-Key backup** (encrypted file containing the seed and leaf state, off-chain). The UI must not shorten either to just "backup" where that would be ambiguous. | The HTML uses "Backup address"; the brief says "encrypted backup" (`QEEP — Developer Brief.md`, section 5, line 114) | Decided | P1 copy, P3 |
| DR-09 | The Phase 1 port keeps the prototype's behavior line by line: markup is converted to JSX components; demo state and transitions live in a typed engine (`apps/web/src/demo/engine.ts`); the prototype's DOM runtime, HTML templates, and Three.js mascot are extracted as JavaScript modules (`runtime.js`, `templates.js`, `mascot3d.js`) with hash routes replaced by path routes. The landing and the demo vault share one document through the `(qeep)` route group. Live code (`src/vault`, `src/components/live`, `/app`) never imports `src/demo` (lint rule). The live app in P3 is built as React components on the same CSS. | Measured parity: 0.00% pixel difference at 390/768/1280/1440 px for the landing and all five demo views (EV-27) | Decided | P1; revisit for P3 live views |
| DR-29 | Event names, argument shapes, `indexed` flags, and enum encodings used by the indexer were **provisional** in P2. **Reconciled in P3 step 3.4 (December 11, 2026):** `services/indexer/src/abi.ts` now takes the events from the compiled ABI (`@qeep/abi`, DR-37); the only shape change was the non-indexed `pubSeed` appended to `VaultCreated`; enum encodings were confirmed on anvil. API responses carry `meta.provisionalAbi: false` since the mainnet deployment (December 29, 2026). | No compiled contracts existed in P2; anvil end-to-end test in P3 (`services/indexer/test/anvil.test.ts`) | Decided (reconciled) | P3 integration |
| DR-30 | Test databases: Vitest suites run on PGlite (in-process Postgres, no server, no credentials) by default; `pnpm test:supabase` runs the same suites on Supabase using only the schema `qeep_test`, which is dropped and re-migrated per test file. The reset helper refuses every other schema. The local Homebrew PostgreSQL on port 5432 is not used (ownership unknown). | User instruction (December 11, 2026): Supabase cloud, not localhost; the dedicated project does not exist yet | Decided | P2 tests |
| DR-31 | Notification delivery is at-least-once with a stable idempotency key per (event, subscription). A job is skipped when its event leaves the canonical chain (re-queued if it returns), the request is cancelled, closed by Spill, or executed, or the subscriber leaves. An open request past its Drip is still delivered, labelled ready, because the owner can still Spill (DR-62 keeps ready requests open). Max 8 attempts, then dropped with an alert. | ARCHITECTURE.md section 10; brief: Timekeeper notifications | Decided | P2 worker |
| DR-34 | Addresses and hashes are stored as lowercase `0x` hex `text` with regex `CHECK` constraints instead of `bytea`; amounts and request ids are `numeric(78,0)`. Identical behavior across `pg`, the Supabase poolers, and PGlite; storage overhead is negligible at MVP scale. | P2 schema review | Decided | P2 DB |
| DR-36 | Contract toolchain: solc 0.8.28 pinned; `evm_version = "shanghai"` until DR-40 confirms Cancun opcodes on 46630 (no `TSTORE`/`MCOPY` dependency); `via_ir` off so `forge coverage` works; OpenZeppelin 5.6.1 and forge-std v1.17.0 installed through pnpm (lockfile-pinned) with remappings to `node_modules`, not `forge install`, because `forge install` adds Git submodules and stages files (section 4). Foundry 1.8.3 lives in `~/.foundry/bin` and must be on `PATH`. December 17, 2026: DR-40 confirmed `PUSH0`, `TSTORE`/`TLOAD`, and `MCOPY` on 46630 (`BLOBBASEFEE` is unsupported, as on every Arbitrum chain). The target stays `shanghai`: the contracts use no Cancun opcode, and changing it would alter the tested bytecode. | `contracts/foundry.toml`, `contracts/package.json` | Decided | P3 contracts |
| DR-37 | Compiled ABI distribution: `contracts/scripts/export-abi.mjs` writes the generated ABI and factory bytecode to `packages/abi` (`@qeep/abi`); the indexer and the SDK import it. Solidity enum values are mirrored by hand in `packages/abi/src/enums.ts` and checked by the anvil end-to-end test. | DR-29 asked for a two-file swap | Decided | P3 integration |
| DR-35 | Backend tests use Vitest 3.2 with Vite 6 (pinned through `pnpm.overrides`), because Vitest 5 depends on rolldown, whose native binding requires Node ≥ 22.12 and the toolchain is Node 22.11. Revisit when Node is upgraded. | `Cannot find native binding` with Vitest 5 on Node 22.11.0 | Decided | P2 tests |

### 10.2 Category B — recommendation available

**DR-10 — Early start of the P3 contract workstream**
- Recommendation: when a second session or engineer is available, start the P3 contract and SDK workstream early, in parallel with P1 and P2, on its own branch. Its deliverables and evidence stay under P3. Integration work in P3 still waits for P1 and P2.
- Alternatives: (a) strictly sequential P1 → P2 → P3: one track, easiest to manage, M1 slips by roughly the length of P1 and P2 (estimate); (b) pause frontend work to start contracts first: M1 sooner, landing and demo delayed.
- Owner: PM with Head Dev. Dependency: capacity for a second session or engineer; Foundry installed. Latest decision point: when the M1 date is reconfirmed.
- Reversible assumption: sequential until staffing is confirmed. Frontend work proceeds without waiting for this decision (user instruction, December 10, 2026).
- Status: Assumed. Blocks: nothing in P1 or P2. Schedule figures in section 6 are estimates.

**DR-11 — CTA targets and demo routes**
- Recommendation: "Launch App" opens `/app` in the Testnet and Mainnet environments and `/demo/overview` in the Demo environment. "Try the withdrawal demo" keeps running the Drip demo on the landing page. "Open the demo vault" and the footer "Demo vault" links open `/demo/*`.
- Alternative: Launch App always goes to the demo until mainnet (safer against confusion, but the testnet cannot be demoed from the landing page).
- P1 routing (in force): the public landing stays at `/`, the runnable demo at `/demo/*`, and the real app entry point at `/app`. The landing keeps every approved path into the demo. While live integration is pending, `/app` shows an accurate status and an obvious path to the demo.
- Owner: Product Owner. Latest decision point: end of P3 (before the public testnet announcement). The choice is controlled through environment configuration.
- Status: Accepted for P1 (user instruction, December 10, 2026), reversible. Independent work: the component port is unaffected.

**DR-12 — Drip range**
- Recommendation: the contract accepts a continuous Drip. `MIN_DRIP = 1 hour`, `MAX_DELAY = 7 days`. Vault default Drip in `[MIN_DRIP, MAX_DELAY]`. Per-request delay in `[defaultDrip, MAX_DELAY]`. The UI keeps showing the prototype's 4 presets.
- Alternatives: the contract accepts only 4 enum values (simpler to review, inflexible); no upper bound (risk of funds locked for a long time through input mistakes).
- Owner: Head Dev. Latest decision point: start of the P3 contract workstream. Assumption: the recommendation.
- Status: **Decided** (user approval, December 29, 2026). Independent work: SDK, verifier.

**DR-13 — Timekeeper limits**
- Recommendation: max 3 Timekeepers per vault. Each request can be extended **once** in total (by any Timekeeper) with `extension ≤ TK_MAX_EXT = 8 hours`, only while `pending`. This satisfies "limited per request and in total".
- Alternatives: each Timekeeper once per request (up to 24 hours total, larger griefing); a total limit per period (requires extra state).
- Owner: Product Owner (values), Head Dev (mechanism). Latest decision point: start of the P3 contract workstream. Assumption: the recommendation (matches the HTML).
- Status: **Decided** (user approval, December 29, 2026).

**DR-14 — Asset registry for Spill**
- Recommendation: each vault keeps its own asset list (max `MAX_ASSETS = 16`, ETH always included). The initial list comes from the factory default at deployment. Adding an asset: a Q-Key action that takes effect immediately (it increases protection). Removing an asset: through `MAX_DELAY`. Spill iterates the list, uses `try/catch` per asset with a per-transfer gas limit, and emits a per-asset result. Assets outside the list can still be withdrawn through a regular request.
- Alternatives: a global factory allowlist (an admin could affect Spill for every vault); a permissionless registry (griefing with malicious tokens).
- Owner: Head Dev. Latest decision point: start of the P3 contract workstream, mandatory before the mainnet deployment.
- **Spill partial failure — Decided (user approval, December 11, 2026): skip and emit.** Evidence: AC-21 ("one failing token does not block the others"), the mandatory test in ARCHITECTURE.md section 14.1 ("16 assets with one gas-bomb token → the other assets are still sent"), and the `SpillAsset(asset, amount, ok)` event. Implemented: gas-capped `balanceOf` and `transfer` per asset (`SPILL_TRANSFER_GAS = 100,000`), at most 32 bytes of return data copied, `ok = false` on failure; the failed asset stays in the vault and can leave through a normal request. Spill reverts as a whole (`InsufficientGas`) when less than about 233,000 gas remains before an asset, so a relayer cannot burn the signature by starving transfers. Trade-off: a whole-Spill revert is simpler to reason about, but one hostile or restricted token (for example a Stock Token whose issuer does not allow the Backup address) would block the emergency path for every asset.
- **Spill and pending changes — Decided (user approval, December 11, 2026):** Spill does not cancel pending configuration changes; the owner cancels them separately (Q-Key or cancel-only address). Silent in the brief and the HTML; a Spill must not depend on the change queue.
- Status: **Decided**: Spill partial failure and Spill vs pending changes on December 11, 2026; the registry shape and limits (`MAX_ASSETS = 16`, add immediately, remove through `MAX_DELAY`) on December 29, 2026 (user approval). Implemented in `contracts/src/QVault.sol`.

**DR-15 — WOTS+ variant and message format**
- Recommendation: WOTS+ `n = 32`, `w = 16`, `len = 67` (64 + 3 checksum) over keccak256, with a SPHINCS+-style tweakable hash: `F(pubSeed, adrs, x) = keccak256(pubSeed ‖ adrs ‖ x)`. Leaf = `keccak256(pubSeed ‖ leafAdrs ‖ pk_0 ‖ … ‖ pk_66)`. Merkle node = `keccak256(pubSeed ‖ nodeAdrs ‖ left ‖ right)`. `pubSeed` is stored in the vault together with the root. Message digest = `keccak256(abi.encode(DOMAIN_TAG, chainId, vault, nonce, requestEpoch, keyEpoch, actionType, asset, to, amount, delay, ref, keccak256(data), validUntil))` (details in ARCHITECTURE.md section 4.5). Signatures expire after `validUntil`.
- Alternatives: classic WOTS without tweaks (cheaper gas, weaker multi-target security); an L-tree leaf hash (more hashing).
- **Pinned byte layout (P3 step 3.1, implemented and verified across Solidity and TypeScript):** `adrs = uint32 type ‖ uint32 leaf ‖ uint32 chain ‖ uint32 step ‖ 16 zero bytes` (types: chain hash, leaf compression, tree node); `pubSeed = keccak256("QEEP.pubSeed" ‖ seed)`; `sk = keccak256("QEEP.sk" ‖ seed ‖ uint32 leaf ‖ uint32 chain)`; digits are the 64 digest nibbles, most significant first, then the checksum `Σ(15 − d)` as 3 nibbles; the digest is `keccak256(abi.encode(Action))` with 14 static fields in the order of ARCHITECTURE.md section 4.5; request ids are sequential per vault from 1. Shared vectors: `packages/sdk/test-vectors`.
- **Refinement to confirm:** `keyEpoch` is **not** part of the hash address (it stays in the signed digest). The tree then does not depend on when it is installed, and `pubSeed` is already unique per tree. No security loss as long as every rotation uses a new seed (ARCHITECTURE.md section 4.8 requires it).
- Owner: Head Dev. Status: **Decided** (user approval, December 11, 2026), including the refinement above. A layout change after a deployment would invalidate existing Q-Keys.

**DR-16 — Reserved leaves and warnings**
- Recommendation: the last 8 leaves (`RESERVED_LEAVES = 8`) can only be used for Spill, root changes, and cancel. The UI warns when ≤ 64 keys remain and suggests rotation.
- Alternative: no reserve (risk of being locked out of Spill when keys run out).
- Implemented locally with one clarification: "cancel" includes `CANCEL_CHANGE`, so an owner who is low on keys can still cancel an attacker's pending change. Reserved leaves therefore accept `SPILL`, `CANCEL`, `CANCEL_CHANGE`, and `QUEUE_CHANGE(ROOT)`.
- Owner: Head Dev. Status: **Decided** (user approval, December 11, 2026): `RESERVED_LEAVES = 8`, accepted actions `SPILL`, `CANCEL`, `CANCEL_CHANGE`, `QUEUE_CHANGE(ROOT)`; UI warning at ≤ 64 keys left.

**DR-17 — Single active signing device**
- Recommendation: the MVP supports one active signing device per Q-Key. Restoring on a new device is a "device move": the old device must be treated as inactive. The UI shows a warning and applies DR-06.
- Alternative: per-device leaf range partitions (more complex, supports multiple devices).
- Owner: Product Owner. Latest decision point: start of P3. Status: Assumed.

**DR-18 — Q-Key encryption on device and in the backup file**
- Recommendation: the seed and leaf state are encrypted with a key derived from the passphrase via Argon2id (WASM, parameters ≥ 64 MiB, t=3) and AES-256-GCM (WebCrypto), stored in IndexedDB. Unlock per tab session; the in-memory key is wiped when the tab closes or after 15 minutes idle. The Q-Key backup file is versioned JSON containing the ciphertext and KDF parameters.
- Alternative: PBKDF2-SHA256 with 600k iterations via WebCrypto (no WASM, weaker against GPUs).
- Owner: Head Dev. Latest decision point: start of P3. Status: **Decided** (user approval, December 21, 2026): Argon2id plus AES-256-GCM in IndexedDB; the unlocked key lives only in memory and is wiped after 15 minutes idle or when the tab closes. The brief sets no session limit; it only requires local leaf state plus an encrypted backup (`QEEP — Developer Brief.md`, section 5, line 114). **Passphrase source (user approval, December 22, 2026):** setup offers a generated passphrase by default, seven words from the BIP-39 English list separated by spaces and shown as a numbered list (joined with hyphens before the Product Owner's change later that day; both forms open a Q-Key) (about 77 bits, platform CSPRNG, `apps/web/src/vault/passphrase.ts`). The user must tick "I saved this passphrase in a safe place" before the Q-Key backup downloads, and can switch to a passphrase of their own (at least 12 characters). The brief does not say who chooses the passphrase; its retail users (section 1, line 24) and the threat of stolen keys (section 2, line 32) favor a strong generated one, because a weak passphrase can be guessed offline against a stolen backup file.

**DR-19 — Admin and upgradeability**
- Recommendation: vaults and the implementation are not upgradeable. No admin role over vault funds or vault parameters. The factory has an owner (multisig) that only controls the beta gate (DR-20) and the default asset list for new vaults. The factory owner cannot affect existing vaults.
- Alternative: upgradeable proxies (bugs can be fixed, but this creates an ECDSA key with power over vaults, contradicting the USP).
- Owner: Head Dev, Product Owner. Latest decision point: start of the P3 contract workstream. Status: **Decided** (user approval, December 29, 2026).

**DR-20 — Beta TVL cap enforcement**
- Recommendation: (1) the factory has a beta gate: creating a mainnet vault requires the creator address to be on an allowlist or an operator-signed invite code; (2) a per-vault ETH cap is enforced in `receive()`; (3) ERC-20 and Stock Tokens have no cap, because incoming ERC-20 transfers cannot be blocked and the MVP has no price oracle; the app advises small amounts; (4) the app shows the ETH cap before a deposit and refuses more. Cap values are in DR-46.
- Alternatives: a price oracle for value caps (adds dependencies and attack surface); no on-chain cap at all (violates the brief).
- Owner: Product Owner, Head Dev. Latest decision point: before the mainnet deployment. Status: **Decided** (user approval, December 29, 2026). December 25, 2026: the gate, the cap, and its expiry are constructor arguments, so they are in force from the deployment transaction (DR-73). Points (3) and (4) **decided** the same day (user approval); AC-40 follows them.

**DR-21 — Applying sensitive changes**
- Recommendation: changes (backup address, root, add/remove Timekeeper, cancel-only address, asset removal) are queued with the Q-Key and take effect lazily: read functions and actions use the new value once `block.timestamp ≥ effectiveAt`. No "apply" transaction is needed. At most one pending change per kind.
- Alternative: an explicit `applyChange` function callable by anyone (clearer events, needs an extra transaction).
- **Decided (user approval, December 11, 2026): hybrid.** Correctness is lazy: every view and every action uses the new value once `block.timestamp ≥ effectiveAt`, so no keeper transaction is needed and invariant 5 holds to the second. The next state-changing call, or the permissionless `applyDueChanges()`, writes due changes to storage and emits `ChangeApplied`. The read model mirrors this: `getVault` (`services/db/src/read.ts`) overlays due changes when given the current time, and `ChangeApplied` updates the stored rows. Trade-offs: pure lazy (no event at the effective moment; the indexer must infer state from time) or pure explicit apply (simpler events, but a change only takes effect when someone pays for a transaction, which breaks "exactly at effectiveAt").
- Owner: Head Dev. Status: **Decided** (user approval, December 11, 2026). Implemented in `contracts/src/QVault.sol` and mirrored in the read model.

**DR-22 — Cancelling pending changes and replacing the cancel-only address**
- Recommendation: a pending change can be cancelled with the Q-Key or by the cancel-only address before it takes effect. The cancel-only address can be replaced through `MAX_DELAY`.
- Alternative: only the Q-Key can cancel (the cancel-only address is useless if the Q-Key is stolen and the thief replaces the Backup address).
- Cancelling withdrawal requests by the cancel-only address is settled by the brief (contract section, `cancel(requestId)`).
- **Decided (user approval, December 11, 2026):** the cancel-only address may cancel pending changes of every kind **except `CANCEL_ADDR`** (its own replacement). Without this safeguard a leaked cancel-only key can block its own removal forever and, with it, every Backup address change and root rotation. With it, the owner replaces the leaked address after `MAX_DELAY`, then proceeds. Trade-off: if the Q-Key is stolen, the attacker's attempt to replace the cancel-only address can only be stopped with the Q-Key (cancelChange) or by Spill, not by the cancel-only address. The cancel-only address may still cancel a pending root rotation; with a stolen cancel-only key that delays rotation until the address is replaced (reserved leaves keep this possible).
- Owner: Product Owner, Head Dev. Status: **Decided** (user approval, December 11, 2026). Implemented in `contracts/src/QVault.sol`.

**DR-23 — API and worker placement**
- Recommendation: the read API lives in Next.js route handlers (`/api/v1/*`). The indexer, Timekeeper bot, and notifier run as separate Node processes sharing `services/*` packages.
- Alternative: a single separate API service (more infrastructure).
- Owner: Head Dev. Latest decision point: start of P2. Status: Assumed; implemented in P2 (`apps/web/src/app/api/v1`, `services/*`).

**DR-24 — ORM and migrations**
- Recommendation: Drizzle ORM + drizzle-kit, versioned SQL migrations in the repository, run explicitly (not automatically at startup).
- Alternatives: Prisma (complete tooling, heavier runtime); raw SQL + node-pg-migrate.
- Owner: Head Dev. Latest decision point: start of P2. Status: Assumed; implemented in P2 (Drizzle ORM 0.45, drizzle-kit 0.31, `pg`; migration `services/db/migrations/0000_init.sql`).

**DR-25 — "How it works" page**
- Recommendation: an indexable `/how-it-works` route covering the steps Setup → Deposit → Request → Drip → Cancel/Execute → Spill, the roles matrix, and honest claims. Skeleton in P1, final content in P3.
- Alternative: only the `#drip`/`#flow` sections on the landing page (does not explicitly meet the brief's deliverable).
- Owner: Product Owner (copy), Lead Engineer (implementation). Latest decision point: end of P1. Status: Assumed.

**DR-26 — Notification channel**
- Recommendation: Telegram first (simple bot, opt-in via a `start` deep link), email later.
- Alternative: email first (requires a provider and domain reputation).
- Owner: PM. Dependency: DR-44. Latest decision point: start of P2. Status: Assumed; P2 builds the channel-neutral pipeline with log and mock transports and the Telegram start-link opt-in; the Telegram transport waits for DR-44.

**DR-27 — Indexer confirmation**
- Recommendation: the indexer processes blocks up to the `safe` tag (fallback: `latest − 20` blocks when the tag is unsupported), keeps the last 256 block hashes for reorg detection, and shows `latest` events as "unconfirmed" in the UI.
- Alternatives: `finalized` only (too slow for Timekeeper notifications); `latest` only (reorg-prone).
- Owner: Head Dev. Dependency: DR-40 (chain finality behavior). Latest decision point: start of P2. Status: Assumed; implemented in P2 with a fixture source. Open for P3: if the `safe` tag lags the head by more than 30 seconds on 46630, the sync banner (AC-31) would always show; DR-40 research must measure this. **P3 measurement (December 17, 2026, section 10.5):** on 46630 `safe` lags the head by about 15 minutes (3,900–4,900 blocks at ~192 ms) and `finalized` by about 21 minutes, so `safe` mode would always show the sync banner (AC-31) and miss the 2-minute AC-19 window. **Proposal for 46630:** `INDEXER_CONFIRMATION=head` with `INDEXER_CONFIRMATION_DEPTH=10` (~2 seconds behind the sequencer head) and `INDEXER_REORG_WINDOW=8192` (~26 minutes of block hashes, longer than the `safe` lag). The status row keeps the real `safe` block, so the UI can label newer events "unconfirmed" (not yet posted to L1). Implemented as opt-in configuration in `services/indexer/src/ingest.ts`; the default stays `safe`. Trade-off: a sequencer reorg (rare, only if a batch fails to post) is handled by the existing reorg path instead of being avoided. **Decided for 46630** (Product Owner approval, December 17, 2026): `head` mode with depth 10 and a reorg window of 8,192 blocks; "confirmed" in AC-19 means included by the sequencer and at least 10 blocks deep. This also resolves DR-32. Other chains keep the `safe` default.

**DR-28 — PostgreSQL hosting on Supabase**
- Recommendation: one dedicated Supabase project per environment (Dev/Test, Testnet, Mainnet). QEEP tables live in the schema `qeep` (not exposed by the Supabase Data API). Migrations, indexer, and workers use the direct or session connection; the Next.js API on serverless hosting uses the transaction pooler (port 6543). All code sets `search_path` per transaction, so no role or pooler setting is required. TLS verification uses the public Supabase CA certificate committed at `services/db/certs/supabase-prod-ca-2021.crt` (or its PEM text in `DATABASE_SSL_CA` on Vercel). Migrations require `QEEP_DB_TARGET_CONFIRM` equal to the project ref.
- Alternatives: self-hosted PostgreSQL next to the workers (more operations work); Neon or another managed Postgres (same code, different pooler rules).
- Owner: Head Dev (setup), PM and Finance (plan and budget, DR-43). Latest decision point: before P3 hosted deployment.
- Status: **Decided** (Product Owner approval, December 11, 2026). Dev/Test project provisioned (PostgreSQL 17.12); schemas `qeep`, `qeep_dev` (fixture data), and `qeep_test` (automated tests) migrated on December 11, 2026. **Changed by the Product Owner (December 28, 2026):** mainnet uses the same Supabase project as testnet, in its own schema `qeep_mainnet`, because testnet is retired once mainnet runs. The indexer and the Timekeeper refuse a schema that holds data of both networks. `pnpm test:supabase` is no longer run against this project after the mainnet schema exists.

**DR-33 — API rate limiting**
- Implemented: two layers. An in-memory fixed window per IP per server instance (P2), plus counters shared by every instance in PostgreSQL (`api_rate_window`, migration `0001_rate_windows`). `API_RATE_LIMIT_PER_MINUTE` (default 120) covers reads, `API_WRITE_LIMIT_PER_MINUTE` (default 10) covers creating and deleting subscriptions. IP addresses are stored only as an HMAC, for about 10 minutes. If the counters are unreachable, requests pass with the in-memory layer only.
- Alternatives: the hosting platform's limiter (paid plan, no code); a separate shared store such as Redis (another service to run). Reads are batched by 10 to keep the added database load small.
- Owner: Head Dev with Ops. Dependency: DR-43. Latest decision point: before the public testnet announcement. Status: Assumed; the migration must be applied to schema `qeep` before the shared layer is active there.

**DR-68 — Wallet connectors for the live app**
- Decision: the live app offers both the injected connector (MetaMask, Rabby, and other browser wallets) and WalletConnect (mobile wallets). The WalletConnect project ID comes from Reown and is public configuration (`NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`), restricted to the app's domains in the Reown dashboard. The wallet only pays gas; vault authorization stays with the Q-Key in the browser, so a mobile wallet never sees the Q-Key.
- Alternative: injected only (no external account, desktop browsers only).
- Owner: Product Owner. Status: **Decided** (user approval, December 21, 2026). Without a project ID the app falls back to the injected connector.

**DR-69 — USD totals in the live app**
- Decision: Overview and the wallet menu show the vault's total in USD (Product Owner request, December 22, 2026). Display only: the value never reaches signing, limits, or the contracts, so DR-20 (no price oracle) is unchanged.
- Recommendation in use: the server reads the public Coinbase ETH-USD spot price (no key, no visitor or vault data sent). Assets are priced by address, never by symbol; assets without a price are counted and named as not included. On testnet the total says that test funds have no real value.
- Alternative: an on-chain price feed (none confirmed on 46630).
- Owner: Product Owner. Status: Decided for the display; the price source is Assumed. Revisit the source and its terms before mainnet.

**DR-70 — Vault names**
- Decision: a user can name a vault during setup and rename it at the vault title (Product Owner request, December 22, 2026; the brief and the HTML are silent, so there is no conflict). The name is a label in this browser's storage: not on the chain, not sent to the server, not in the Q-Key backup, and not in Telegram messages. Signing dialogs show the address.
- Alternative: an on-chain or server-side name (follows the user across devices, but is public or needs an account).
- Owner: Product Owner. Status: Decided for the feature; device-only storage is Assumed.

**DR-52 — AC-27 visual parity threshold**
- Decision: each snapshot (one page at one viewport: 390, 768, 1280, 1440 px) may differ from `qeep-v2x1.html` in at most 1% of its pixels (pixelmatch threshold 0.1), measured with reduced motion, the SVG mascot, and a fixed clock. Results are never averaged across snapshots. Page height must match.
- Critical UI is checked separately in every snapshot: CTAs, navigation, form controls, and timer layout must have the same visibility as the prototype and sit within 2 px of its position and size.
- When the reference HTML is not present (it is kept locally and not committed), the parity run reports every snapshot as skipped, never as passed.
- Owner: Product Owner. Status: Decided (December 10, 2026). Evidence: `apps/web/e2e/parity.spec.ts`, `apps/web/test-results/parity/parity.json`.

**DR-53 — Contrast of the unlit statement words (CF-17)**
- Decision: keep the scroll reveal and raise the unlit word opacity from .16 to .5 (navy on `--ivory`, 3.24:1). The statement is bold and at least 32 px at every breakpoint, so it is large-scale text with a 3:1 requirement; normal text keeps 4.5:1. Lit words stay 15.37:1.
- Intentional visual difference from the approved HTML: unlit words are darker. The difference only appears while words are unlit, so reduced-motion parity snapshots are unaffected.
- Owner: Product Owner. Status: Decided (December 10, 2026). Evidence: `apps/web/e2e/contrast.spec.ts`, `apps/web/test-results/contrast.json`.

**DR-54 — Phase 1 copy for the live app entry and live UI states**
- Decision: "Live vault access isn’t available yet. Try the QEEP demo." with a "Try the demo" action on `/app`; "Coming to testnet." as the availability label; "Switch to {networkName} to continue." for the wrong network; "Syncing. Showing vault data as of block {blockNumber}." for stale data with a known block; "Use your Q-Key on one device at a time." for Q-Key guidance. Fixture-based previews on `/app/states` are labelled "Simulated".
- Remaining new copy on `/app` and `/app/states` is listed in `apps/web/src/components/live/copy.ts` (`REVIEW`) and in the Phase 1 handoff for review.
- Scope: Phase 1 copy only. It does not close the Legal review (DR-47).
- Owner: Product Owner. Status: Decided (December 10, 2026).

**DR-72 — One vault per root**
- Decision: `QVaultFactory.createVault` accepts each Merkle root once (`rootUsed`, error `RootAlreadyUsed`). A Q-Key belongs to one vault, and its one-time keys must never sign for two. A failed creation does not use up the root. Roots installed later by a rotation are not registered in the factory.
- Cost: about 22,400 gas per vault creation. `QVault` is unchanged: its bytecode equals the implementation on 46630, whose factory does not have this check.
- Alternative: enforce it only in the app (no gas cost, but other clients are not covered).
- Owner: Product Owner. Status: **Decided** (user approval, December 25, 2026).

**DR-73 — Mainnet launch sequence**
- Decision (user instruction, December 25, 2026): (1) the full contracts are deployed directly, without address reservation; (2) the constructor sets the gate, the ETH cap, and its expiry, and the gate is on from the first block; (3) the Safe allowlists only the smoke test wallet; (4) after the security review the Safe sets the final cap, then turns the gate off. In that order there is no moment with an open gate and no cap. `defaultAssets` starts empty.
- There is no rollback: a contract fix means a new factory, which is why public creation stays closed until go-live.
- Scripts refuse a mainnet broadcast without `EXPECTED_CHAIN_ID=4663`, `ALLOW_MAINNET_BROADCAST=1`, and the address pinned from the dry run. Only the user broadcasts.
- Owner: Product Owner. Status: **Decided**; cap values in DR-46.

**DR-74 — A Q-Key belongs to one network**
- Decision: the Q-Key backup records its chain ID in the authenticated header. Setup and restore refuse a backup made for another network. A backup without a chain ID was made before this rule and belongs to 46630.
- Reason: one-time keys are used once in total, not once per network. It extends the rule in DR-72 (one vault per root) across networks.
- Owner: Head Dev. Status: **Decided** (user approval of stage 3.6.3, December 25, 2026).

**DR-75 — Restore reads the chain and asks for confirmation**
- Decision: a restore finds vaults through chain logs, shows each match with its address, creator, date, and Backup address, and stores only the vault the user confirms. Logs are read in ranges of at most 9,000,000 blocks, because the public RPC refuses more than 10,000,000 (section 10.6).
- Alternative: the indexer API (faster, but the read model can lag and is not a source for authorization data, DR-04).
- Owner: Head Dev. Status: **Decided** (user approval of stage 3.6.3, December 25, 2026).

### 10.3 Category C — needs human input

| ID | Exactly what is needed | Owner | Affected step | Status | Independent work |
| --- | --- | --- | --- | --- | --- |
| DR-40 | **Public network facts, researchable and verifiable by engineering:** chain IDs 46630/4663, official public RPC URLs, explorer and verification API endpoints, testnet faucet location, finality behavior (`safe`/`finalized`), calldata size limits, gas and L1 data pricing model. Each fact is recorded with its official source URL and the date checked. Research can be done by engineering; Head Dev confirms the result. Recategorized at P1 start: effectively category B (engineering research, Head Dev confirmation); kept here for ID stability. Team-owned inputs moved to DR-51. | Head Dev | P3 testnet deployment, P3 indexer, P4 mainnet | **Researched for 46630** (December 17, 2026): facts and sources in section 10.5; Head Dev confirmation pending. **Researched for 4663** (December 25, 2026): section 10.6 | All of P1 and P2 (fixtures, local environment) |
| DR-41 | Stock Token contract addresses on testnet and mainnet, the token standard, and the issuer's transfer restriction rules (recipient allowlist, trading hours, pause). | Product Owner | P3 fixtures, step 3.6 fork tests (AC-39) | **Researched for 4663** (December 25, 2026): the issuer lists 216 active Stock Tokens (`api.robinhood.com/rhj/assets`), ERC-20 with 18 decimals behind one upgradeable beacon that can pause transfers and block addresses. TSLA, NVDA, and SPY pass request, execute, and Spill on a local fork (`contracts/test/MainnetFork.t.sol`). December 28, 2026: with the real block and pause functions on the fork, Spill skips the Stock Tokens and sends everything else, and they can leave after the restriction ends. 73 of the 216 tokens have a share multiplier other than 1 (for example 8 for SNDK); the app shows token units and says so on Deposit. Open: whether any becomes a default asset | Tests with a mock token that mimics the restrictions |
| DR-42 | Provisioning action: Head Dev prepares the testnet deployer as a local Foundry keystore on the deployment machine and funds it from the faucet. No key is shared in chat or documents. | Head Dev | P3 testnet deployment | **Done** (December 17, 2026): keystore `qeep-testnet-deployer` (`0x632a6495befc54Eee6C569C9f56127a4321Cf223`, funded with 0.01 ETH, nonce 0) and a separate factory owner keystore `qeep-testnet-owner` (`0x0Ed9587B64265a751656bEA4bC115be747fdc721`) on the deployment machine | Deployment to local anvil |
| DR-43 | Hosting choice and monthly budget for the web app, workers, and PostgreSQL per environment (Testnet, Mainnet). | PM, Finance | P3 deployment, P4 | **Partly decided** (December 11, 2026): PostgreSQL on the Supabase **Free** plan (short-lived project). Dev, Test, and Testnet share one project through separate schemas. Free projects pause after about 7 days without activity (API answers 503 until restored in the dashboard), 500 MB database, at most 2 active free projects. Indexer and Timekeeper worker host: **Railway** (Product Owner, December 17, 2026; same region as the database); project `qeep-testnet` created on the **Trial** plan (December 21, 2026), upgrade to Hobby when the trial credit runs low. Mainnet database: same project, schema `qeep_mainnet` (DR-28). The go-live keeps the current Supabase plan (Product Owner, December 29, 2026); an upgrade with backups follows later. Still open: the monthly budget | Local development |
| DR-44 | Provisioning of the Telegram bot (token stored in the hosting secret manager) and, if used, an email provider with a sending domain. | PM, Ops | P3 live notifications (AC-19 on testnet) | **Done for testnet** (December 11 to 22, 2026): Telegram bot `@qeep_alerts_bot` created by the team and added to the group "QEEP Vault App Notification"; token kept in `services/.env.local` only. December 21, 2026: Telegram transport (`services/timekeeper/src/telegram.ts`) and opt-in webhook `POST /api/v1/telegram/webhook` (private `?start=` and group `?startgroup=` links, secret-token header) implemented and tested locally. December 21, 2026: secrets set in Vercel and Railway, Timekeeper worker running with the Telegram transport, webhook registered (requests without the secret header get 401). The AC-19 testnet check passed on December 22, 2026. Email provider not planned. **Mainnet uses the same bot** (Product Owner, December 28, 2026): registering its webhook ends the testnet opt-in, so the testnet Timekeeper is stopped first. **Done for mainnet** (December 29, 2026): webhook on `https://qeeplock.app`, opt-in and delivery checked with a real withdrawal | P2 notifier with a local log transport |
| DR-45 | Bug bounty platform and budget. | Product Owner, Finance | After go-live | Open. Public copy does not mention a bug bounty (December 25, 2026) | — |
| DR-46 | Beta cap values per asset (ETH, each ERC-20, each Stock Token) and the gating policy (allowlist or invite). | Product Owner, Finance | Step 3.6.5 (deployment values), step 3.6.7 (final values) | **Decided** (user approval, December 29, 2026): 0.5 ETH per vault for 180 days; ERC-20 and Stock Tokens have no cap (DR-20). The deployment uses the expiry 2027-06-27 00:00 UTC (`1814054400`), and it stayed in force at go-live, 180 days after the deployment day. Gating: allowlist | Mechanism with placeholder values |
| DR-47 | Legal review of claims, disclaimers, terms of use, the notification privacy policy, and the "Built on Robinhood Chain" copy. | Legal | P3 public testnet, P4 mainnet, demo video | Open | All technical work |
| DR-48 | Production domain and the official X account URL for the `SOCIAL.x` footer slot. | Product Owner | P3 public testnet and final metadata (placeholder allowed in P1) | **Decided** (Product Owner, December 29, 2026): `https://qeeplock.app` and `https://x.com/QeepLock`. The domain serves the mainnet app since December 29, 2026; `www` redirects to it, and search indexing stays off until go-live | Metadata with placeholders; `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_SOCIAL_X` switch it on |
| DR-49 | Mainnet signers: hardware wallet or multisig for the deployer and the factory owner, plus the list of signers. | Head Dev, Product Owner | Step 3.6.5 | **Decided** (December 25, 2026): the factory owner is a Safe v1.4.1, 2-of-3, with Foundry keystores as owners; the deployer is a separate keystore without any role afterwards. Later handover uses `swapOwner`; no private key is transferred. The four wallets exist since December 25, 2026; the Safe `0x1341BDE76d0C0A03Fb66619e2b2f68Db4d87da4a` was created on December 29, 2026 | Rehearsal on a fork |
| DR-50 | Product Owner sign-off on the five P0 documents and the instruction to start P1. | Product Owner | P1 start | **Decided** (December 10, 2026: P0 accepted as the working baseline and P1 authorized; DR-10 and DR-11 handled as recorded above) | — |
| DR-51 | **Team-owned provider choices and access:** the RPC provider for each environment (public endpoint or a paid provider) and its API keys, the explorer verification API key, faucet funding of the deployer, and monitoring access. Keys live only in the hosting secret manager or local uncommitted files. | Head Dev, Ops | P3 testnet deployment and hosted indexer, P4 mainnet | **Testnet decided** (December 17, 2026): the public endpoint `https://rpc.testnet.chain.robinhood.com` for deployment and the indexer (paced at 20 calls per second; switch to a provider such as Alchemy if it rate-limits the hosted indexer); explorer verification needs no key (Blockscout). Monitoring and mainnet open | All of P1 and P2 |

### 10.4 Category D — deferred

| ID | Topic | Why it can wait | Revisit trigger | Status |
| --- | --- | --- | --- | --- |
| DR-60 | Optional relayer | The brief calls it optional; testnet users can pay gas from an EOA | After M2, or when EOA gas becomes an obstacle for the demo | Deferred |
| DR-61 | QEEP project token and the copy "QEEP is not a token" | Tokens are outside the MVP; the mainnet configuration contains no token address | Official token launch decision | Deferred |
| DR-62 | Expiry of `ready` requests that are never executed; cancel after the Drip ends | The brief and HTML only allow cancel during the Drip; Spill remains available | Review findings or beta feedback | Deferred |
| DR-63 | Changing the default Drip | Not present in the HTML or the brief | Beta user requests | Deferred |
| DR-64 | UI internationalization | The approved copy is English | New market plans | Deferred |
| DR-65 | Landing page analytics | Not needed for M1–M3; adds privacy burden | Before a marketing campaign | Deferred |
| DR-32 | Fast-path notifications from unconfirmed (`latest`) events, labelled unconfirmed | AC-19 requires confirmed events; P2 indexes only up to the safe block | P3 testnet measurement shows the safe lag exceeds the 2-minute AC-19 window | **Resolved** (December 17, 2026: `safe` lags ~15 minutes on 46630); superseded by the DR-27 `head` decision for 46630 |
| DR-67 | Phase 3 step 3.6: mainnet deployment | Waited for a follow-up brief from December 11 to December 25, 2026 | — | **Reopened** (user instruction, December 25, 2026); launch design in DR-73 |
| DR-66 | Q-Key recovery without a backup (social recovery) | MVP: losing the Q-Key without a backup means funds cannot be moved; mitigation: mandatory Q-Key backup confirmation during setup | Post-beta | Deferred |
| DR-71 | Demo video for X | Product Owner (December 23, 2026): record it after the mainnet launch, so it shows the released product. The Phase 3 exit criterion is met by the Playwright recording | Mainnet go-live (step 3.6.7) | Deferred |

### 10.5 DR-40 research record: Robinhood Chain Testnet (46630)

Checked December 17, 2026 by engineering with read-only calls (no transaction sent). Head Dev confirmation pending.

| Fact | Value | Source |
| --- | --- | --- |
| Chain ID | 46630 (`0xb626`); `eth_chainId` matches | https://docs.robinhood.com/chain/connecting |
| Public RPC | `https://rpc.testnet.chain.robinhood.com`; the docs call public endpoints rate-limited and not for production | Same page |
| Recommended provider | Alchemy, `https://robinhood-testnet.g.alchemy.com/v2/<API_KEY>` | Same page |
| Explorer | `https://explorer.testnet.chain.robinhood.com`, Blockscout (backend v10.2.6); Etherscan-style API at `/api`; verification through `forge verify-contract --verifier blockscout`, no API key | `/api/v2/config/backend-version` |
| Faucet | `https://faucet.testnet.chain.robinhood.com` (not listed on the docs page above); Sepolia ETH bridged through the canonical bridge also works | Faucet site; docs "Bridging" |
| Client | `nitro/v3.14.0-rc.1`; `ArbSys.arbOSVersion()` returns 116 | `web3_clientVersion`, precompile `0x64` |
| Block time | ~192 ms | Blockscout `/api/v2/stats` |
| Finality | `safe` ~15 minutes behind the head (3,900–4,900 blocks), `finalized` ~21 minutes; both tags supported | Block timestamps via `eth_getBlockByNumber` |
| EVM | `PUSH0`, `TSTORE`/`TLOAD`, `MCOPY` accepted; `BLOBBASEFEE` rejected ("not supported on Arbitrum"); `block.number` is the L1 block number on Arbitrum chains, so `Deploy.s.sol` reads the L2 head through `eth_blockNumber` | `eth_call` probes; Arbitrum docs |
| Gas | Base fee 0.01 gwei; L1 calldata price 0 at check time (`ArbGasInfo.getPricesInWei`); deployment simulation 5,614,606 gas, about 0.000112 ETH | Precompile `0x6C`; `forge script` dry run |
| Logs | A 5,000,000-block `eth_getLogs` range is accepted for a quiet address; 300 blocks of all `Transfer` logs (1,066 logs) return in 1.4 s; no result-size limit hit. Ranges above 10,000,000 blocks are refused (December 25, 2026) | `eth_getLogs` probes |
| Rate limit | JSON-RPC batches supported; a burst of ~300 calls within 2 s returns HTTP 429; 20 calls per second held for 15 s; one HTTP 520 after 9 s observed (transient) | Probes; the indexer retries with backoff |
| Calldata size | Not measured; QEEP calldata is at most 2,660 bytes | `contracts/README.md` |

### 10.6 DR-40 research record: Robinhood Chain Mainnet (4663)

Checked December 25, 2026 by engineering with read-only calls over verified TLS (no transaction sent). Head Dev confirmation pending.

| Fact | Value | Source |
| --- | --- | --- |
| Chain ID and RPC | 4663; `https://rpc.mainnet.chain.robinhood.com` (rate-limited, not for production; Alchemy recommended) | https://docs.robinhood.com/chain/connecting |
| Client | `nitro/v3.14.0-rc.1`, ArbOS version value 116 | `web3_clientVersion`, precompile `0x64` |
| Block time | ~118 ms (average over 10,000 blocks) | Block timestamps |
| Finality | `safe` 5,807 blocks (~11 minutes) and `finalized` 9,134 blocks (~18 minutes) behind the head | `eth_getBlockByNumber` |
| EVM | `PUSH0`, `TSTORE`/`TLOAD`, `MCOPY` accepted; `BLOBBASEFEE` rejected | `eth_call` probes |
| Gas | 0.02 gwei; the L1 data price is not zero, about 1.1 gas per calldata byte | `eth_gasPrice`, `ArbGasInfo.getPricesInWei` |
| RPC limits | 240 of 240 calls at 20 per second succeeded; a 5,000,000-block `eth_getLogs` range is accepted for a quiet address, and more than 10,000,000 blocks (about 14 days) is refused; 1,000 blocks of all `Transfer` logs (3,552) in 1.5 s | Probes |
| Explorer | `https://robinhoodchain.blockscout.com`; its API answers automated clients with HTTP 403, so sources are verified through the web page. Sourcify lists 4663 as supported | Probes; `sourcify.dev/server/chains` |
| WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` (proxy, 18 decimals) | https://docs.robinhood.com/chain/contracts |
| USDG | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` (proxy, 6 decimals) | Same page |
| Safe v1.4.1 | SafeL2, SafeProxyFactory, and the fallback handler have the canonical code hashes pinned in `contracts/script/SafeV141.sol`; Safe's own configuration service lists the chain | `eth_getCode`; `safe-config.safe.global` |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | `eth_getCode` |
| Historic state | Kept for somewhere between 5,000 and 20,000 blocks (December 28, 2026), so a fork needs its state read early | `eth_call` probes |
| Stock Token registry | `0xe10b6f6B275de231345c20D14Ab812db62151b00`: beacon and access registry of the Stock Tokens; separate issuer accounts hold the block and pause roles | `RoleGranted` logs; simulated calls |
| Default anvil accounts | Carry EIP-7702 delegations; never use them on a fork of this chain | `eth_getCode` |
| Token transfer gas | WETH 58,483; USDG 65,162; NVDA and SPY 75,438; TSLA 77,467, all including the 21,000 base cost; below `SPILL_TRANSFER_GAS` | `contracts/test/MainnetFork.t.sol` with `--isolate` |

## 11. Phase status

| Phase | Status | Notes |
| --- | --- | --- |
| P0 | Complete, accepted as the working baseline | Five documents created on branch `phase-0-docs` |
| P1 | Complete; committed on `phase-1-frontend` (`7f6d6e9`, `6355028`), merged into `main` | Exit ACs have evidence: Playwright, axe, contrast (DR-53), parity under DR-52 (28 of 28 snapshots at or below 1%), Lighthouse with the production configuration (SEO 100 on `/` and `/how-it-works`). Open human items: review of the remaining new copy (DR-54 list), production domain (DR-48, deferred until purchased), install test on a physical device, Legal review (DR-47) before public testnet |
| P2 | Complete on branch `phase-2-backend` (base `6355028`), merged into `main` | Evidence: 56 Vitest tests green on PGlite and on Supabase (`pnpm test:supabase`, schema `qeep_test`, PostgreSQL 17.12, TLS verified with the committed CA), including parallel `SKIP LOCKED` delivery; migrations applied to schemas `qeep` and `qeep_dev` on the dedicated project (one journal row each, re-run is a no-op, `public` untouched); API smoke through the transaction pooler on fixture data in `qeep_dev`; Phase 1 Playwright 45/45, lint, typecheck, build. Hosted indexer and worker wait for DR-43 |
| P3 | Steps 3.1–3.5 complete; testnet handoff delivered on December 23, 2026 from branch `phase-3-testnet`; step 3.6 complete on `phase-3-mainnet` (3.6.1 to 3.6.7) | Evidence: `forge test` 60/60 (unit, fuzz, invariant, vectors, gas) and 60/60 with `FOUNDRY_PROFILE=ci` (10,000 fuzz runs, 256 invariant runs); coverage of `contracts/src` 98.92% lines, 98.44% statements, 95.65% branches, 100% functions; Vitest 81/81 on PGlite and on Supabase `qeep_test` (P2 56 + SDK 21 + ABI 2 + indexer 2, including the anvil end-to-end test); local gas table in `contracts/README.md`; `Deploy.s.sol` verified on local anvil only. No public network broadcast. Step 3.5 needs DR-40, DR-42, DR-51, DR-43, DR-44, Head Dev and Legal sign-off, and the user's authorization; DR-14 (Spill behavior), DR-15, DR-16, DR-21, DR-22 decided on December 11, 2026; the DR-14 registry shape remains a proposal until the mainnet deployment. Step 3.5 preparation on `phase-3-testnet` (December 17, 2026): DR-40 research (section 10.5); `Deploy.s.sol` records the L2 start block and writes `deployments/46630.json` only on a real broadcast (simulations write an ignored `*.dry-run.json`); dry run on 46630 without broadcast; indexer RPC mode with `head` confirmation, JSON-RPC batching, request pacing, and a configurable reorg window; `forge test` 60/60, Vitest 83/83, Playwright `prod-check` 4/4 on a build with indexing enabled. Testnet deployment (December 17, 2026, user-authorized): `deployments/46630.json` from commit `58cfb66`, deployment transaction 4,283,763 gas (0.0000428 ETH), deployed QVault runtime bytecode identical to the local build, factory owner `0x0Ed9…c721`, both contracts verified on Blockscout (AC-42 testnet part). Testnet smoke test (December 17, 2026, user-authorized, public test Q-Key `qkey-a`, dust only): 14 of 14 transactions succeeded (create, deposit, three requests, flag, cancel with the Q-Key, cancel-only cancel, two queued changes cancelled by the Q-Key and by the cancel-only address, `execute` after the Drip, Spill); 2,712,145 gas in total, about 0.000027 ETH, `gasUsedForL1` 0 (AC-37 testnet numbers in `contracts/README.md`); vault balance 0 afterwards and the Backup address received the whole 0.0002 ETH deposit. Spill needs a gas limit from `eth_estimateGas` plus a margin, because gas used plus 30% reverts with `InsufficientGas()` (DR-14). Indexer `run --once` (RPC source, `head` mode, depth 10) caught up to block 166,016,808 in schema `qeep`; the read model shows 8 leaves used, 0 open requests, requests 2 and 3 cancelled (`qkey`, `cancel_addr`), and the `WithdrawExecuted`, `Spilled`, and `SpillAsset` activity. Live app (December 22, 2026, local only, no broadcast): `/app`, `/app/setup`, `/app/restore`, and `/app/v/[chainId]/[vault]/*` built on wagmi 3 (injected plus WalletConnect, DR-68), IndexedDB Q-Key storage with the DR-18 idle lock, the outbox for identical resends, and Testnet copy per DESIGN_SYSTEM.md section 11; `test:e2e:live` 1/1 on anvil (create with backup confirmation, unlock after reload, deposit, request, Q-Key cancel, execute after the Drip, Spill, restore on a second device, queued change cancelled by the cancel-only wallet); Playwright desktop and mobile 45/45 on the Demo build; web Vitest 27/27; SDK 21/21; read-only check of the smoke vault on 46630 from a Testnet build. Added later the same day: root rotation (UF-16), the Add-to-Spill suggestion (UF-20), the Timekeeper duration choice (UF-12), the amount-threshold notification rule (UF-19), and the shared API rate limit (DR-33). AC-19 on testnet (December 22, 2026): request W-01 of vault `0xd4B9ADbA9eeBB7C1C7024341E94c4487d4e20447`, block time 10:05:18 UTC, reached Telegram at 10:05 UTC, once, with a summary and a deep link; the automatic Timekeeper `flag` is recorded as an intent only and is not broadcast. Exit check (December 23, 2026): every exit AC was compared with its evidence. Gaps found and closed: the Content-Security-Policy was specified but never sent (AC-44, now `apps/web/src/config/csp.ts` and `src/proxy.ts`); E2E for a rejected transaction, the wrong network, a dead RPC, a lagging indexer, offline, and secrets in traffic or storage (AC-25, AC-26, AC-31, AC-35, AC-44, `e2e/guards.live.spec.ts`); a reorg on anvil (AC-36, `services/indexer/test/anvil.test.ts`), which showed that the RPC source read a block number cached for up to 4 seconds (fixed); and the WalletConnect QR code hidden behind the wallet picker (fixed, checked by hand because it needs the public relay). Results: `forge test` 60/60, Vitest 127/127, live E2E 10/10 on a production build, Playwright 80/80 on the Demo build including parity 28/28. The end-to-end demo is a Playwright recording of `e2e/live.spec.ts` (`LIVE_VIDEO=1`), not committed |
| P3, step 3.6.2 | Done (December 25, 2026), merged into `main` (`187aead`) | No public broadcast. `forge test` 65/65 and 65/65 with `FOUNDRY_PROFILE=ci`; coverage of `contracts/src` 98.96% lines, 98.46% statements, 95.70% branches, 100% functions; `QVault` bytecode identical to the implementation on 46630; Slither 0.11.6 without a high finding; `fork-rehearsal.sh` passed on a fork of 4663; WETH, USDG, TSLA, NVDA, and SPY pass request, execute, and Spill on a fork; `CreateSafe` simulated against 4663 itself. Results in `contracts/README.md` |
| P3, step 3.6.3 | Done (December 25, 2026), merged into `main` (`d7df793`, `8940e9d`) | No public broadcast. App: network 4663, build check against `deployments/<chainId>.json`, beta gate before the Q-Key, ETH limit before a deposit (AC-40), DR-74, DR-75, mainnet copy. Services: record defaults, `QEEP_ENV_FILE`, one network per database, bot name check. Results: Vitest 138/138, `forge test` 65/65, live E2E 11/11 on anvil, Playwright 80/80 on the Demo build including parity 28/28, lint, typecheck, and claims check clean. A mainnet build without `deployments/4663.json` or with testnet values stops; a mainnet build against a local RPC passes, its CSP names no testnet host, and its API refuses chain 46630. Indexer throughput against 4663 measured read-only (ARCHITECTURE.md section 8). Hosted mainnet services do not exist yet |
| P3, step 3.6.4 | Done (December 29, 2026) on `phase-3-mainnet` | No public broadcast; the mainnet RPC was only read. `pnpm --filter @qeep/web test:e2e:fork` passed on a fork of 4663 with the mainnet build, indexer, Timekeeper, and a temporary database: closed gate, a vault from the allowlisted wallet, the 0.1 ETH test limit, TSLA, NVDA, and USDG, exactly one Telegram message through a stand-in, execute, a Spill while the issuer blocks the Backup address and a second one after the block ends, restore, a refused testnet backup, and the go-live through the Safe. `contracts/script/fork-rehearsal.sh` passed on its own, and `contracts/test/MainnetFork.t.sol` 6/6. Regression: `forge test` 65/65, Vitest 138/138, live E2E 11/11 on anvil, Playwright 80/80 on the Demo build including parity 28/28, lint, typecheck, and claims check clean. Fixed on the way: the Spill confirmation now names the assets that were not sent, and Telegram messages show whole amounts for the known mainnet tokens. The Deposit page explains that QEEP counts tokens and that one Stock Token can stand for more or less than one share. Not covered by the rehearsal: the hosted services, the real Telegram bot, and WalletConnect on 4663 (step 3.6.6) |
| P3, step 3.6.5 | Deployed (December 29, 2026) from commit `ea4327c`; the user ran both broadcasts | Safe `0x1341BDE76d0C0A03Fb66619e2b2f68Db4d87da4a` (2-of-3, v1.4.1, no module, no guard): transaction `0xa77551b233ba77df67c2f202a760faba4c7c98bbb605ff46e0a56e889dafd0c0`, block 148,913,339, 306,134 gas. Factory `0x601285c2CFd0cc12F64ae0A83B0C3225b65c5856` and implementation `0x7ac4CE627A113ea542f2B847378D29adF3C61bcd`: transaction `0x4e20bbb17a9b304be1a99c54213605d97438145888bf5e02c23c28bdeddff811`, block 148,914,739, 4,398,557 gas (0.0000884 ETH). `VerifyDeployment.s.sol` on chain 4663: both bytecodes match the build, the Safe owns the factory, the gate is on and refuses a wallet outside the allowlist, 0.5 ETH per vault until 2027-06-27 00:00 UTC, no default assets. Record in `deployments/4663.json`. Vitest 138/138 and typecheck clean with the record in place. No wallet is allowlisted yet. Source verification followed in step 3.6.6 |
| P3, step 3.6.6 | Done (December 29, 2026); every transaction was sent by the user | Sources of both contracts: creation and runtime match on Sourcify. Hosting: the web app runs on `https://qeeplock.app`, the indexer and the Timekeeper on their host with schema `qeep_mainnet`; API `fresh` with 3 to 8 seconds of lag, chain 46630 refused, webhook without the secret 401, CSP names only the mainnet RPC and WalletConnect, `noindex` on. The Safe allowlisted one wallet, `0x98Bc7F61CCe2117b27795517Abda6710F72D8991` (transaction `0x802e2f88a9f1268f7857abe9c420b07802acec416ee8dcaa0d98e964d4a324af`); the gate stays on. Smoke test in the live app with a private Q-Key and 0.0007 ETH, vault `0x83113BB202bd1a57FDc22A97d4B73b45d44296AE`: create, deposit, request, Q-Key cancel, a second request, `execute` after the 1-hour Drip, and Spill; checked on chain and through the API, vault balance 0 afterwards, 4 of 1,024 keys used (transactions and gas in `contracts/README.md`). Request #1 (11:31:03 UTC) reached Telegram at 11:31 UTC, once. Restore in a second browser found the vault with its settings, and WalletConnect connected on 4663 (both reported by the user). Found and fixed on the way: a webhook secret on the web host that differed from the registered one, the setup card without a wallet (now with its own connect button), and the Add Timekeeper button without space above it (every live screen now has a spacing check) |
| P3, step 3.6.7 | Done (December 29, 2026); the user approved the go-live and sent the transaction | Product QA of the live site: 12 of 12 points. The hosted indexer was 8 to 14 minutes behind the head; with sparse reads near the head it is 3 to 8 seconds behind (ARCHITECTURE.md section 8). Code review of contracts, app, API, and workers: no open critical or high finding; the contracts are unchanged. Hardened: database reconnects, worker failures, log bursts, destination addresses, two dependencies (commit `3c7c8d5`). Tests: live E2E 11/11, Playwright 83/83 on the Demo build including parity, `prod-check` 4/4, Vitest 147/147. Go-live: `setBetaGate(false)` through the Safe, transaction `0x45be8edf7b3bf1199b23acedfd4c987776cf4ae91978d3081cf668aa194c3dbf`, block 149,320,493, 20:36:44 UTC, 72,283 gas. `VerifyDeployment.s.sol`: bytecodes match, gate off, Safe owns the factory; a simulated `createVault` from a wallet outside the allowlist succeeds. `setBetaCap` was not sent again: the active cap (0.5 ETH until 2027-06-27 00:00 UTC) is one day shorter than 180 days |
| P4 | Open | Entry criterion met on December 29, 2026 |

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
