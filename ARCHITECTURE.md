# ARCHITECTURE — QEEP

QEEP technical architecture for the MVP: components, data, contracts, SDK, database, API, indexer, workers, environments, SEO and caching, test plan, deployment, and security review. Requirements are in PRD.md; `DR-xx` decisions are in CLAUDE.md. Values with the status *Assumed* in the register may change before the mainnet deployment.

---

## 1. System overview

```
 User device                                Robinhood Chain (Orbit/Nitro)
┌───────────────────────────────┐          ┌───────────────────────────────┐
│ apps/web (Next.js)            │  RPC     │ QVaultFactory                 │
│  ├─ Landing, /demo (static)   │─────────►│  └─ EIP-1167 clone → QVault   │
│  ├─ /app (client, wagmi/viem) │          │       ├─ WotsVerifier (lib)   │
│  └─ packages/sdk              │◄─────────│       └─ assets: ETH/ERC-20/Stock│
│      ├─ seed, WOTS+, Merkle   │  reads   └───────────────┬───────────────┘
│      ├─ message encoder       │                          │ logs
│      └─ encrypted IndexedDB   │                          ▼
└──────────────┬────────────────┘          ┌───────────────────────────────┐
               │ HTTPS /api/v1 (read)      │ services/indexer               │
               ▼                           │  checkpoint, reorg, dedup      │
┌───────────────────────────────┐          └───────────────┬───────────────┘
│ Next.js route handlers (API)  │◄──── PostgreSQL ◄────────┘
└───────────────────────────────┘          ▲
                                           │ outbox, subscriptions
                              ┌────────────┴──────────────┐
                              │ services/timekeeper        │──► Telegram
                              │  rules, notifier, flag tx  │──► flag() on-chain
                              └────────────────────────────┘
 Optional relayer (DR-60): forwards Q-Key-signed payloads, with no authority.
```

Principles:
1. **Authority lives in the Q-Key signature, not in the transaction sender.** ECDSA keys only pay gas.
2. **The chain is the source of truth.** PostgreSQL is only a rebuildable read model.
3. **Key material never leaves the device unencrypted**, and is never sent to QEEP servers.
4. **Data used for signing is read directly from the chain** (DR-04).

## 2. Components and responsibilities

| Component | Location | Responsibility | Must not |
| --- | --- | --- | --- |
| Landing | `apps/web/app/(site)` | Static landing page, `/how-it-works`, metadata, OG, lazy 3D mascot | Call the vault API or a wallet |
| Demo | `apps/web/app/demo` | Fictional demo vault (port of the prototype state), Simulation labels | Touch the chain or real Q-Key storage |
| App shell | `apps/web/app/app` | Vault picker, live views, NetworkGuard, SyncBanner, EnvBanner, RoleActions, TxStatus, AuthDialog, SpillDialog, SetupWizard, RestoreView, SecurityView, RequestCard | Store a plaintext seed; use the indexer for signing data |
| SDK keys | `packages/sdk/src/keys` | Seed → WOTS+ keys → leaves → Merkle tree, root, proofs; runs in a Web Worker | Network I/O |
| SDK message | `packages/sdk/src/message` | Action digest encoder (DR-15), contract argument builders | — |
| SDK storage | `packages/sdk/src/storage` | Seed and state encryption (DR-18), IndexedDB, Q-Key backup file | Export a plaintext seed |
| SDK journal | `packages/sdk/src/journal` | Write-ahead leaf reservation, signed payloads, identical retries (DR-05) | Use a reserved leaf for another message |
| Contracts | `contracts/src` | `QVaultFactory`, `QVault`, `WotsVerifier`, asset registry, beta gate | Any admin role over vault funds (DR-19) |
| Chain reads | `apps/web/lib/chain` | viem client per environment, balance multicall, signing preflight | Caching in the service worker |
| PostgreSQL | `services/db` (`@qeep/db`) | Drizzle schema, versioned SQL migrations, read queries, subscription service, target encryption | Become the source of truth |
| API | `apps/web/src/app/api/v1` (handlers in `apps/web/src/server`) | Read endpoints, indexer status, subscriptions (DR-23) | Any endpoint that accepts key material |
| Indexer | `services/indexer` (`@qeep/indexer`) | Log ingestion, checkpoints, reorgs, derived tables; events from the compiled ABI in `src/abi.ts` (DR-29) | Write to the chain |
| Timekeeper worker | `services/timekeeper` (`@qeep/timekeeper`) | Rule evaluation, outbox delivery, flag intents (P2); sending `flag` (P3) | Hold a Q-Key; cancel; execute |
| Relayer (optional) | `services/relayer` | Forwards Q-Key-signed transactions | Modify payloads (impossible without invalidating the signature) |

## 3. Data ownership

| Category | Data | Nature |
| --- | --- | --- |
| **Canonical on-chain** | Root and `pubSeed`, leaf bitmap per key epoch, nonce, request epoch, default Drip, Backup address, cancel-only address, Timekeepers, asset registry, requests (asset, destination, amount, `executeAfter`, status), pending changes, balances | The only source of truth |
| **Rebuildable** | Every PostgreSQL table derived from events (vaults, requests, changes, activity), vault list per root, indexer status | Can be dropped and refilled from logs without information loss |
| **Server-owned, non-canonical** | Notification subscriptions (encrypted), outbox, bot action log | Operational data; losing it only affects notifications |
| **Device only** | Q-Key seed (encrypted), tree cache, leaf journal, passphrase (never stored), Q-Key backup (a file the user owns) | Never sent to QEEP servers |

## 4. Contracts

Status note: implemented and tested locally in `contracts/src` (P3 steps 3.1–3.2, December 11, 2026; results in `contracts/README.md`). DR-14 (Spill partial failure and Spill vs pending changes), DR-15 (message format), DR-16 (reserved leaves), DR-21 (hybrid timing of configuration changes), and DR-22 (cancel-only power over pending changes) were decided on December 11, 2026. The asset registry shape (DR-14) remains a proposal until the mainnet deployment. Deployed to testnet 46630 on December 17, 2026.

### 4.1 Contract boundaries

- **`WotsVerifier` (internal library):** WOTS+ and Merkle proof verification. Pure, no storage.
- **`QVault` (implementation, cloned):** assets, requests, changes, registry, leaf bitmap. Not upgradeable, no owner (DR-19).
- **`QVaultFactory`:** deploys clones, stores the implementation, the default asset list, the beta gate, and caps. The owner (multisig) can only change the beta gate, the cap for new vaults, and the default asset list for new vaults.

Dependencies: OpenZeppelin `Clones`, `SafeERC20`, `ReentrancyGuard` (versions pinned in the P3 contract workstream).

### 4.2 Constants

`TREE_HEIGHT = 10`, `LEAVES = 1024`, `WOTS_W = 16`, `WOTS_LEN = 67`, `MIN_DRIP = 1 hours`, `MAX_DELAY = 7 days`, `MAX_TIMEKEEPERS = 3`, `TK_MAX_EXT = 8 hours`, `MAX_ASSETS = 16` (ETH included), `RESERVED_LEAVES = 8`, `SPILL_TRANSFER_GAS = 100_000` (Assumed; Spill keeps about 233,000 gas in reserve before each asset). Source: `contracts/src/QTypes.sol`, mirrored in `packages/sdk/src/constants.ts`.

### 4.3 Interface (draft)

Differences from the brief are recorded in CF-13; the brief's function names are kept.

