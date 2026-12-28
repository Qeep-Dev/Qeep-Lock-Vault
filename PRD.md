# PRD — QEEP MVP

Product Requirements Document for QEEP, an asset vault with hash-based authorization and a transfer delay on Robinhood Chain. Sources: `QEEP — Developer Brief.md` (product rules) and `qeep-v2x1.html` (approved UX). Referenced decisions (`DR-xx`) and conflicts (`CF-xx`) are in CLAUDE.md.

Tagline: *Qeep it. Even from quantum.*

---

## 1. Problem

Today's EVM wallets have two weaknesses:

1. **Today:** a single leaked ECDSA key (drainers, phishing, malware, AI bots) is enough to drain funds within one block. Transfers are final immediately; there is no cancel button.
2. **Later:** large-scale quantum computers could forge ECDSA signatures. Long-term holdings (tokenized stocks, savings) are the most exposed.

QEEP addresses both: vault authorization only through one-time hash-based signatures (Q-Key), and every withdrawal waits through a cancellable delay (Drip).

## 2. Users

| Segment | Need | Prototype copy |
| --- | --- | --- |
| Long-term holders of Stock Tokens and crypto on Robinhood Chain | Protection that lasts for years | "Long-term holders" |
| Small treasuries (DAOs, teams, funds) | An extra security layer without multisig overhead | "Small treasuries" |
| Users who have been hit by, or fear, a drainer | Time to cancel | "Anyone who has met a drainer" |

Primary target: retail users and tokenized stock holders.

## 3. Roles and authorization boundaries

| Role | Identity | Request | Cancel | Extend delay | Execute | Spill | Change settings |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Owner with Q-Key** | Q-Key seed on the device; one-time WOTS+ signatures | Yes | Yes, during the Drip | No | No (allowed as "Anyone") | Yes, only to the Backup address | Yes, effective after the maximum delay |
| **Cancel-only address** | Separate EOA, optional | No | Yes, during the Drip; also pending changes (DR-22) | No | No (allowed as "Anyone") | No | No |
| **Timekeeper** | EOA chosen by the owner, max 3 | No | No | Yes, once per request, ≤ 8 hours (DR-13) | No (allowed as "Anyone") | No | No |
| **Anyone** | Any address: relayer, bot, owner | No | No | No | Yes, after the Drip, details fixed | No | No |
| **Regular wallet key** | EOA paying gas or creating the vault | No | No | No | Only as "Anyone" | No | No |
| **QEEP operator (factory owner)** | Operator multisig | No | No | No | Only as "Anyone" | No | No; only the beta gate and the default asset list for new vaults (DR-19) |

This matrix matches the "Who can do what." table on the landing page, plus the Operator row, which is not shown on the landing page. Anyone may deposit assets (a deposit is an ordinary transfer).

## 4. Assets, infrastructure addresses, and the project token

These three categories must always be kept distinct in the UI, code, and documentation.

**4.1 Supported deposited assets**

| Class | Demo example | Notes |
| --- | --- | --- |
| ETH (native) | `ETH`, "Native asset" | Beta cap enforced on-chain (DR-20) |
| ERC-20 | `EXM`, "Example ERC-20" | SafeERC20; supports fee-on-transfer tokens |
| Stock Token | `ACME`, "Fictional Stock Token" | May have issuer transfer restrictions (DR-41); tested through a mainnet fork |

The assets covered by Spill are the assets in the vault registry (DR-14). Other assets can still be withdrawn through a regular request.

**4.2 Vault infrastructure addresses** — neither assets nor tokens:
`QVaultFactory`, the `QVault` implementation, each user's vault address, the Backup address, the cancel-only address, Timekeeper addresses, and the optional relayer address.

**4.3 Future QEEP project token** — **outside the MVP.** No token contract address (CA) appears in any configuration, there are no protocol fees, and the copy "QEEP is not a token, a yield product, or an investment." stays valid until DR-61 is decided. Vaults do not treat a QEEP token specially; if one ever exists, it is just an ordinary ERC-20.

## 5. MVP features

