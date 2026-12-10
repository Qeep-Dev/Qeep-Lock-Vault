# CLAUDE.md — QEEP engineering control center

This document is the entry point for every QEEP work session. It covers context recovery, the document index, the source hierarchy, Git rules, phase sequencing, the handoff format, the source conflict register, and the **authoritative decision register**. Other documents reference IDs defined here and must not introduce new decisions without recording them in this register.

Document status: created in Phase 0 (December 10, 2026), branch `phase-0-docs`.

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
forge --version || echo "foundry missing"
```

## 2. Document index

| Document | Contents | Primary readers |
| --- | --- | --- |
| `CLAUDE.md` | Context recovery, source hierarchy, Git, phases P0–P4, handoff, conflicts `CF-xx`, decisions `DR-xx` | All sessions, PM, Head Dev |
| `PRD.md` | Users, roles, assets, MVP boundaries, requirements `REQ-*`, acceptance criteria `AC-xx`, evidence `EV-xx`, traceability matrix | Product, QA, engineering |
| `USER_FLOWS.md` | Route map, flows `UF-xx`, cross-flow states `XS-xx`, prototype vs testnet gaps | FE, QA, product |
| `DESIGN_SYSTEM.md` | Tokens, components, mobile, motion, keyboard, fallbacks, mascot, SEO markup, OG image, environment differences, PWA | FE, design |
| `ARCHITECTURE.md` | Components, canonical data, contracts, SDK, DB, API, indexer, workers, environments, SEO/cache, testing, deployment, audit | Engineering, Ops, auditors |

Sources (must not be modified):

| File | SHA-256 at Phase 0 | Role |
| --- | --- | --- |
| `QEEP — Developer Brief.md` | `8a95459a75a1055de7fb8a236ed43b733af5fe991b5a61b8b4f468ec77b2386a` | Product rules, security, acceptance, milestones |
| `qeep-v2x1.html` | `f56693925f8bda5d59d606cc92a544eed8fdc1e10b9de0318657fc5fcad7c9f7` | Approved visual design and prototype UX |

## 3. Source hierarchy

1. **The brief** wins for product rules, the security model, acceptance criteria, and release requirements (audit, bug bounty, TVL cap, coverage, gas).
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
| P1 | Frontend Foundation & Demo Parity | — (prerequisite for M2) | Monorepo, Next.js, port of the approved UI, `/demo/*`, SEO, baseline PWA |
| P2 | Protocol Core | **M1** | Contracts, WOTS+ verifier, SDK crypto, tests, gas, testnet deployment on 46630 |
| P3 | Testnet Integration | **M2** | Live app on testnet, local Q-Key, indexer, API, Timekeeper bot, demo video |
| P4 | Hardening & Release | **M3** | Internal and external audit, Stock Token fork tests, rehearsal, mainnet beta on 4663 with a cap |

### P0 — Documentation Foundation
- **Entry:** the brief and HTML are in the repository root (met).
- **Exit:** five documents in the root; conflicts and decisions recorded; every `AC-xx` has a check and an `EV-xx`; source hashes unchanged; handoff delivered.

### P1 — Frontend Foundation & Demo Parity
- **Entry:** the user gives the instruction to start (DR-50). DR-10 and DR-11 are decided or their assumptions accepted. Node 22 and pnpm 9 available (verified in P0).
- **Scope:** pnpm workspace per DR-02; `apps/web` Next.js (App Router) with TypeScript; port of the landing page and demo vault from the HTML into components; path routes (`/`, `/how-it-works` skeleton, `/demo/*`, `/app` placeholder); design tokens; self-hosted fonts and Three.js (DR-03); metadata, `robots.txt`, `sitemap.xml`, OG image; PWA manifest; environment badge framework; Playwright tests for demo flows; axe; Lighthouse.
- **Out of scope:** wallet, chain, SDK, DB, contracts.
- **Exit:** AC-27, AC-28 (Demo part), AC-29, AC-32, AC-33, AC-34, AC-35 (manifest and offline shell part), AC-43 pass with evidence; the parity checklist in DESIGN_SYSTEM.md section 13 is green; the production build succeeds.

### P2 — Protocol Core (M1)
- **Entry:** Foundry installed; pre-contract decisions frozen: DR-12, DR-13, DR-14, DR-15, DR-16, DR-19, DR-20 (mechanism shape), DR-21, DR-22. Testnet deployment requires DR-40 and DR-42.
- **Scope:** Foundry `contracts/` (`WotsVerifier`, `QVault`, `QVaultFactory`); unit, fuzz, invariant tests; coverage; gas snapshot; `packages/sdk` (seed, WOTS+, Merkle, message encoder, leaf journal); test vectors shared by the SDK and Solidity; deployment scripts; deployment to chain 46630; gas table in the README.
- **Exit:** AC-01..AC-08, AC-12, AC-13, AC-15..AC-18, AC-20..AC-24, AC-37, AC-38 pass; the contract parts of AC-10, AC-39 (with a mock Stock Token), AC-40 (cap mechanism), and AC-42 (testnet deployment) pass; testnet addresses recorded in `deployments/46630.json`; contracts verified on the explorer (when available, DR-40).

### P3 — Testnet Integration (M2)
- **Entry:** P1 and P2 complete. DR-17, DR-18, DR-23, DR-24, DR-26, DR-27 decided. DR-43 and DR-44 available for hosting and notifications.
- **Scope:** wagmi/viem; encrypted local Q-Key storage, backup and restore; live app `/app/*`; PostgreSQL, migrations, indexer, `/api/v1` API; Timekeeper bot and notifications; deep links; network and transaction states; E2E on anvil and testnet; final `/how-it-works`; demo video material for X.
- **Exit:** AC-09..AC-11, AC-14, AC-19, AC-25, AC-26, AC-28 (Testnet), AC-30, AC-31, AC-35, AC-36, AC-44..AC-46 pass; an end-to-end demo is recorded (video or Playwright recording).

### P4 — Hardening & Release (M3)
- **Entry:** P3 complete; DR-41, DR-45, DR-46, DR-47, DR-49 available; contract specification frozen (commit tagged by the user).
- **Scope:** internal audit (checklist, static analysis, manual review); mainnet Stock Token fork tests; external audit; fixes and re-review; bug bounty; mainnet deployment rehearsal on a fork, then a dry run; mainnet beta on 4663 with a cap; closeout.
- **Exit:** AC-39..AC-42 pass; audit report with no open critical/high findings; human sign-off recorded (section 8).

### Recommended sequence and schedule trade-off

The brief targets M1 in week 1 and M2 in week 2. A strictly frontend-first sequence (finish P1, then start P2) delays M1 by the length of P1. P1 is estimated at 3–4 working days, which pushes M1 into week 2 and the M2 testnet demo into week 3.

**Recommendation (DR-10):** run P1 and P2 as two parallel tracks. They are independent: P1 does not touch the chain and P2 does not touch the UI. P3 starts only after both are complete. This keeps M1 achievable in week 1 if the pre-contract decisions are frozen at the start of P2 and Foundry is installed. Parallel tracks require two sessions or two engineers, and the user remains the only one who commits, so each track uses its own branch (`phase-1-frontend`, `phase-2-protocol`).

Rough estimates (not commitments): P1 3–4 working days, P2 5 working days, P3 5–7 working days, P4 depends on the auditor's schedule (DR-45).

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
| Start P1 | Toolchain available | Product Owner approves the P0 documents (DR-50) |
| Public testnet deployment | P2 ACs pass | Head Dev approves the deployment; Legal approves public testnet copy (DR-47) |
| Demo announcement (X video) | P3 ACs pass | Product Owner and Legal |
| Audit freeze | Contract specification stable, coverage met | Head Dev |
| Mainnet beta | P4 ACs pass, audit complete | Product Owner, Head Dev, Legal, Finance (cap and bounty) |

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
| CF-15 | The chain configuration in the brief cites third-party sources, not official documentation | Brief "Robinhood Chain configuration" label (`QEEP — Developer Brief.md`, section 4, line 97) | Risk of wrong parameters at deployment | DR-40 |
| CF-16 | The HTML cannot change the cancel-only address or the default Drip; the brief is silent | HTML Security | Recovery capability if the cancel-only key leaks | DR-22, DR-63 |

## 10. Decision register (`DR-xx`)

Categories: **A** resolvable from evidence; **B** recommendation available, needs approval; **C** needs human input; **D** deferred, not blocking.
Statuses: *Decided*, *Assumed* (in use until decided, reversible), *Open*, *Deferred*.
Owners are proposed roles: Product Owner, PM, Head Dev, Lead Engineer, Legal, Ops, Finance.

### 10.1 Category A — resolved from evidence

| ID | Decision | Evidence | Status | Independent work |
| --- | --- | --- | --- | --- |
| DR-01 | The product name is QEEP in all copy, code, and documents. "QLEPSYDRA" is not used. | Brief title, tagline, the entire HTML | Decided | All |
| DR-02 | pnpm workspace monorepo: `apps/web`, `packages/sdk`, `contracts` (Foundry), `services/indexer`, `services/timekeeper`. | pnpm 9.15.9 and Node 22.11.0 installed; the brief separates contracts, SDK, web app, bot | Decided | P1 scaffold |
| DR-03 | Fonts (Bricolage Grotesque, DM Sans) and Three.js are installed from npm and self-hosted, not loaded from a CDN. The Three.js version follows the prototype (0.164.1) unless there is a reason to upgrade. | The HTML loads from jsDelivr/unpkg; CSP and offline PWA need local assets | Decided | P1 |
| DR-04 | Values used for signing (nonce, leaf bitmap, active root, default Drip, epoch) are always read directly from the chain immediately before signing, never from the indexer. | Brief: key reuse is the number one risk; the read model can lag | Decided | P3 |
| DR-05 | The SDK uses a write-ahead journal: a leaf is marked "reserved" before broadcast; retries resend the identical signed payload; a reserved leaf is never used for another message. | Brief "No key reuse" rule (`QEEP — Developer Brief.md`, section 5, line 114) | Decided | P2 SDK |
| DR-06 | Q-Key restore syncs the leaf bitmap from the chain, then selects the next leaf above `max(onchainUsed, journalUsed) + 16`. | Brief: the SDK stores local state plus an encrypted backup; backups can be stale | Decided | P2 SDK, P3 |
| DR-07 | Spill cancels all active requests (`pending` and `ready`) by incrementing the vault `epoch`; `execute` rejects requests with an old epoch. | HTML `spill()` closes open withdrawals (CF-05) | Decided | P2 |
| DR-08 | Two distinct terms: **Backup address** (Spill destination, on-chain) and **Q-Key backup** (encrypted file containing the seed and leaf state, off-chain). The UI must not shorten either to just "backup" where that would be ambiguous. | The HTML uses "Backup address"; the brief says "encrypted backup" (`QEEP — Developer Brief.md`, section 5, line 114) | Decided | P1 copy, P3 |

### 10.2 Category B — recommendation available

**DR-10 — P1 and P2 sequencing**
- Recommendation: run P1 and P2 in parallel on separate branches; P3 follows both.
- Alternatives: (a) sequential P1→P2: one track, easier to manage, M1 slips by about 3–4 working days; (b) P2 first: M1 on time, but the production landing page and SEO are delayed.
- Owner: PM with Head Dev. Dependency: capacity for two sessions/engineers. Latest decision point: before P1 starts.
- Reversible assumption: parallel. If only one track is available, run P2 first when the M1 target matters more than the landing page.
- Status: Assumed. Independent work: P1 can start regardless of the outcome.

**DR-11 — CTA targets and demo routes**
- Recommendation: "Launch App" opens `/app` in the Testnet and Mainnet environments and `/demo/overview` in the Demo environment. "Try the withdrawal demo" keeps running the Drip demo on the landing page. "Open the demo vault" and the footer "Demo vault" links open `/demo/*`.
- Alternative: Launch App always goes to the demo until mainnet (safer against confusion, but the testnet cannot be demoed from the landing page).
- Owner: Product Owner. Latest decision point: end of P1. Reversible assumption: the recommendation is used and controlled through environment configuration.
- Status: Assumed. Independent work: the component port is unaffected.

**DR-12 — Drip range**
- Recommendation: the contract accepts a continuous Drip. `MIN_DRIP = 1 hour`, `MAX_DELAY = 7 days`. Vault default Drip in `[MIN_DRIP, MAX_DELAY]`. Per-request delay in `[defaultDrip, MAX_DELAY]`. The UI keeps showing the prototype's 4 presets.
- Alternatives: the contract accepts only 4 enum values (simpler to audit, inflexible); no upper bound (risk of funds locked for a long time through input mistakes).
- Owner: Head Dev. Latest decision point: start of P2. Assumption: the recommendation.
- Status: Assumed. Independent work: SDK, verifier.

**DR-13 — Timekeeper limits**
- Recommendation: max 3 Timekeepers per vault. Each request can be extended **once** in total (by any Timekeeper) with `extension ≤ TK_MAX_EXT = 8 hours`, only while `pending`. This satisfies "limited per request and in total".
- Alternatives: each Timekeeper once per request (up to 24 hours total, larger griefing); a total limit per period (requires extra state).
- Owner: Product Owner (values), Head Dev (mechanism). Latest decision point: start of P2. Assumption: the recommendation (matches the HTML).
- Status: Assumed.

**DR-14 — Asset registry for Spill**
- Recommendation: each vault keeps its own asset list (max `MAX_ASSETS = 16`, ETH always included). The initial list comes from the factory default at deployment. Adding an asset: a Q-Key action that takes effect immediately (it increases protection). Removing an asset: through `MAX_DELAY`. Spill iterates the list, uses `try/catch` per asset with a per-transfer gas limit, and emits a per-asset result. Assets outside the list can still be withdrawn through a regular request.
- Alternatives: a global factory allowlist (an admin could affect Spill for every vault); a permissionless registry (griefing with malicious tokens).
- Owner: Head Dev. Latest decision point: start of P2, mandatory before the audit. Assumption: the recommendation.
- Status: Assumed.

**DR-15 — WOTS+ variant and message format**
- Recommendation: WOTS+ `n = 32`, `w = 16`, `len = 67` (64 + 3 checksum) over keccak256, with a SPHINCS+-style tweakable hash: `F(pubSeed, adrs, x) = keccak256(pubSeed ‖ adrs ‖ x)`. Leaf = `keccak256(pubSeed ‖ leafAdrs ‖ pk_0 ‖ … ‖ pk_66)`. Merkle node = `keccak256(pubSeed ‖ nodeAdrs ‖ left ‖ right)`. `pubSeed` is stored in the vault together with the root. Message digest = `keccak256(abi.encode(DOMAIN_TAG, chainId, vault, nonce, requestEpoch, keyEpoch, actionType, asset, to, amount, delay, ref, keccak256(data), validUntil))` (details in ARCHITECTURE.md section 4.5). Signatures expire after `validUntil`.
- Alternatives: classic WOTS without tweaks (cheaper gas, weaker multi-target security); an L-tree leaf hash (more hashing).
- Owner: Head Dev, verified by the auditor. Latest decision point: start of P2, frozen before the audit. Assumption: the recommendation. Status: Assumed.

**DR-16 — Reserved leaves and warnings**
- Recommendation: the last 8 leaves (`RESERVED_LEAVES = 8`) can only be used for Spill, root changes, and cancel. The UI warns when ≤ 64 keys remain and suggests rotation.
- Alternative: no reserve (risk of being locked out of Spill when keys run out).
- Owner: Head Dev. Latest decision point: start of P2. Status: Assumed.

**DR-17 — Single active signing device**
- Recommendation: the MVP supports one active signing device per Q-Key. Restoring on a new device is a "device move": the old device must be treated as inactive. The UI shows a warning and applies DR-06.
- Alternative: per-device leaf range partitions (more complex, supports multiple devices).
- Owner: Product Owner. Latest decision point: start of P3. Status: Assumed.

**DR-18 — Q-Key encryption on device and in the backup file**
- Recommendation: the seed and leaf state are encrypted with a key derived from the passphrase via Argon2id (WASM, parameters ≥ 64 MiB, t=3) and AES-256-GCM (WebCrypto), stored in IndexedDB. Unlock per tab session; the in-memory key is wiped when the tab closes or after 15 minutes idle. The Q-Key backup file is versioned JSON containing the ciphertext and KDF parameters.
- Alternative: PBKDF2-SHA256 with 600k iterations via WebCrypto (no WASM, weaker against GPUs).
- Owner: Head Dev. Latest decision point: start of P3. Status: Assumed.

**DR-19 — Admin and upgradeability**
- Recommendation: vaults and the implementation are not upgradeable. No admin role over vault funds or vault parameters. The factory has an owner (multisig) that only controls the beta gate (DR-20) and the default asset list for new vaults. The factory owner cannot affect existing vaults.
- Alternative: upgradeable proxies (bugs can be fixed, but this creates an ECDSA key with power over vaults, contradicting the USP).
- Owner: Head Dev, Product Owner. Latest decision point: start of P2. Status: Assumed.

**DR-20 — Beta TVL cap enforcement**
- Recommendation: (1) the factory has a beta gate: creating a mainnet vault requires the creator address to be on an allowlist or an operator-signed invite code; (2) a per-vault ETH cap is enforced in `receive()`; (3) ERC-20 and Stock Token caps are policy: the UI refuses deposits above the cap and the indexer raises alerts, because incoming ERC-20 transfers cannot be blocked and the MVP has no price oracle; (4) caps are announced as per-asset limits in token units. Cap values are in DR-46.
- Alternatives: a price oracle for value caps (adds dependencies and audit surface); no on-chain cap at all (violates the brief).
- Owner: Product Owner, Head Dev. Latest decision point: before the audit freeze (P4 entry). The mechanism is used as an assumption in P2. Status: Assumed.

**DR-21 — Applying sensitive changes**
- Recommendation: changes (backup address, root, add/remove Timekeeper, cancel-only address, asset removal) are queued with the Q-Key and take effect lazily: read functions and actions use the new value once `block.timestamp ≥ effectiveAt`. No "apply" transaction is needed. At most one pending change per kind.
- Alternative: an explicit `applyChange` function callable by anyone (clearer events, needs an extra transaction).
- Owner: Head Dev. Latest decision point: start of P2. Status: Assumed.

**DR-22 — Cancelling pending changes and replacing the cancel-only address**
- Recommendation: a pending change can be cancelled with the Q-Key or by the cancel-only address before it takes effect. The cancel-only address can be replaced through `MAX_DELAY`.
- Alternative: only the Q-Key can cancel (the cancel-only address is useless if the Q-Key is stolen and the thief replaces the Backup address).
- Owner: Product Owner, Head Dev. Latest decision point: start of P2. Status: Assumed.

**DR-23 — API and worker placement**
- Recommendation: the read API lives in Next.js route handlers (`/api/v1/*`). The indexer, Timekeeper bot, and notifier run as separate Node processes sharing `services/*` packages.
- Alternative: a single separate API service (more infrastructure).
- Owner: Head Dev. Latest decision point: start of P3. Status: Assumed.

**DR-24 — ORM and migrations**
- Recommendation: Drizzle ORM + drizzle-kit, versioned SQL migrations in the repository, run explicitly (not automatically at startup).
- Alternatives: Prisma (complete tooling, heavier runtime); raw SQL + node-pg-migrate.
- Owner: Head Dev. Latest decision point: start of P3. Status: Assumed.

**DR-25 — "How it works" page**
- Recommendation: an indexable `/how-it-works` route covering the steps Setup → Deposit → Request → Drip → Cancel/Execute → Spill, the roles matrix, and honest claims. Skeleton in P1, final content in P3.
- Alternative: only the `#drip`/`#flow` sections on the landing page (does not explicitly meet the brief's deliverable).
- Owner: Product Owner (copy), Lead Engineer (implementation). Latest decision point: end of P1. Status: Assumed.

**DR-26 — Notification channel**
- Recommendation: Telegram first (simple bot, opt-in via a `start` deep link), email later.
- Alternative: email first (requires a provider and domain reputation).
- Owner: PM. Dependency: DR-44. Latest decision point: start of P3. Status: Assumed.

**DR-27 — Indexer confirmation**
- Recommendation: the indexer processes blocks up to the `safe` tag (fallback: `latest − 20` blocks when the tag is unsupported), keeps the last 256 block hashes for reorg detection, and shows `latest` events as "unconfirmed" in the UI.
- Alternatives: `finalized` only (too slow for Timekeeper notifications); `latest` only (reorg-prone).
- Owner: Head Dev. Dependency: DR-40 (chain finality behavior). Latest decision point: start of P3. Status: Assumed.

### 10.3 Category C — needs human input

| ID | Exactly what is needed | Owner | Affected step | Status | Independent work |
| --- | --- | --- | --- | --- | --- |
| DR-40 | Confirmation from official Robinhood Chain documentation: chain IDs 46630/4663, official RPC URLs, explorer and verification API, testnet faucet, finality behavior (`safe`/`finalized`), calldata size limits. | Head Dev | P2 testnet deployment, P3 indexer, P4 mainnet | Open | P1, P2 code and local tests on anvil |
| DR-41 | Stock Token contract addresses on testnet and mainnet, the token standard, and the issuer's transfer restriction rules (recipient allowlist, trading hours, pause). | Product Owner | P2 fixtures, P4 fork tests (AC-39) | Open | Tests with a mock token that mimics the restrictions |
| DR-42 | Provisioning action: Head Dev prepares the testnet deployer as a local Foundry keystore on the deployment machine and funds it from the faucet. No key is shared in chat or documents. | Head Dev | P2 testnet deployment | Open | Deployment to local anvil |
| DR-43 | Hosting choice and monthly budget for the web app, workers, and PostgreSQL per environment (Testnet, Mainnet). | PM, Finance | P3 deployment, P4 | Open | Local development |
| DR-44 | Provisioning of the Telegram bot (token stored in the hosting secret manager) and, if used, an email provider with a sending domain. | PM, Ops | P3 notifications (AC-19, AC-45) | Open | Notifier with a local log transport |
| DR-45 | External audit vendor, schedule, and approved budget; bug bounty platform and budget. | Product Owner, Finance | P4 | Open | Internal audit |
| DR-46 | Beta cap values per asset (ETH, each ERC-20, each Stock Token) and the gating policy (allowlist or invite). | Product Owner, Finance | P2 constants (provisional defaults), P4 freeze | Open | Mechanism with placeholder values |
| DR-47 | Legal review of claims, disclaimers, terms of use, the notification privacy policy, and the "Built on Robinhood Chain" copy. | Legal | P3 public testnet, P4 mainnet, demo video | Open | All technical work |
| DR-48 | Production domain and the official X account URL for the `SOCIAL.x` footer slot. | Product Owner | P1 final metadata (placeholder allowed), P3 | Open | Metadata with placeholders |
| DR-49 | Mainnet signers: hardware wallet or multisig for the deployer and the factory owner, plus the list of signers. | Head Dev, Product Owner | P4 rehearsal and deployment | Open | Rehearsal on a fork |
| DR-50 | Product Owner sign-off on the five P0 documents and on decisions DR-10 and DR-11, plus the instruction to start P1. | Product Owner | P1 start | Open | — |

### 10.4 Category D — deferred

| ID | Topic | Why it can wait | Revisit trigger | Status |
| --- | --- | --- | --- | --- |
| DR-60 | Optional relayer | The brief calls it optional; testnet users can pay gas from an EOA | After M2, or when EOA gas becomes an obstacle for the demo | Deferred |
| DR-61 | QEEP project token and the copy "QEEP is not a token" | Tokens are outside the MVP; the Mainnet Pre-Token configuration contains no token address | Official token launch decision | Deferred |
| DR-62 | Expiry of `ready` requests that are never executed; cancel after the Drip ends | The brief and HTML only allow cancel during the Drip; Spill remains available | Audit findings or beta feedback | Deferred |
| DR-63 | Changing the default Drip | Not present in the HTML or the brief | Beta user requests | Deferred |
| DR-64 | UI internationalization | The approved copy is English | New market plans | Deferred |
| DR-65 | Landing page analytics | Not needed for M1–M3; adds privacy burden | Before a marketing campaign | Deferred |
| DR-66 | Q-Key recovery without a backup (social recovery) | MVP: losing the Q-Key without a backup means funds cannot be moved; mitigation: mandatory Q-Key backup confirmation during setup | Post-beta | Deferred |

## 11. Phase status

| Phase | Status | Notes |
| --- | --- | --- |
| P0 | Complete, awaiting sign-off | Five documents created on branch `phase-0-docs` |
| P1 | Technically ready, awaiting DR-50 | Node 22.11.0, pnpm 9.15.9 available |
| P2 | Partially blocked | Foundry not installed; pre-contract decisions are Assumed; deployment needs DR-40, DR-42 |
| P3 | Not started | Needs P1, P2 |
| P4 | Not started | Needs P3, DR-45..DR-49 |

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