```solidity
// QVaultFactory
function createVault(
    bytes32 root, bytes32 pubSeed, address backup, address cancelAddr,
    uint64 defaultDrip, address[] calldata timekeepers
) external returns (address vault);

// QVault: Q-Key actions (WOTS+ authorization)
struct QSig { uint32 leafIndex; bytes32[67] sig; bytes32[10] proof; uint64 validUntil; }
function requestWithdraw(address asset, address to, uint256 amount, uint64 delay, QSig calldata q) external returns (uint256 requestId);
function cancel(uint256 requestId, QSig calldata q) external;
function spill(QSig calldata q) external;
function queueChange(uint8 kind, bytes calldata data, QSig calldata q) external;
function cancelChange(uint8 kind, QSig calldata q) external;
function addAsset(address token, QSig calldata q) external;

// QVault: role actions (ECDSA sender, limited power)
function cancelByAddress(uint256 requestId) external;          // cancel-only address
function cancelChangeByAddress(uint8 kind) external;           // cancel-only address, every kind except CANCEL_ADDR (DR-22)
function flag(uint256 requestId, uint64 extension) external;   // Timekeeper (DR-13)
function execute(uint256 requestId) external;                  // anyone, after executeAfter
function applyDueChanges() external;                           // anyone; writes due changes, emits ChangeApplied (DR-21)

// Views (effective values: due changes already applied)
function currentConfig() external view returns (Config memory);
function actionContext() external view returns (uint256 chainId, address vault, uint64 nonce, uint64 requestEpoch, uint64 keyEpoch);
function isLeafUsed(uint32 leafIndex) external view returns (bool);
function leafBitmap(uint256 word) external view returns (uint256); // words 0..3 of the effective key epoch
function request(uint256 requestId) external view returns (Request memory);
function pendingChange(uint8 kind) external view returns (uint64 effectiveAt, bytes memory data);
function nonce() external view returns (uint64);
function hashAction(Action calldata a) external pure returns (bytes32);
```

Change payloads: `abi.encode(address)` for every kind except `ROOT`, which is `abi.encode(bytes32 root, bytes32 pubSeed)`. Request ids are sequential per vault starting at 1. Factory owner functions: `setBetaGate`, `setAllowed`, `setBetaCap`, `setDefaultAssets` (new vaults only; `Ownable2Step`).

`asset = address(0)` means ETH. Change `kind`: `BACKUP`, `ROOT`, `TK_ADD`, `TK_REMOVE`, `CANCEL_ADDR`, `ASSET_REMOVE`.

### 4.4 Events

| Contract | Event |
| --- | --- |
| Factory | `VaultCreated(address indexed vault, bytes32 indexed root, address indexed creator, address backup, address cancelAddr, uint64 defaultDrip, address[] timekeepers, bytes32 pubSeed)` (`pubSeed` added in P3) |
| Vault | `EthReceived(address indexed from, uint256 amount)` |
| Vault | `LeafUsed(uint32 indexed leafIndex, uint64 keyEpoch, uint8 action, uint64 nonce)` |
| Vault | `WithdrawRequested(uint256 indexed requestId, address indexed asset, address indexed to, uint256 amount, uint64 executeAfter, uint64 epoch)` |
| Vault | `WithdrawCancelled(uint256 indexed requestId, address by, uint8 via)` (via: Q-Key, cancel-only) |
| Vault | `WithdrawFlagged(uint256 indexed requestId, address indexed timekeeper, uint64 newExecuteAfter)` |
| Vault | `WithdrawExecuted(uint256 indexed requestId, address indexed executor, uint256 amountSent)` |
| Vault | `Spilled(address indexed backup, uint64 newEpoch)` and `SpillAsset(address indexed asset, uint256 amount, bool ok)` |
| Vault | `ChangeQueued(uint8 indexed kind, bytes data, uint64 effectiveAt)`, `ChangeCancelled(uint8 indexed kind, address by)`, `ChangeApplied(uint8 indexed kind)` (emitted on materialization) |
| Vault | `AssetAdded(address indexed token)` |

### 4.5 Signed action context (DR-15)

The digest signed with WOTS+:

```
digest = keccak256(abi.encode(
  DOMAIN_TAG,        // keccak256("QEEP.v1")
  block.chainid,
  address(this),     // vault
  nonce,             // vault nonce, must equal on-chain nonce
  requestEpoch,      // closes stale requests after Spill
  keyEpoch,          // bumps on root rotation
  actionType,        // REQUEST | CANCEL | SPILL | QUEUE_CHANGE | CANCEL_CHANGE | ADD_ASSET
  asset, to, amount, delay,
  ref,               // requestId or change kind
  keccak256(data),   // change payload
  validUntil
))
```

Values that do not apply to an action are zero. The contract rejects the signature when `block.timestamp > validUntil`, the nonce does not match, or an epoch does not match. The nonce increments on every successful Q-Key action.

### 4.6 WOTS+ and Merkle verification

1. Split the 32-byte digest into 64 base-16 digits and append a 3-digit checksum (`len = 67`).
2. For each chain `i`, continue `sig[i]` for `15 − digit[i]` steps with `F(x) = keccak256(pubSeed ‖ adrs ‖ x)`, `adrs = uint32 0 ‖ uint32 leaf ‖ uint32 i ‖ uint32 step ‖ 16 zero bytes`. The key epoch is not in `adrs` (it is in the signed digest; DR-15 refinement).
3. Leaf = `keccak256(pubSeed ‖ adrs(1, leaf, 0, 0) ‖ pk_0 … pk_66)`.
4. Climb 10 levels using `proof` and the bits of `leafIndex`: node = `keccak256(pubSeed ‖ adrs(2, parentIndex, parentLevel, 0) ‖ left ‖ right)`; compare with the active root.
5. Mark the bitmap; reject when already used (AC-07). For `leafIndex ≥ LEAVES − RESERVED_LEAVES`, only `SPILL`, `CANCEL`, `CANCEL_CHANGE`, and `QUEUE_CHANGE(ROOT)` are accepted (DR-16).

Derivation of secret values (SDK only): `pubSeed = keccak256("QEEP.pubSeed" ‖ seed)`, `sk(leaf, i) = keccak256("QEEP.sk" ‖ seed ‖ uint32 leaf ‖ uint32 i)`. Shared vectors: `packages/sdk/test-vectors` (public test seeds), verified by both Vitest and `contracts/test/Vectors.t.sol`.

Calldata size per Q-Key action: 2,532 bytes for `spill`, 2,660 bytes for `requestWithdraw` (measured). Local execution gas is in `contracts/README.md`; the Orbit L1 data cost is measured on 46630 in step 3.5 (AC-37).

### 4.7 One-time key lifecycle

```
unused ──reserve (SDK journal, before broadcast)──► reserved ──tx succeeds──► used (on-chain bitmap)
                                                    │
                                                    └─tx failed/rejected──► reserved forever
                                                       (may only be resent with the identical payload)
```

- The SDK selects the lowest sequential leaf that is neither `used` on-chain nor `reserved` in the journal.
- The signed payload stays in the journal until it is confirmed or expires (`validUntil`).
- Restore: DR-06. Two active devices are not supported (DR-17).

### 4.8 Rotation and recovery