1. **Per-user vault.** Created through `QVaultFactory` as an EIP-1167 minimal proxy with the Q-Key Merkle root, Backup address, default Drip, Timekeeper list, and an optional cancel-only address. Holds ETH, ERC-20 tokens, and Stock Tokens.
2. **Local Q-Key.** The seed is generated on the user's device and never leaves it unencrypted. The seed derives 1,024 one-time WOTS+ keys and a Merkle tree of height 10; the vault stores only the root. Every Q-Key action uses one never-used leaf. Leaf state is stored locally and in the encrypted Q-Key backup.
3. **Drip.** A per-withdrawal delay of at least the vault's default Drip and at most 7 days (DR-12). A request can be cancelled during the Drip.
4. **Timekeeper.** A watcher chosen by the owner. It can extend a request once within a limit; it cannot move funds, change the destination, or cancel.
5. **Cancel-only address.** A separate key that can only cancel.
6. **Public execution.** After the Drip ends, anyone can call `execute`. The asset, amount, and destination stay exactly as signed.
7. **Emergency Spill.** One Q-Key authorization moves every registered asset to the pre-set Backup address and closes all open withdrawals.
8. **Sensitive changes through the maximum delay.** Changing the Backup address, changing the Q-Key root, adding/removing Timekeepers, replacing the cancel-only address, and removing an asset from the registry. Each waits 7 days.
9. **Web app** with a public landing page, a fictional demo vault, and the live app.
10. **Reference Timekeeper bot** that watches requests, sends notifications, and can call `flag`.

## 6. MVP boundaries

**Included:** the features in section 5; testnet 46630, then a capped mainnet beta on 4663; a "how it works" page; technical documentation; a gas table; a demo video for X (deferred until after the mainnet launch, DR-71).

**Outside the MVP:** the QEEP token, protocol fees, a Timekeeper marketplace, NFT support, a production relayer (DR-60), social recovery (DR-66), multiple signing devices (DR-17), price oracles, i18n (DR-64), native apps.

## 7. Requirements and acceptance criteria

Format: `REQ-<AREA>-nn` with one or more `AC-nn`. Every AC must be testable; its evidence is the `EV-nn` with the same number (section 9).

### 7.1 Vault and factory (VLT)

**REQ-VLT-01 — Vault creation.** The factory deploys a per-user vault as an EIP-1167 clone.
- **AC-01:** `createVault(root, pubSeed, backup, cancelAddr, defaultDrip, timekeepers)` creates a clone, initializes every parameter, and emits `VaultCreated` with the full parameters. Calling `initialize` a second time always reverts.
- **AC-02:** Invalid parameters always revert: zero Backup address; `defaultDrip` outside `[1 hour, 7 days]`; more than 3 Timekeepers; duplicate or zero Timekeepers; cancel-only equal to the Backup address; zero root. On the mainnet beta, a creator outside the beta gate reverts (DR-20).

**REQ-VLT-02 — Deposit.**
- **AC-03:** ETH sent to the vault is accepted and emits `EthReceived`; ERC-20/Stock Token transfers are reflected in `balanceOf(vault)`. Deposits need no Q-Key. On the mainnet beta, ETH above the cap reverts.