- **Root rotation:** the owner generates a new seed, downloads a new Q-Key backup, and calls `queueChange(ROOT, abi.encode(newRoot, newPubSeed))`. After `MAX_DELAY`, `keyEpoch` increments, the new bitmap is empty, and old leaves are no longer valid. Reserved leaves keep rotation possible when keys run low.
- **Stolen Q-Key:** the owner immediately Spills to the pre-set Backup address, or cancels the attacker's requests and changes (Q-Key or cancel-only). An attacker who changes the Backup address must wait 7 days, during which the owner can Spill or cancel the change (DR-22).
- **Stolen wallet EOA:** no impact on the vault (AC-04).
- **Stolen cancel-only address:** the attacker can only cancel (griefing); the owner replaces the cancel-only address through `MAX_DELAY`. The cancel-only address cannot cancel that replacement (DR-22 safeguard).
- **Malicious Timekeeper:** at most +8 hours per request; the owner removes it through `MAX_DELAY`.
- **Q-Key lost without a backup:** funds cannot be moved. Mitigation: a mandatory backup during setup (AC-09). Social recovery is deferred (DR-66).

### 4.9 Beta cap in the contract (DR-20)

The factory copies `ethCap` and `capUntil` into the vault at creation. `receive()` reverts when `address(this).balance > ethCap` and `block.timestamp < capUntil`. Beta gate: `createVault` checks the creator allowlist when the gate is active. The factory constructor sets the gate, `ethCap`, and `capUntil`, so they apply from the deployment transaction (DR-73). `createVault` accepts each root once (`rootUsed`, DR-72). ERC-20 tokens are not capped on-chain (see PRD AC-40).

### 4.10 Invariants that must hold

1. Funds only leave through `execute` (to the signed `to` and `amount`, after `executeAfter`) or `spill` (to the Backup address in effect).
2. The leaf bitmap only grows within a key epoch; a used leaf is never accepted again.
3. A request's `executeAfter` never decreases; the total extension per request is ≤ `TK_MAX_EXT`.
4. The nonce only increases; signatures for an old nonce are always rejected.
5. Sensitive configuration never changes before `effectiveAt`.
6. Active Timekeepers + pending additions ≤ 3; asset registry ≤ 16.
7. A request with an old epoch can never be executed.
8. No address other than the Q-Key can create a request, Spill, or queue a change.

## 5. TypeScript SDK (`packages/sdk`)

| Module | Main functions |
| --- | --- |
| `keys` | `generateSeed()`, `deriveTree(seed, keyEpoch)` → `{root, pubSeed, leaves}`, `proof(leafIndex)` |
| `wots` | `sign(seed, leafIndex, digest)`, `verify(...)` (parity with Solidity) |
| `message` | `encodeAction(ctx)` → digest; contract argument builders per action |
| `storage` | `encryptVaultKey(seed, passphrase)`, `decrypt…`, IndexedDB store, `exportBackup()`, `importBackup(file, passphrase)` |
| `journal` | `reserveLeaf()`, `recordSigned(payload)`, `markConfirmed(txHash)`, `pending()` |
| `sync` | `syncFromChain(vault)` reads the nonce, epochs, and bitmap; applies DR-06 |

Hashing uses `@noble/hashes` (keccak), WebCrypto for AES-GCM, and Argon2id WASM (DR-18). Building the 1,024-leaf tree (about 1 million hashes) runs in a Web Worker and its public results are cached.

**Q-Key backup format (v1):** JSON `{ version: 1, kdf: { alg: "argon2id", m, t, p, salt }, cipher: { alg: "AES-256-GCM", iv }, ciphertext, vaults: [{ chainId, address }], createdAt }`. The encrypted content is the seed, the key epoch, and the leaf journal. The file never contains the passphrase.

## 6. Chain reads in the frontend

- A viem client per environment with the app's RPC (not the wallet RPC) for reads; wagmi only for wallet connection and transaction submission.
- **Signing preflight** (always direct to the chain): `nonce`, `requestEpoch`, `keyEpoch`, the relevant leaf bitmap, `currentConfig()`, asset balances, the latest `block.timestamp`.
- Balances: multicall `balanceOf` for the registry + the ETH balance.
- Request status on the detail page: read `request(id)` directly; the API is only used for lists and activity.
- Lag tolerance: when the API's `indexedBlock` lags more than 30 seconds behind the head, show XS-03.

**Implemented in P3 step 3.5 (`apps/web/src/vault`, `apps/web/src/components/live`, December 22, 2026):**

- The live app is on only when `NEXT_PUBLIC_QEEP_ENV` is `testnet` or `dev` and the network is known (`LIVE_ENABLED` in `src/vault/chain.ts`). Chain 46630 takes its factory address from `deployments/46630.json`; chain 31337 (local anvil, used by the E2E test) needs `NEXT_PUBLIC_RPC_URL` and `NEXT_PUBLIC_FACTORY_ADDRESS`. Demo builds keep the P1 `/app` entry.
- Routes: `/app` (local vaults, create, restore, open by address), `/app/setup`, `/app/restore`, `/app/v/[chainId]/[vault]/{overview,deposit,withdrawals,withdrawals/[requestId],security}`. Opening by address checks that the address is a clone of this deployment's factory (`factory()` must match).
- Wallets (DR-68): wagmi with the injected connector and, when `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` is set, WalletConnect. The WalletConnect connector is created in the browser only, once per tab. Reads use a separate viem client on the app's RPC with Multicall3 batching (`0xcA11…CA11` exists on 46630), so they work on the wrong network.
- Q-Key storage (DR-17, DR-18): IndexedDB database `qeep-live` with the stores `qkeys` (seed sealed in the Q-Key backup v1 format; root, pubSeed, and the 1,024 public leaves cached in clear), `journals` (the DR-05 write-ahead journal per tree), and `outbox` (signed calls that have not landed, for "Send again" after a rejection or reload). The plaintext seed lives only in memory (`src/vault/session.ts`). It is wiped after 15 minutes without input, on `pagehide`, or on "Lock now". Unlock failures get a progressive delay of up to 30 seconds.
- Signing (`src/vault/actions.ts`): the action is built from a fresh `actionContext` and `currentConfig` read, then read again right before signing. `signAction` reserves the leaf, the payload goes to the outbox, then the wallet sends it. Every send is simulated on the app's RPC first, so a revert shows its reason before the wallet opens. A payload that reached the chain and reverted marks its leaf expired. "Send again" before that resends identical bytes. Spill uses `eth_estimateGas × 1.5` as an explicit gas limit (DR-14).
- Tree derivation runs in a Web Worker (`src/vault/tree.worker.ts`). Restore decrypts the backup, derives the tree, finds vaults through `GET /api/v1/vaults?root=` with a fallback to `VaultCreated` logs, merges the backup's journal with the device's (unsent signatures count as used), and applies the DR-06 floor per vault.
- Alerts (`src/components/live/Alerts.tsx`): deposits, withdrawal events, Spill, and security changes are read from the chain every 5 seconds and with each vault read, and shown as a toast, in the bell, and in Recent activity. `syncVault` (`kit.tsx`) makes the page read the vault again before an alert appears, so the balance, the toast, and the bell change together (measured in `e2e/live.spec.ts`).
- USD totals (DR-69): `GET /api/v1/prices` returns ETH/USD, cached for a minute on the server. Only ETH and the chain's official WETH are priced, by address. "Hide amounts" replaces amounts with stars in totals, lists, alerts, and history; forms, request details, and the authorize dialog always show them.
- Older activity comes from the API. Entries above the API's `safeBlock` are labelled "unconfirmed" (DR-27). The sync banner (XS-03) follows the API `freshness`.
- Root rotation (UF-16, `src/components/live/Rotate.tsx`): the new Q-Key is created and its backup confirmed before the current Q-Key queues the `ROOT` change. The device stores it with the status `rotating` and `keyEpoch + 1`, and offers it for queueing only while that is the vault's next key epoch, so a tree that may have been active is never installed twice. `VaultApp` uses the Q-Key whose root equals `currentConfig().root`; once the new root is active it becomes `deployed` and the old one `archived`. Restoring a rotated Q-Key falls back to reading `currentConfig` and `pendingChange(ROOT)` of every vault of the factory, because `VaultCreated` only knows the first root and the public RPC refuses long log ranges over more than one address. The cost of this fallback grows with the number of vaults.
- "Add to Spill" (UF-20): Overview lists tokens found in the vault's `Transfer` activity that are not in the registry and still have an on-chain balance. It shows the full address and a warning that anyone can send a token, and hides at 16 assets.

## 7. Database schema (PostgreSQL)

Implemented in Phase 2. Source of truth for the schema: `services/db/src/schema.ts`; committed migration: `services/db/migrations/0000_init.sql` (generated by drizzle-kit, DR-24). One database per environment; every table carries `chain_id`.

**Hosting and schemas (DR-28, DR-30).** Target host: a dedicated QEEP Supabase project. Tables are created unqualified inside the schema named by `QEEP_DB_SCHEMA` (default `qeep`), never in `public`, so the Supabase Data API does not expose them. Every unit of work runs in a transaction that starts with `SET LOCAL search_path`, which works on direct connections, the session pooler, the transaction pooler (port 6543), and PGlite. TLS verification uses the public Supabase CA certificate committed at `services/db/certs/supabase-prod-ca-2021.crt` (`DATABASE_SSL_CA_FILE`, relative to the repository root) or its PEM text in `DATABASE_SSL_CA` on hosts that do not ship repository files (Vercel functions). Migrations run explicitly (`pnpm db:migrate`) over a session-capable connection and refuse to start unless `QEEP_DB_TARGET_CONFIRM` equals the Supabase project ref shown by `pnpm db:verify-target`. Automated tests only use, drop, and recreate the schema `qeep_test`; the reset helper refuses any other name. Simulated fixture data is refused in the schema `qeep`.

**Dropped connections.** A serverless host freezes idle instances, so pooled connections can be dead after a pause. `withTx` (`services/db/src/client.ts`) takes and returns the connection itself: when `BEGIN` fails on a dead connection it discards it and tries the next one, at most 6 times. Work that has started is never repeated. Waiting for a connection ends after 10 seconds.

**Conventions.** Addresses and hashes are lowercase `0x` hex `text` with `CHECK` constraints (regex), chosen over `bytea` for identical behavior across `pg`, the Supabase poolers, and PGlite. Token amounts and request ids are `numeric(78,0)` (exact uint256). Statuses and enums are `CHECK … IN (…)`. Block numbers are `bigint`.

| Table | Class | Key | Purpose |
| --- | --- | --- | --- |
| `indexer_checkpoint` | Rebuildable | `(chain_id, stream)` | Last fully persisted block per stream (`factory`, `vaults`, `erc20_in`, advanced together) |
| `indexed_block` | Rebuildable | `(chain_id, number)` | Hash and parent hash of the last 256 indexed blocks (reorg window) |
| `indexer_status` | Rebuildable | `chain_id` | `source_kind` (`fixture`/`rpc`), head, safe, indexed block, hash, and time; feeds freshness |
| `vault_event` | Rebuildable | `(chain_id, tx_hash, log_index)`; `seq` unique | Decoded logs (`args` jsonb, integers as strings), `removed` flag, `seq` = ingest order used by workers |
| `vault` | Rebuildable | `(chain_id, address)`; index `(chain_id, root)` | Factory, root, creator, Backup address, cancel-only address, default Drip, key epoch, request epoch, leaves used (display only) |
| `vault_timekeeper` | Rebuildable | `(chain_id, vault, address)` | Active flag per Timekeeper |
| `withdrawal_request` | Rebuildable | `(chain_id, vault, request_id)` | Asset, destination, amount, `execute_after`, epoch, status `pending`/`cancelled`/`executed` (`ready` derived at read time), extension count, closed by/via (`qkey`, `cancel_addr`, `spill`, `execute`); `CHECK` that only closed rows have `closed_via` |
| `pending_change` | Rebuildable | `(chain_id, vault, queued_tx, queued_log_index)` | Kind, decoded data, `effective_at`, status `pending`/`cancelled`/`applied` |
| `notification_subscription` | Operational | `id` (uuid) | Rules, token hashes (SHA-256), `target_ciphertext` (AES-256-GCM, nullable until verified), key id, `verified_at`, `deleted_at`. `CHECK`: a target exists only after verification and never after deletion |
| `notification_outbox` | Operational | `id`; unique `(subscription_id, event_key)` | Durable jobs: public payload, status `queued`/`sending`/`sent`/`skipped`/`dropped`, attempts, `next_attempt_at`, lease `locked_until`, `skip_reason`, `last_error` |
| `timekeeper_action` | Operational | `id`; unique `(chain_id, vault, request_id)` | Flag decisions; P2 writes `intent_recorded` only |
| `api_rate_window` | Operational | `(client, window_start)` | Shared API request counters. `client` is an HMAC of the IP address, never the address; rows older than 10 minutes are deleted |
| `worker_cursor` | Operational | `(worker, chain_id)` | Last `vault_event.seq` processed by a worker |

**Rebuildable vs operational.** Rebuildable tables can be dropped and refilled from chain logs (`pnpm indexer:rebuild -- --chain <id>` replays derived tables from `vault_event`). Operational tables cannot be derived from the chain and need provider backups; losing them only affects notifications.

**Isolation (P3/P4 provisioning).** Separate databases or projects for Dev, Testnet, and Mainnet. Planned roles: `qeep_indexer` (writes event and derived tables), `qeep_api` (reads, writes subscriptions), `qeep_worker` (reads, writes outbox, actions, cursors). The notification target key (`SUBSCRIPTION_ENCRYPTION_KEY`) lives in the hosting secret manager, never in the database.

## 8. Indexer

Implementation: `services/indexer` (`Indexer` in `src/ingest.ts`, reducer in `src/derive.ts`, events from the compiled ABI in `src/abi.ts`, decoding in `src/decode.ts`).