**REQ-VLT-03 — ECDSA keys have no authority.**
- **AC-04:** Every function that moves funds or changes configuration, other than `execute` after the Drip, `flag` by a Timekeeper, and cancel by the cancel-only address, reverts without a valid WOTS+ signature, including when called by the EOA that created the vault. *(Brief criterion #1)*

### 7.2 Q-Key (QK)

**REQ-QK-01 — Key generation on the device.**
- **AC-05:** The SDK deterministically derives 1,024 WOTS+ keys, a Merkle tree of height 10, and the root from the seed; results match shared test vectors that the contract also verifies. The SDK API has no function that returns the seed in plaintext outside the storage module.

**REQ-QK-02 — On-chain verification.**
- **AC-06:** A valid signature and Merkle proof are accepted. Flipping one bit in the signature, proof, leaf index, or message content is always rejected (fuzz).

**REQ-QK-03 — No leaf reuse.**
- **AC-07:** A used leaf index is always rejected, for every action (request, cancel, Spill, change). The leaf bitmap only grows. *(Brief criterion #2)*

**REQ-QK-04 — Domain separation.**
- **AC-08:** The signed message contains the chainId, vault address, nonce, epoch, action type, asset, destination, amount, delay, reference, data, and `validUntil` (DR-15). Signatures for another chain, another vault, an old nonce, an old epoch, another action, or after `validUntil` are always rejected.

**REQ-QK-05 — Q-Key backup and restore.**
- **AC-09:** Setup cannot deploy a vault until the user downloads the encrypted Q-Key backup and passes a confirmation check (re-entering the passphrase and selecting the file). Restoring with the correct passphrase yields the same root. A wrong passphrase shows an error without leaking content. Restoring from a stale backup syncs the on-chain bitmap and never selects an already-used leaf (DR-06).

**REQ-QK-06 — Key exhaustion and rotation.**
- **AC-10:** The UI warns when ≤ 64 keys remain. The last 8 leaves are only accepted for Spill, root changes, and cancel (DR-16). Root rotation takes effect after the maximum delay; afterwards, leaves from the old root are rejected and the new root has 1,024 fresh leaves.

**REQ-QK-07 — Journal and retry.**
- **AC-11:** The SDK marks a leaf "reserved" before broadcast. A retry after a network failure or wallet rejection resends the identical payload. Two concurrent signing attempts on one device never produce two different messages on the same leaf (DR-05, DR-17).

### 7.3 Drip (DRP)

**REQ-DRP-01 — Request delay.**
- **AC-12:** `requestWithdraw` with a delay below the vault's default Drip or above 7 days reverts. An accepted request stores `executeAfter = block.timestamp + delay` and emits `WithdrawRequested`.

**REQ-DRP-02 — No execution before the Drip ends.**
- **AC-13:** `execute` at `block.timestamp = executeAfter − 1` reverts; at `executeAfter` it succeeds (boundary test). *(Brief criterion #3, part 1)*

**REQ-DRP-03 — Time display from the chain.**
- **AC-14:** The countdown is computed from the on-chain `executeAfter` and the latest block time. After a reload or reopening the app, status and remaining time match the state before the reload (within one block interval).

### 7.4 Cancel (CAN)

**REQ-CAN-01 — Cancel with the Q-Key.**
- **AC-15:** While `block.timestamp < executeAfter`, cancelling with a Q-Key signature closes the request as `cancelled` and the funds stay in the vault. Cancelling at or after `executeAfter` reverts (DR-62). *(Brief criterion #3, part 2)*

**REQ-CAN-02 — Cancel-only address.** *Decided (DR-22, December 11, 2026): the cancel-only address cancels pending requests and pending changes of every kind except a pending replacement of itself (`CANCEL_ADDR`).*
- **AC-16:** The cancel-only address can cancel `pending` requests and pending changes. It cannot request, execute (except as Anyone), flag, Spill, or change configuration. Any other address calling the cancel-by-address functions always reverts.

### 7.5 Timekeeper (TK)

**REQ-TK-01 — Bounded extension.**
- **AC-17:** An active Timekeeper can call `flag(requestId, extension)` with `extension ≤ 8 hours` while the request is `pending`; `executeAfter` increases by exactly `extension`. A second flag on the same request, a flag by a non-Timekeeper, a flag after `executeAfter`, or an extension above the limit always reverts. A Timekeeper cannot move funds, change the destination, or cancel. *(Brief criterion #4)*

**REQ-TK-02 — Timekeeper list changes.**
- **AC-18:** Adding or removing a Timekeeper requires the Q-Key and takes effect after the maximum delay. While the removal is pending, the Timekeeper being removed can still flag. Active Timekeepers plus pending additions never exceed 3.

**REQ-TK-03 — Reference Timekeeper bot.**
- **AC-19:** For every confirmed `WithdrawRequested` on a subscribed vault, the bot sends exactly one notification per subscription within 2 minutes, containing a summary and a deep link to the request. The bot calls `flag` only when the configured rules match (new destination or amount above a threshold) and the bot address is a Timekeeper of that vault. On chain 46630, "confirmed" means included by the sequencer and at least 10 blocks deep (DR-27); events not yet covered by the `safe` tag are labelled unconfirmed in the UI.

### 7.6 Execute (EXE)

**REQ-EXE-01 — Public execution.**
- **AC-20:** After `executeAfter`, any address can `execute`. Funds go to the signed `to` with the signed `amount`. ETH, ERC-20, and fee-on-transfer tokens are handled (the event records the amount that actually left). Reentrancy is blocked. An insufficient balance makes `execute` revert and the request stays `ready`. A request closed by Spill (old epoch) reverts.

### 7.7 Spill (SPL)

**REQ-SPL-01 — Spill all registered assets.** *Decided (DR-14, December 11, 2026): a failing asset is skipped and recorded with `SpillAsset(asset, amount, false)`; Spill does not cancel pending configuration changes.*
- **AC-21:** After Spill, the full balance of every asset in the vault registry has moved to the Backup address, or a per-asset event records its failure; one failing token does not block the others. All `pending` and `ready` requests are closed. *(Brief criterion #5)*

**REQ-SPL-02 — Fixed Spill destination.**
- **AC-22:** `spill` takes no destination parameter. The destination is always the Backup address in effect at that moment; while a Backup address change is pending, Spill uses the old address.

### 7.8 Sensitive changes (CHG)

**REQ-CHG-01 — Maximum delay.** *Decided (DR-21, DR-22, December 11, 2026): changes are effective exactly at `effectiveAt` without a transaction; `ChangeApplied` is emitted on the next vault transaction or `applyDueChanges()`. The cancel-only address cannot cancel a pending `CANCEL_ADDR` change.*
- **AC-23:** Changes to the Backup address, root, Timekeepers, cancel-only address, and asset removals take effect exactly at `effectiveAt = queuedAt + 7 days`, never earlier. At most one pending change per kind. A pending change can be cancelled with the Q-Key or the cancel-only address before it takes effect (DR-21, DR-22).

### 7.9 Asset registry (AST)

**REQ-AST-01 — Spill asset list.** *Registry shape and limits are a proposal until the mainnet deployment (DR-14).*
- **AC-24:** A new vault inherits the factory's default asset list. The owner can add assets with the Q-Key (effective immediately) up to 16 assets. Removing an asset goes through the maximum delay. Spill only iterates assets in the list (DR-14).

### 7.10 Network and transactions (NET)

**REQ-NET-01 — Network handling.**
- **AC-25:** When the wallet is connected to the wrong chain, all write actions are disabled and the UI shows a switch-network prompt. When the RPC fails, the UI shows an error state and does not allow signing with stale data.

**REQ-NET-02 — Transaction lifecycle.**
- **AC-26:** Every transaction shows the stages Q-Key signing, waiting for the wallet, submitted (with hash and explorer link), confirmed, or failed. A wallet rejection returns the user to review with an option to resend the same payload without using a new leaf.

### 7.11 Frontend (FE)

**REQ-FE-01 — Parity with the approved UI.**
- **AC-27:** Screenshots of the landing page and `/demo/*` at widths 390, 768, 1280, and 1440 px match the prototype within the agreed visual threshold (DR-52: at most 1% differing pixels per page and viewport, never averaged; CTAs, navigation, form controls, and timer layout match within 2 px; a missing reference is reported as skipped, not passed). Every prototype demo interaction works in `/demo/*` with the same results and copy.

**REQ-FE-02 — Environment differences.**
- **AC-28:** Demo shows the "Simulation" label and a fictional-data notice; Testnet shows a testnet banner; the Mainnet beta shows a beta banner with the cap. Roadmap and footer copy match the environment (DESIGN_SYSTEM.md section 11).

**REQ-FE-03 — Accessibility.**
- **AC-29:** axe finds no serious or critical violations. Text contrast meets WCAG AA (4.5:1 for normal text, 3:1 for large-scale text), including scroll-revealed text in its unlit state (DR-53). Every flow can be completed with the keyboard. With `prefers-reduced-motion`, there is no pinning, zooming, or looping animation.

**REQ-FE-04 — Role-based views.**
- **AC-30:** A wallet connected as a Timekeeper only sees the extend action; as cancel-only, only cancel; other addresses only see execute when `ready`. Q-Key actions are only enabled when this vault's Q-Key is on the device and unlocked.

**REQ-FE-05 — Lagging read model.**
- **AC-31:** When the indexer lags more than 30 seconds behind the head, the UI shows a sync banner and the data time. Signing preflight always reads the chain directly (DR-04).

### 7.12 SEO (SEO)

**REQ-SEO-01 — Indexable landing page.**
- **AC-32:** `/` has a title, meta description, canonical URL, Open Graph and X card with a 1200×630 image, exactly one `h1`, and a heading hierarchy without skipped levels.
- **AC-33:** `/app/*` and `/demo/*` use `noindex` and are excluded from the sitemap. `robots.txt` and `sitemap.xml` are available. Non-production environments use a global `noindex`.
- **AC-34:** The landing page's primary content (headline, lede, CTAs, all section text, FAQ) is present in the server HTML without JavaScript and without WebGL. Lighthouse SEO ≥ 95.

**REQ-SEO-02 — "How it works" page.**
- **AC-46:** `/how-it-works` is indexable, explains Setup, Deposit, Request, Drip, Cancel or Execute, and Spill, includes the roles matrix, and uses only permitted claims.

### 7.13 PWA (PWA)

**REQ-PWA-01 — PWA-ready and safe offline.**
- **AC-35:** The manifest is valid and the app is installable. *(P1 closes the manifest and offline-shell part; the vault-data part closes in P3.)* Offline, the shell shows an "Offline" status, all signing actions are disabled, and data is marked stale. The service worker never caches vault API responses, signing data, or key material.

### 7.14 Operations and release (OPS)

**REQ-OPS-01 — Reliable indexer.**
- **AC-36:** A reorg simulation on anvil produces the same read model as a rebuild from scratch. A restart resumes from the checkpoint without duplicate events.

**REQ-OPS-02 — Gas benchmarks.**
- **AC-37:** Gas cost per action (createVault, requestWithdraw, Q-Key cancel, address cancel, flag, execute ETH/ERC-20, spill with 1/4/16 assets, queueChange, addAsset) is recorded in the README from `forge snapshot`, including a note on L1 data cost. *(Brief criterion #6)*

**REQ-OPS-03 — Coverage and invariants.**
- **AC-38:** `forge coverage` for `contracts/src` is > 95% for lines, statements, branches, and functions. All invariants pass. *(Brief criterion #7)*

**REQ-OPS-04 — Stock Token verification.**
- **AC-39:** Mainnet 4663 fork tests with real Stock Tokens (DR-41) show that deposit, request, execute, and Spill succeed, or fail in a documented way when the issuer restricts transfers.

**REQ-OPS-05 — Beta cap.**
- **AC-40:** On the mainnet beta, vault creation outside the beta gate reverts, ETH above the cap reverts, the app shows the ETH limit before a deposit and refuses an ETH deposit above it, and the app advises small amounts for ERC-20 and Stock Tokens, which have no enforced limit (CLAUDE.md DR-20).

**REQ-OPS-06 — Release gate.**
- **AC-41:** Vault creation on mainnet stays limited to the allowlist until the security review of the deployed source has no open critical or high finding and the sign-off in CLAUDE.md section 8 is recorded (DR-73).

**REQ-OPS-07 — Repeatable deployment.**
- **AC-42:** Deployment scripts produce verified contracts and write addresses to `deployments/<chainId>.json`. A mainnet deployment is preceded by a rehearsal on a mainnet fork with the same scripts and parameters. The mainnet configuration contains no QEEP token address. *Testnet part: step 3.5. Mainnet part: step 3.6 (CLAUDE.md DR-67, DR-73).*

### 7.15 Security and claims (SEC)

**REQ-SEC-01 — Honest claims.**
- **AC-43:** Public copy only uses claims the brief permits. No prohibited phrases ("unhackable", "Robinhood Chain becomes quantum-proof", implied affiliation), no Robinhood logo or signature green, and Robinhood Chain is only mentioned as "Built on".

**REQ-SEC-02 — Secret material.**
- **AC-44:** Seeds, private WOTS+ keys, and passphrases never appear in network requests, logs, analytics, the database, or error reports. Key material on the device is only stored encrypted. The CSP restricts scripts to the app's own origin.

**REQ-SEC-03 — Notification privacy.**
- **AC-45:** Notification targets (chat ID, email) are stored encrypted, only after opt-in verification, and are deleted on unsubscribe. Notification content contains only public on-chain data plus a deep link.

## 8. Traceability matrix

Components refer to ARCHITECTURE.md section 2. Phases follow the map in CLAUDE.md section 6 (P1 frontend, P2 backend and database, P3 integration, contracts and SDK, testnet in steps 3.1–3.5, mainnet in step 3.6; P4 release closeout). Methods: U = unit test, F = fuzz, I = invariant, K = fork test, E = Playwright E2E, V = visual regression, A = accessibility audit, L = Lighthouse, M = manual review, S = script/inspection.

| AC | REQ | Flow | Component | Phase | Method | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| AC-01 | REQ-VLT-01 | UF-04 | QVaultFactory, QVault | P3 | U | EV-01 |
| AC-02 | REQ-VLT-01 | UF-04 | QVaultFactory | P3 | U, F | EV-02 |
| AC-03 | REQ-VLT-02 | UF-07 | QVault | P3 | U | EV-03 |
| AC-04 | REQ-VLT-03 | UF-08 | QVault | P3 | U, F, I | EV-04 |
| AC-05 | REQ-QK-01 | UF-04 | SDK keys, WotsVerifier | P3 | U (vector) | EV-05 |
| AC-06 | REQ-QK-02 | UF-08 | WotsVerifier | P3 | U, F | EV-06 |
| AC-07 | REQ-QK-03 | UF-08, UF-10, UF-17 | QVault | P3 | U, F, I | EV-07 |
| AC-08 | REQ-QK-04 | UF-08 | QVault, SDK message | P3 | U, F | EV-08 |
| AC-09 | REQ-QK-05 | UF-04, UF-06 | SDK storage, SetupWizard, RestoreView | P3 | U, E | EV-09 |
| AC-10 | REQ-QK-06 | UF-16 | QVault, SecurityView | P3 | U, E | EV-10 |
| AC-11 | REQ-QK-07 | UF-08, XS-02 | SDK journal | P3 | U, E | EV-11 |
| AC-12 | REQ-DRP-01 | UF-08 | QVault | P3 | U, F | EV-12 |
| AC-13 | REQ-DRP-02 | UF-13 | QVault | P3 | U | EV-13 |
| AC-14 | REQ-DRP-03 | UF-09 | RequestCard, chain reads | P3 | E | EV-14 |
| AC-15 | REQ-CAN-01 | UF-10 | QVault | P3 | U | EV-15 |
| AC-16 | REQ-CAN-02 | UF-11 | QVault | P3 | U, I | EV-16 |
| AC-17 | REQ-TK-01 | UF-12 | QVault | P3 | U, F, I | EV-17 |
| AC-18 | REQ-TK-02 | UF-14 | QVault | P3 | U | EV-18 |
| AC-19 | REQ-TK-03 | UF-18, UF-19 | Timekeeper worker, notifier | P2 (worker, local transport), P3 (testnet) | U, E | EV-19 |
| AC-20 | REQ-EXE-01 | UF-13 | QVault | P3 | U, F, I | EV-20 |
| AC-21 | REQ-SPL-01 | UF-17 | QVault | P3 | U, I | EV-21 |
| AC-22 | REQ-SPL-02 | UF-17, UF-14 | QVault | P3 | U | EV-22 |
| AC-23 | REQ-CHG-01 | UF-14, UF-15 | QVault | P3 | U, F | EV-23 |
| AC-24 | REQ-AST-01 | UF-20 | QVault, QVaultFactory | P3 | U | EV-24 |
| AC-25 | REQ-NET-01 | XS-01, XS-07 | NetworkGuard | P3 | E | EV-25 |
| AC-26 | REQ-NET-02 | XS-02, XS-04 | TxStatus, AuthDialog | P3 | E | EV-26 |
| AC-27 | REQ-FE-01 | UF-01, UF-02 | Landing, Demo | P1 | V, E | EV-27 |
| AC-28 | REQ-FE-02 | UF-02, UF-03 | EnvBanner, copy config | P1/P3/P4 | E, M | EV-28 |
| AC-29 | REQ-FE-03 | all | all UI | P1, repeated every phase | A, E | EV-29 |
| AC-30 | REQ-FE-04 | UF-11, UF-12, UF-13 | RoleActions | P3 | E | EV-30 |
| AC-31 | REQ-FE-05 | XS-03 | SyncBanner, API status | P2 (API status), P3 (UI) | E | EV-31 |
| AC-32 | REQ-SEO-01 | UF-01 | Landing metadata | P1 | S, L | EV-32 |
| AC-33 | REQ-SEO-01 | — | robots, sitemap, layout | P1 | S | EV-33 |
| AC-34 | REQ-SEO-01 | UF-01 | Landing SSR | P1 | S, L | EV-34 |
| AC-35 | REQ-PWA-01 | XS-06 | manifest, service worker | P1/P3 | E, L | EV-35 |
| AC-36 | REQ-OPS-01 | XS-03 | Indexer | P2 (fixtures), P3 (anvil) | U, E | EV-36 |
| AC-37 | REQ-OPS-02 | — | contracts | P3 | S | EV-37 |
| AC-38 | REQ-OPS-03 | — | contracts | P3 | S, I | EV-38 |
| AC-39 | REQ-OPS-04 | UF-07, UF-13, UF-17 | contracts | P3 (mock; mainnet fork in step 3.6) | K | EV-39 |
| AC-40 | REQ-OPS-05 | UF-04, UF-07 | QVaultFactory, QVault, live app | P3 (step 3.6) | U, E | EV-40 |
| AC-41 | REQ-OPS-06 | — | release process | P3 (step 3.6.7) | M | EV-41 |
| AC-42 | REQ-OPS-07 | — | deployment scripts | P3 (testnet step 3.5, mainnet step 3.6) | S, K | EV-42 |
| AC-43 | REQ-SEC-01 | UF-01 | copy | P1, repeated every phase | S, M | EV-43 |
| AC-44 | REQ-SEC-02 | UF-04, UF-08 | SDK, API, logging | P3 | E, S, M | EV-44 |
| AC-45 | REQ-SEC-03 | UF-19 | notifier, DB | P2 | U, M | EV-45 |
| AC-46 | REQ-SEO-02 | UF-01 | `/how-it-works` | P1 skeleton, P3 final | S, L, M | EV-46 |

## 9. Evidence catalog

Evidence is stored in the repository unless stated otherwise. The paths below are planned; the relevant phase creates them.

| EV | Evidence form |
| --- | --- |
| EV-01 | `forge test` output for `QVaultFactory.t.sol` (create, single initialization) |
| EV-02 | Parameter revert tests + factory parameter fuzzing |
| EV-03 | ETH/ERC-20/Stock mock deposit tests and the ETH cap |
| EV-04 | "Creator EOA without a signature reverts" test + invariant `invariant_noUnauthorizedOutflow` |
| EV-05 | `packages/sdk/test/vectors.json` + SDK tests + Solidity tests using the same vectors |
| EV-06 | Bit-flip fuzzing of signature/proof/message |
| EV-07 | Leaf reuse tests per action type + monotonic bitmap invariant |
| EV-08 | Replay tests across chain, vault, nonce, epoch, action, `validUntil` |
| EV-09 | Encryption/restore unit tests + setup and restore E2E (including a stale backup) |
| EV-10 | Contract tests for reserved leaves and rotation + E2E for the low-key warning |
| EV-11 | SDK journal tests (identical retry, concurrency) + wallet rejection E2E |
| EV-12 | Delay boundary tests + delay fuzzing |
| EV-13 | Time boundary tests at `executeAfter − 1` and `executeAfter` |
| EV-14 | Reload E2E while the Drip runs and while `ready` |
| EV-15 | Cancel tests before and at the `executeAfter` boundary |
| EV-16 | Cancel-only permission tests + permission invariant |
| EV-17 | Flag tests (limit, second attempt, non-Timekeeper, after the Drip) + invariant that `executeAfter` never decreases |
| EV-18 | Timekeeper list change tests |
| EV-19 | Worker tests (dedup, rules) + testnet notification E2E with a test transport. P2 part: `services/timekeeper/test/timekeeper.test.ts` (one job per subscription per request, flag intents, retries, drop after 8, skips, lease, parallel workers) with the mock transport. P3 part (testnet, December 22, 2026): request W-01 of vault `0xd4B9ADbA9eeBB7C1C7024341E94c4487d4e20447` at 10:05:18 UTC, one Telegram message at 10:05 UTC with a summary and a deep link |
| EV-20 | Execute tests for ETH/ERC-20/fee-on-transfer/reentrancy/insufficient balance/old epoch |
| EV-21 | Spill tests with a reverting token + post-Spill balance invariant |
| EV-22 | Spill test while a Backup address change is pending |
| EV-23 | `effectiveAt` boundary, one-pending-per-kind, and change cancellation tests |
| EV-24 | Registry tests (add, limit of 16, removal through the delay) |
| EV-25 | Wrong network and RPC failure E2E. `apps/web/e2e/guards.live.spec.ts` (writes disabled and switch prompt on the wrong network; no signing while the RPC is down), `apps/web/e2e/launch.spec.ts` (XS-07 messages) |
| EV-26 | Transaction lifecycle and wallet rejection E2E. `apps/web/e2e/guards.live.spec.ts` (after a wallet rejection, "Send again" sends the identical payload with the same one-time key), `apps/web/e2e/live.spec.ts` |
| EV-27 | Playwright visual snapshots vs prototype reference screenshots (per-snapshot ratios and critical UI checks in `parity.json`) + demo E2E |
| EV-28 | Per-environment E2E (configuration flags) + copy checklist |
| EV-29 | axe report per route + computed-contrast report (`contrast.json`) at 390/768/1280/1440 px + keyboard E2E + reduced motion E2E |
| EV-30 | E2E with a test wallet per role. `apps/web/e2e/live.spec.ts` (owner, Timekeeper, cancel-only) |
| EV-31 | E2E with the indexer stopped. P2 part (API status): `apps/web/src/server/handlers.test.ts` (fresh, stale by lag and by silent indexer, unknown, 503). P3 part (UI): `apps/web/e2e/guards.live.spec.ts` (sync banner with the block; signing still reads the chain) |
| EV-32 | Metadata check script + Lighthouse report |
| EV-33 | Script checking `robots.txt`, `sitemap.xml`, `noindex` headers/meta |
| EV-34 | Script fetching HTML without JS + Lighthouse SEO |
| EV-35 | Lighthouse PWA/installability + offline E2E. `apps/web/e2e/pwa.spec.ts` (shell), `apps/web/e2e/guards.live.spec.ts` (offline with vault data), `apps/web/e2e/launch.spec.ts`; installed on a phone on testnet (December 23, 2026) |
| EV-36 | Indexer reorg tests on anvil + restart tests. P2 part (fixtures): `services/indexer/test/indexer.test.ts` (depth-5 reorg equals a from-scratch index and a full rebuild, restart resume, interrupted batch, duplicate replay). P3 part (anvil): `services/indexer/test/anvil.test.ts` (dropped blocks replaced by a longer branch; equals a from-scratch index) |
| EV-37 | `.gas-snapshot` + table in the README |
| EV-38 | `forge coverage` report + invariant output |
| EV-39 | Mainnet fork test output (`contracts/test/MainnetFork.t.sol`, `apps/web/e2e/fork.spec.ts`; P3: mock) |
| EV-40 | Beta gate and cap tests + E2E for the closed gate and for an ETH deposit above the limit |
| EV-41 | Security review notes + sign-off |
| EV-42 | `deployments/<chainId>.json`, explorer verification logs, fork rehearsal logs |
| EV-43 | Prohibited-phrase grep script + Legal review (DR-47) |
| EV-44 | Network inspection E2E + log review + CSP header. `apps/web/e2e/guards.live.spec.ts` (passphrase and seed absent from requests, console, and browser storage), `apps/web/e2e/csp.spec.ts` (policy per route, new nonce per request, injected inline script refused, no violations) |
| EV-45 | Encryption and unsubscribe-deletion tests + schema review: `services/db/test/db.test.ts` (target stored only after verification, encrypted, removed on unsubscribe; schema `CHECK` constraints), ARCHITECTURE.md section 7 |
| EV-46 | Deployed page + Lighthouse + copy review |

## 10. Brief acceptance criteria mapping

| Brief criterion | AC |
| --- | --- |
| 1. A withdrawal without a valid WOTS+ signature always fails, including from the creating EOA | AC-04, AC-06 |
| 2. A used leaf index is always rejected | AC-07 |
| 3. Cannot be executed before the Drip ends; can be cancelled during the Drip | AC-13, AC-15, AC-16 |
| 4. A Timekeeper can only extend within the limit and cannot move funds | AC-17 |
| 5. Spill moves all supported assets to the backup address | AC-21, AC-22, AC-24 |
| 6. Gas cost per action recorded in the README | AC-37 |
| 7. Contract coverage > 95%, all invariants pass | AC-38 |

## 11. Product constants

| Constant | Value | Source | Status |
| --- | --- | --- | --- |
| `TREE_HEIGHT` | 10 (1,024 leaves) | Brief | Decided |
| WOTS+ | n=32, w=16, len=67, keccak256 | Brief, DR-15 | Assumed (variant) |
| `MIN_DRIP` | 1 hour | Brief, HTML | Assumed (DR-12) |
| UI Drip presets | 1 hour, 24 hours, 3 days, 7 days | HTML | Decided |
| `MAX_DELAY` | 7 days | HTML | Assumed (DR-12) |
| `MAX_TIMEKEEPERS` | 3 | HTML | Assumed (DR-13) |
| `TK_MAX_EXT` | 8 hours, once per request | HTML | Assumed (DR-13) |
| `MAX_ASSETS` | 16 | DR-14 | Assumed |
| `RESERVED_LEAVES` | 8 | DR-16 | Assumed |
| Low-key warning | ≤ 64 | DR-16 | Assumed |
| Chain | Testnet 46630, Mainnet 4663 | Brief | Needs official confirmation (DR-40) |
| Beta cap | per asset | DR-20 | Values open (DR-46) |