- **Source interface:** `ChainSource` (`head`, `safe`, `blocks`, `logs`) in `src/source.ts`. P2 ships `FixtureChain` (ABI-encoded fixture logs, reorgs, missing `safe` tag, duplicate logs, range limits, injected failures). The RPC implementation is P3 work (DR-40, DR-51) and must pass the same tests.
- **Streams:** `factory` (`VaultCreated`), `vaults` (vault events by topic0 for known vaults plus vaults created in the same batch), `erc20_in` (`Transfer` with topic2 = a vault). The three streams advance in lockstep per batch.
- **Confirmation:** `safe` mode (default) processes up to the `safe` tag (fallback `head − fallbackDepth`, default 20); unconfirmed events are not served in P2 (DR-32). `head` mode processes up to `head − fallbackDepth` for chains whose `safe` tag lags by minutes; on 46630 it lags ~15 minutes (CLAUDE.md section 10.5), so 46630 uses `head` with depth 10 and a reorg window of 8,192 blocks (DR-27, decided December 17, 2026). Both modes store the real `safe` block in `indexer_status`.
- **Sparse reads:** the CLI reads logs for a whole range, and headers only for blocks with an event plus the last block. Each header is checked against its logs, and the checkpoint block is re-checked at the end of the step (a mismatch goes through the reorg path). Blocks at or below the `safe` tag are posted to L1 and cannot reorg, so a step covers up to `INDEXER_CATCHUP_BATCH` of them (default 50,000; 0 turns sparse reads off and restores full batches with header linkage). Above `safe` a step covers up to 500 blocks, which keeps enough stored hashes for the reorg path. Until December 29, 2026 the indexer read every header above `safe`: one failed call discarded a batch of 500 calls, and on 4663 the hosted indexer fell 8 to 14 minutes behind. Measured need (December 21, 2026): full batches at 20 calls per second caught up about 25 blocks per second while 46630 produces about 4–5, so a four-day backlog (~1.43 million blocks) would have taken about 19 hours.
- **Atomic batches:** each block batch writes `indexed_block`, `vault_event`, derived rows, checkpoints, and `indexer_status` in one transaction, guarded by a transaction-scoped advisory lock (one writer per chain). Any failure rolls back the whole batch; the checkpoint never passes persisted data.
- **Source consistency:** in full batches headers must be contiguous and parent-linked. In both modes every log's block hash must match the fetched header; otherwise the batch is rejected and retried.
- **Reorgs:** in each batch the checkpoint hash is compared with the chain (the first block's parent hash, or the checkpoint block's header in a sparse step). On a mismatch the indexer walks back through `indexed_block` to the common ancestor, marks later events `removed = true`, deletes their blocks, rebuilds derived rows for the affected vaults from canonical events ordered by `(block_number, log_index)`, and rewinds the checkpoint, in one transaction. A log that returns with the same `(tx_hash, log_index)` is reinstated with a new `seq`. An ancestor outside the 256-block window raises `DeepReorgError` and requires a full rebuild.
- **Deduplication:** `INSERT … ON CONFLICT (chain_id, tx_hash, log_index)` updates only rows marked removed; canonical duplicates are skipped and not re-applied.
- **Retries:** `runLoop` uses exponential backoff with jitter (max 60 s); `RangeTooLargeError` (also raised when a log query times out) halves the batch size, which grows back after 20 steps without a range error.
- **Token deposits:** `erc20_in` rows are activity only; balances come from the chain. At most 100 are stored per vault and day, and near the head a transfer query that is too large is skipped, so token transfers never hold back vault events or notifications.
- **Full rebuild:** `pnpm indexer:rebuild -- --chain <id>` clears derived tables and replays canonical `vault_event` rows.
- **Lag:** `GET /api/v1/status` reports head, safe, indexed block, `lagSeconds`, and freshness. Alerting on lag > 5 minutes arrives with hosted operation.
- **Mainnet values:** `head` mode, depth 20, reorg window 16,384 blocks (about 32 minutes; `safe` lags about 11). Measured December 25, 2026 against 4663 with an in-memory database: 20 calls per second read about 19 blocks per second near the head, while the chain produces about 8.5; sparse catch-up below `safe` read about 22,000 blocks per second. Sparse reads near the head (December 29, 2026, read-only against 4663, 10% of HTTP requests failing on purpose, one minute, backlog of 3,000 blocks): the previous version indexed 0 blocks with 1,193 calls, the current one 3,485 blocks with 167 calls. Near the head each poll makes about 7 calls, at most about 9 million per month with a 2-second poll.
- **Network separation:** the factory and the start block default to `deployments/<chainId>.json`. On 4663 the indexer needs its own `INDEXER_RPC_URL`, a factory that differs from the record is refused, and the indexer and the Timekeeper refuse a database that already holds data of another network (`assertChainIsolated`).

### 8.1 Interfaces Phase 3 must reconcile with the compiled ABI

**Status (P3 step 3.4, December 11, 2026):** items 1–6 reconciled. The indexer reads the compiled ABI from `@qeep/abi` (DR-37); `services/indexer/test/anvil.test.ts` deploys the contracts on local anvil, signs every Q-Key action with real WOTS+ keys from the SDK, indexes through `RpcChainSource`, and checks event names, enum values, and derived rows. Outcomes: (1) names, order, and `indexed` flags unchanged except `VaultCreated` gained `pubSeed` (last, non-indexed; not stored); (2) enum encodings unchanged; (3) `requestId` is `uint256`, per vault, from 1, and `ChangeQueued.data` encoding is as `decodeChangeData` assumed; (4) `ChangeApplied` is emitted on materialization (DR-21 hybrid) and the API vault view applies due changes at read time; (5) `SpillAsset` records failures and `Spilled` closes older-epoch requests (DR-14 skip-and-emit, DR-07); (6) `INDEXER_START_BLOCK` comes from `indexerStartBlock` in `deployments/<chainId>.json`. Item 7 stays open with DR-40.

Original list (P2):
1. Event names, argument names and order, and `indexed` flags in `services/indexer/src/abi.ts`.
2. Enum encodings: `WithdrawCancelled.via`, `LeafUsed.action`, change `kind` (`CHANGE_KIND_BY_ID`, `CANCEL_VIA_BY_ID`, `LEAF_ACTION_BY_ID`).
3. `requestId` width and whether ids are per vault; `ChangeQueued.data` encoding (`decodeChangeData`).
4. Whether `ChangeApplied` is emitted at all under DR-21, and how `currentConfig()` lazy application should be mirrored.
5. `SpillAsset` partial-failure semantics (DR-14) and `Spilled` closing requests by epoch (DR-07).
6. `VaultCreated` fields (`pubSeed` is not in the draft event) and the factory deployment block (`INDEXER_START_BLOCK`).
7. RPC `safe` tag support, finality, and log range limits on 46630 (DR-27, DR-40) for the P3 `ChainSource`. Measured December 17, 2026 (CLAUDE.md section 10.5); `RpcChainSource` gained JSON-RPC batching and request pacing, and HTTP 429 is retried instead of being treated as a range error.

## 9. API (`/api/v1`, read)

Implemented in Phase 2 as Next.js route handlers (DR-23). Logic: `apps/web/src/server/handlers.ts`; contract helpers: `apps/web/src/server/api.ts`; route files: `apps/web/src/app/api/v1/**/route.ts`.

| Method and path | Input | Content | Cache |
| --- | --- | --- | --- |
| `GET /status?chainId` | `chainId` optional (first of `API_CHAIN_IDS`; a mainnet build always serves 4663 only) | `chainId`, `headBlock`, `safeBlock`, `indexedBlock`, `lagSeconds`, `freshness` | `public, max-age=5` |
| `GET /vaults?chainId&root` | both required; `root` 32-byte hex | Vaults whose current root matches. The app does not use it for a restore: it reads the chain (DR-75) | `no-store` |
| `GET /vaults/:chainId/:address` | address 20-byte hex | Indexed configuration, active Timekeepers, keys used/left (display only), open requests, pending changes | `no-store` |
| `GET /vaults/:chainId/:address/requests?status&cursor&limit` | `status` ∈ `open`, `pending`, `ready`, `cancelled`, `executed`; `limit` 1–100 (default 25) | Request list, newest first | `no-store` |
| `GET /vaults/:chainId/:address/requests/:id` | `id` uint256 decimal | Indexed request detail (the UI confirms with `request(id)` on-chain) | `no-store` |
| `GET /vaults/:chainId/:address/changes` | — | Pending and past changes; `due` when pending and past `effectiveAt` (DR-21 open) | `no-store` |
| `GET /vaults/:chainId/:address/activity?cursor&limit` | as above | Every canonical event of the vault, including ERC-20 and ETH deposits | `no-store` |
| `POST /subscriptions` | JSON `{ chainId, vault, channel: "telegram", rules }`, strict allowlist, ≤ 4 KB | `201 { id, startLink, startGroupLink, startLinkExpiresAt, managementToken }`; no target is stored. Both links carry the same one-time token with a chat type prefix (`p` private, `g` group); the webhook ignores a link sent from the other chat type without using it up | `no-store` |
| `DELETE /subscriptions/:id` | `Authorization: Bearer <managementToken>` | `204`; removes the target and stops queued jobs | `no-store` |

**Envelope.** Success: `{ data, meta }`. Error: `{ error: { code, message }, meta? }`. `meta` = `chainId`, `indexedBlock { number, hash, timestamp }` (the observed block), `headBlock`, `safeBlock`, `lagSeconds`, `statusAgeSeconds`, `freshness` (`fresh`/`stale`/`unknown`), `simulated` (true when `indexer_status.source_kind = 'fixture'`), `provisionalAbi` (`false` since the mainnet deployment, DR-29), `observedAt`, and `nextCursor` on paged lists. `data` and `meta` come from one read-only transaction (same snapshot). Amounts and ids are decimal strings.

**Result kinds.** Empty: `200` with `data: []`. Stale: `200` with `freshness: "stale"` when `lagSeconds > API_STALE_AFTER_SECONDS` (30, AC-31) or the indexer has not reported for `API_STATUS_MAX_AGE_SECONDS` (60). Not indexed: `404 vault_not_indexed` / `request_not_indexed` with `meta`, so the UI reads the chain directly (UF-18). Unavailable: `503 source_unavailable` when no database is configured or it fails (details are logged, never returned). Other errors: `400 invalid_param`, `400 unsupported_chain`, `413`, `415`, `429 rate_limited` (with `Retry-After`), `503 notifications_unavailable` (no bot configured, DR-44).

**Rules.** Cursor = opaque base64url of `(block_number, log_index)`. Rate limit (DR-33): a fixed one-minute window per IP, first in memory per server instance, then in counters shared by all instances (`api_rate_window`). Reads allow `API_RATE_LIMIT_PER_MINUTE` (default 120) and are written in batches of 10, so a client can exceed the limit by at most 9 requests per instance; creating or deleting a subscription allows `API_WRITE_LIMIT_PER_MINUTE` (default 10) and is counted one by one. The Telegram webhook is authenticated by its secret header and skips the shared limit. If the counters cannot be reached, only the in-memory limit applies. Every response carries `X-Robots-Tag: noindex, nofollow`. The API never accepts seeds, Q-Key signatures, or passphrases: request bodies use a strict field allowlist. Signing data is never served (DR-04).

## 10. Timekeeper worker and notifications

Implementation: `services/timekeeper` (`planNotifications` in `src/plan.ts`, `deliverDue` in `src/deliver.ts`, transports in `src/transport.ts`); subscriptions and target encryption in `services/db/src/subscriptions.ts` and `crypto.ts`.

- **Input:** confirmed `WithdrawRequested` rows in `vault_event`, read by `seq` after `worker_cursor`; the cursor advances in the same transaction as the jobs. Unconfirmed fast-path notices are deferred (DR-32).
- **Reference rules** (`services/db/src/rules.ts`): `all`, `newDestination` (no earlier canonical request of this vault used the destination), `amountAbove` (exact base-unit threshold per asset), `outsideHoursUtc` (`[start, end)` window). Inputs are validated strictly.
- **Jobs:** one outbox row per matching verified subscription per event (unique `(subscription_id, event_key)`), payload = public data and a deep link `/app/v/{chainId}/{vault}/withdrawals/{requestId}`.
- **Delivery:** claim with `FOR UPDATE SKIP LOCKED` and a lease (default 60 s); a crashed worker's job is reclaimed after the lease. Before sending, the job is re-checked: event removed by a reorg → `skipped/event_removed` (re-queued if the event returns); request cancelled, closed by Spill, or executed → `skipped/request_*`; subscriber gone → `skipped/unsubscribed`. An open request past its Drip is still delivered, labelled ready, because the owner can still Spill (DR-31). Failures retry with exponential backoff and jitter (base 30 s, max 1 h); after 8 attempts, or on a permanent transport error, the job is `dropped` and an alert is raised. Delivery is at-least-once; transports receive the idempotency key `event_key:subscription_id`.
- **Transports:** `LogTransport` (targets redacted), `MockTransport` (tests), and `TelegramTransport` (`src/telegram.ts`, Bot API `sendMessage`, link previews off). Telegram 400 and 403 (chat not found, bot blocked or removed) are permanent; 429, 5xx, timeouts, and network errors retry. The bot token sits in the request URL, so error messages are built from the HTTP status and Telegram's description only. The worker picks the transport from `TIMEKEEPER_TRANSPORT` (default `telegram` when `TELEGRAM_BOT_TOKEN` is set) and closes expired opt-ins every cycle (`expireStartTokens`).
- **Opt-in webhook (DR-44):** `POST /api/v1/telegram/webhook` (`apps/web/src/server/telegram.ts`). Telegram authenticates with the `X-Telegram-Bot-Api-Secret-Token` header registered through `setWebhook` (compared in constant time, 401 otherwise). Accepted commands: `/start <token>` in a private chat (link `?start=`) and `/start@<bot> <token>` in a group or supergroup (link `?startgroup=`, returned as `startGroupLink`); channels and bare group `/start` are ignored. The chat id becomes the target through `verifySubscription`; the bot replies with fixed English text (verified, expired, invalid, no token). Every authentic update gets 200 except a missing database (503, so Telegram retries). The web deployment needs `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and `SUBSCRIPTION_ENCRYPTION_KEY`; the operator registers the webhook with `services/timekeeper/src/telegram-webhook.ts set https://<web origin> <bot username>` (`info` and `delete` also available); the command stops when the token belongs to another bot. Testnet and mainnet share one bot (DR-44). A bot has one webhook, so registering the mainnet origin ends the testnet opt-in.
- **Flag:** when the bot's flag rules (`TIMEKEEPER_FLAG_RULES`, no `all`) match and `TIMEKEEPER_BOT_ADDRESS` is an active Timekeeper of the vault, one `timekeeper_action` row (`intent_recorded`) is written per request. Sending `flag` on-chain from an operator-held key is P3 work.
- **Failures:** a failed round (database or network) is logged and retried with backoff (max 60 s) and never ends the process, because the host restarts a crashed worker only a limited number of times (`runWorker` in `src/loop.ts`).
- **Privacy (AC-45):** targets are stored only after opt-in verification, only as AES-256-GCM ciphertext bound to the subscription id, and removed on unsubscribe; tokens are stored as SHA-256; logs and payloads never contain targets.

## 11. Optional relayer (DR-60, deferred)

The endpoint `POST /api/v1/relay` accepts Q-Key-signed action arguments and submits them from the relayer EOA. Because authority lives in the signature, the relayer cannot change the content. It needs rate limiting, a gas budget (Finance), and balance monitoring. It is not built before DR-60 is decided.

## 12. Environments

| Aspect | Dev | Demo | Testnet | Mainnet beta (step 3.6) |
| --- | --- | --- | --- | --- |
| Chain | anvil 31337 (optional fork) | none | Robinhood Chain testnet 46630 | Robinhood Chain 4663 |
| Contracts | local deployment on every start | — | `deployments/46630.json` | `deployments/4663.json` |
| Database | local PostgreSQL | — | schema `qeep` | schema `qeep_mainnet`, same Supabase project (DR-28) |
| Workers | local, log transport | — | active | active |
| Launch App | `/app` | `/demo/overview` | `/app` | `/app` |
| Banner | Dev | Simulation | Testnet | Beta + cap |
| Indexing | `noindex` | `noindex` (when hosted separately) | `noindex` | landing indexed |
| Beta gate/cap | off | — | off (or test) | on (DR-46) |
| QEEP token | — | — | — | **no token address** |

Configuration variables. Frontend (P1): `NEXT_PUBLIC_QEEP_ENV` (`dev` \| `demo` \| `testnet` \| `mainnet`), `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_ALLOW_INDEXING` (indexing is enabled only when this is `true` and `NEXT_PUBLIC_SITE_URL` is set), `NEXT_PUBLIC_SOCIAL_X`; P3: `NEXT_PUBLIC_CHAIN_ID`, `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_EXPLORER_URL`, `NEXT_PUBLIC_FACTORY_ADDRESS`. API (P2, `apps/web/.env.example`): `DATABASE_URL` (transaction pooler on serverless hosting), `DATABASE_SSL_CA` or `DATABASE_SSL_CA_FILE`, `QEEP_DB_SCHEMA`, `API_CHAIN_IDS`, `API_STALE_AFTER_SECONDS`, `API_STATUS_MAX_AGE_SECONDS`, `API_RATE_LIMIT_PER_MINUTE`, `TELEGRAM_BOT_USERNAME`. Services (P2, `services/.env.example`, loaded from `services/.env.local`): `DATABASE_URL` (direct or session connection), `DATABASE_SSL_CA_FILE`, `DATABASE_SSL_CA`, `QEEP_DB_SCHEMA`, `QEEP_DB_TARGET_CONFIRM`, `INDEXER_CHAIN_ID`, `INDEXER_FACTORY_ADDRESS`, `INDEXER_START_BLOCK`, `SUBSCRIPTION_ENCRYPTION_KEY`, `TIMEKEEPER_CHAIN_ID`, `TIMEKEEPER_BOT_ADDRESS`, `TIMEKEEPER_FLAG_RULES`, `TIMEKEEPER_POLL_MS`, `NOTIFY_LINK_ORIGIN`; P3: `TELEGRAM_BOT_TOKEN`. Secret values live only in a secret manager or in uncommitted local files.

## 13. SEO, indexing, caching, and security headers

**SEO ownership:** the Product Owner owns copy, titles, descriptions, and share images; the Lead Engineer implements metadata, sitemap, robots, and measurement (P1); the domain comes from DR-48.

| Route | Indexing | Rendering | Cache |
| --- | --- | --- | --- |
| `/` | index, canonical to the production domain | Static (SSG) | CDN, revalidated per deployment |
| `/how-it-works` | index | Static | CDN |
| `/demo/*` | `noindex, nofollow` | Static + client | CDN for the shell |
| `/app/*` | `noindex, nofollow` | Dynamic shell (CSP nonce) + client | Never cached |
| `/api/v1/*` | `X-Robots-Tag: noindex` | Dynamic | see section 9 |
| `/robots.txt` | Production: allow `/`, `/how-it-works`, disallow `/app`, `/demo`, `/api`; non-production: disallow all | Dynamic per environment | — |
| `/sitemap.xml` | Only `/` and `/how-it-works` | Static | — |
| `/opengraph-image` | — | Static | Immutable |

**Cache boundaries:** hashed assets are `immutable`; the service worker only caches the shell (DESIGN_SYSTEM.md section 14); RPC responses, vault API responses, preflight data, digests, and signatures are never cached in a CDN, the service worker, or `localStorage`. Q-Key material lives only in encrypted IndexedDB.

**Headers:** two Content-Security-Policies, both in `apps/web/src/config/csp.ts`:
- `/app/*` (opens the Q-Key): strict, built per request in `src/proxy.ts`. `script-src 'self'`, a nonce per request, hashes of the two inline scripts in `src/config/inlineScripts.ts`, and `'wasm-unsafe-eval'` for Argon2id. `connect-src` allows this origin, the RPC, the explorer, and the WalletConnect relay when a project ID is set; the WalletConnect telemetry host is blocked on purpose. These routes render per request, because a prerendered page cannot carry a nonce.
- Every other route is static HTML: `script-src 'self' 'unsafe-inline'`, because Next.js inlines page data without a nonce. Scripts still load only from this origin. Links between the two groups are full page loads, so the app never runs under the static policy.
- Both: `default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`. A new outside host (RPC provider, token icon source, wallet service) must be added there or the browser blocks it.

Also `Referrer-Policy: strict-origin-when-cross-origin`; a minimal `Permissions-Policy`; HSTS in production (sent by Vercel).

## 14. Test plan and evidence

| Layer | Tool | Coverage | Evidence |
| --- | --- | --- | --- |
| Contract unit | Foundry `forge test` | Every function, revert, event | EV-01..EV-04, EV-12..EV-24 |
| Fuzz | Foundry fuzz (≥ 10,000 runs in CI) | Bit flips in signature/proof/message, factory parameters, delays, extensions, amounts | EV-02, EV-06, EV-08, EV-12, EV-17, EV-20, EV-23 |
| Invariant | Foundry invariants with actor handlers (owner, cancel-only, Timekeeper, anyone, attacker EOA) | Section 4.10 | EV-04, EV-07, EV-16, EV-17, EV-21, EV-38 |
| Cross-language vectors | JSON vectors from the SDK, read by Solidity tests | Keys, leaves, root, proofs, digest, signatures | EV-05 |
| Fork | `forge test --fork-url` mainnet 4663 | Real Stock Tokens (DR-41) | EV-39 |
| Gas | `forge snapshot` + script to the README | Actions in AC-37 | EV-37 |
| Coverage | `forge coverage --report summary` | > 95% line/statement/branch/function in `contracts/src` | EV-38 |
| SDK | Vitest | keys, wots, message, storage, journal, sync | EV-05, EV-09, EV-11 |
| DB, indexer, worker, API | Vitest on PGlite by default; `pnpm test:supabase` runs the same suites on the Supabase schema `qeep_test` (P2); anvil (P3) | Migrations, constraints, encryption, reorgs, restarts, dedup, outbox, rules, API contract | EV-19, EV-31, EV-36, EV-45 |
| E2E | Playwright (anvil in CI; testnet for smoke tests) | Flows UF-01..UF-20, XS-01..XS-07 | EV-09..EV-11, EV-14, EV-25..EV-31, EV-35, EV-44 |
| Visual | Playwright screenshots vs prototype references | Landing, demo | EV-27 |
| Accessibility | axe-core in Playwright | All routes | EV-29 |
| SEO/PWA | Lighthouse CI, metadata check script | `/`, `/how-it-works`, `/app` | EV-32..EV-35, EV-46 |
| Claims | Prohibited-phrase grep script | Copy and metadata | EV-43 |

### 14.1 Mandatory defensive tests

| Area | Scenario |
| --- | --- |
| Retry | A request transaction fails on the network → the retry sends identical bytes; the first transaction actually landed → the retry reverts because the leaf is used, and the UI shows success from the chain |
| Retry | Wallet rejection → resend the same payload; after `validUntil` passes → a new signature with a new leaf, the old leaf stays reserved |
| Stale backup | Restoring an old backup after 5 leaves were used on another device → the first selected leaf is above `maxUsed + 16`; no used leaf is ever selected |
| Stale backup | Restoring an old Q-Key after a root rotation has applied → the SDK detects the different `keyEpoch` and refuses to sign |
| Concurrent use | Two tabs on the same device sign at the same time → a journal lock (Web Locks API) prevents two messages on one leaf |
| Concurrent use | Two requests with the same nonce are submitted → only one lands; the other reverts on the nonce |
| Concurrent use | Two executes for the same asset exceed the balance → the second reverts and the request stays `ready` |
| Permission limits | Every function is called by every actor (owner EOA, cancel-only, Timekeeper, Timekeeper pending removal, random address, factory owner) with results matching the matrix in PRD section 3 |
| Permission limits | A reserved leaf used for `REQUEST` or `ADD_ASSET` → revert |
| Deadlines | `execute` at `executeAfter − 1` / `executeAfter`; `cancel` at `executeAfter − 1` / `executeAfter`; `flag` at the same boundaries |
| Deadlines | Changes at `effectiveAt − 1` / `effectiveAt`; a Spill exactly at the `effectiveAt` of a Backup address change uses the new address |
| Deadlines | `validUntil` exactly, and one second past it |
| Tokens | Fee-on-transfer, tokens without a return value, tokens that revert on transfer, reentrant tokens, a Stock Token mock with a recipient allowlist |
| Spill | 16 assets with one gas-bomb token → the other assets are still sent |

## 15. Deployment, security review, and release

### 15.1 Testnet (P3)
1. Confirm the public chain parameters (DR-40), the provider access (DR-51), and the deployer keystore (DR-42).
2. `forge script script/Deploy.s.sol --rpc-url testnet --account qeep-testnet-deployer --broadcast --verify` (the keystore account name belongs to Head Dev).
3. Write `deployments/46630.json` (addresses, deployment block, commit, parameters).
4. Smoke test: create a vault, deposit, request, cancel, flag, execute, Spill on testnet.
5. Update the gas table in the README.
6. Hosted workers on Railway (DR-43), project `qeep-testnet`, same region as the database, one service per worker built from the repository root with Railpack. Each service points its config-as-code path at its own file: `services/indexer/railway.json` (start `pnpm --filter @qeep/indexer exec tsx src/cli.ts run`) and `services/timekeeper/railway.json` (start `pnpm --filter @qeep/timekeeper exec tsx src/cli.ts`). Both run one replica and restart on failure; the indexer must stay a single writer. On December 21, 2026 Railway did not apply the config-as-code path to a newly created service (it ran the root `pnpm start`, which is Next.js). Setting the build command `node --version` and the start command by hand in the service settings fixed both services. Variables come from `services/.env.example` and are set in the Railway dashboard only; `DATABASE_URL` uses the Supabase session pooler (IPv4), and `DATABASE_SSL_CA_FILE` resolves relative to the repository root. `RAILPACK_NODE_VERSION=22` pins Node 22, because the root `engines` range (`>=22.11.0`) would otherwise allow a newer major. The Timekeeper service needs `TELEGRAM_BOT_TOKEN` and `SUBSCRIPTION_ENCRYPTION_KEY` (the same key as the web deployment); without the token it falls back to the log transport, which marks jobs delivered, so it must not run that way against the shared `qeep` schema.
7. Live app on Vercel: `NEXT_PUBLIC_QEEP_ENV=testnet`, `NEXT_PUBLIC_CHAIN_ID=46630`, the public RPC and explorer URLs, and the WalletConnect project ID (DR-68). The landing then uses the Testnet copy of DESIGN_SYSTEM.md section 11 and Launch App opens `/app` (DR-11). Local end-to-end check before deploying: `pnpm --filter @qeep/web test:e2e:live` (anvil on 127.0.0.1 only).

**Build check.** `apps/web/next.config.ts` picks the factory from `deployments/<chainId>.json` (`src/config/deployment.ts`) and stops the build when testnet and mainnet values are mixed or the record is missing. Another factory is accepted only with an RPC on the same computer (a fork). Command-line tools read `services/.env.local`; `QEEP_ENV_FILE` selects another file, so the mainnet values live in `services/.env.mainnet.local`.

### 15.2 Mainnet rehearsal (steps 3.6.2 and 3.6.4)

1. The mainnet configuration contains no QEEP token address; no logic depends on one.
2. `contracts/script/fork-rehearsal.sh <mainnet RPC URL>` runs the real scripts against an anvil fork of 4663: refused broadcasts, Safe, factory, verification, every Safe action, vault smoke test, go-live order. Its records and logs never touch the deployment records.
3. `contracts/test/MainnetFork.t.sol` runs request, execute, and Spill with the real WETH, USDG, and Stock Tokens (AC-39), and repeats Spill and execute while the issuer blocks an address or pauses the tokens.
4. `FORK_RPC_URL=<mainnet RPC URL> pnpm --filter @qeep/web test:e2e:fork` rehearses the whole system on one fork (step 3.6.4). `apps/web/scripts/fork-e2e-server.ts` starts the scripts of item 2, a temporary PostgreSQL migrated into `qeep_mainnet`, the indexer and the Timekeeper with the mainnet settings, a stand-in for the Telegram Bot API, and a production build of the mainnet app. `e2e/fork.spec.ts` then runs the closed gate, a vault from the allowlisted wallet, the ETH limit, Stock Tokens and USDG, the Telegram opt-in and one notification, execute, a Spill while the issuer blocks the Backup address, the read model, a restore, and the go-live through the Safe. The mainnet RPC is only read, and every key is a throwaway value. The public RPC keeps state for somewhere between 5,000 and 20,000 blocks, so a fork is usable for about 10 minutes unless it already has the state it needs.

### 15.3 Security review
Checklist (reentrancy, access control, arithmetic, signatures, griefing, Spill gas limits, request/cancel ordering, reorgs and nonces), static analysis, manual review against the invariants in section 4.10, SDK review (crypto, storage, journal), threat model review. Contract part in step 3.6.2; the whole system before go-live (step 3.6.7).

### 15.4 Decisions that must be final before the mainnet deployment
The contracts cannot be changed after deployment: DR-12, DR-13, DR-14, DR-15, DR-16, DR-19, DR-20, DR-21, DR-22, and DR-72. The DR-46 values can still change for new vaults through the Safe.

### 15.5 Mainnet deployment and go-live (DR-73)
1. The user commits the source, creates the Safe, and deploys the factory with the gate on (`contracts/README.md`, "Mainnet deployment").
2. Verify the bytecode, the configuration, and the sources; publish the addresses and the gas table.
3. The Safe allowlists the smoke test wallet. The smoke test runs in the app with a private Q-Key and small amounts.
4. Monitoring: indexer lag, worker health, bot balance.
5. Go-live: the Safe sets the final cap, then turns the gate off.
6. Closeout: evidence stored, sign-off recorded, DR register updated, signer handover with `swapOwner`.

### 15.6 Inputs by owner

| Owner | Input |
| --- | --- |
| Product Owner | DR-11, DR-13 (values), DR-17, DR-25, DR-41, DR-46, DR-48, DR-50, new copy, release sign-off |
| Head Dev | DR-10..DR-24, DR-27, DR-40, DR-42, DR-49 |
| Legal | DR-47: claims, disclaimers, terms, notification privacy |
| Ops | DR-44, secret manager, monitoring |
| Finance | DR-43, DR-45, DR-46 (caps), relayer gas budget if DR-60 is opened |
| PM | DR-10, DR-26, DR-43, schedule |

## 16. Planned repository structure

```
/
├─ CLAUDE.md, PRD.md, USER_FLOWS.md, DESIGN_SYSTEM.md, ARCHITECTURE.md
├─ QEEP — Developer Brief.md, qeep-v2x1.html          (sources, never modified)
├─ pnpm-workspace.yaml, package.json                  (P1)
├─ apps/web/                                          (P1, P3)
├─ packages/sdk/                                      (P3: keys, wots, message, journal, sync, storage, test-vectors/)
├─ packages/abi/                                      (P3: generated ABI + enum mirrors, DR-37)
├─ contracts/  (foundry.toml, src/, test/, script/, scripts/, snapshots/)   (P3)
├─ services/db/, services/indexer/, services/timekeeper/ (P2; RPC source, Telegram, flag sender in P3)
└─ deployments/                                       (P3 step 3.5: 46630.json; step 3.6: 4663.json)
```
