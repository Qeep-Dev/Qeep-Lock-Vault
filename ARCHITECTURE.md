# ARCHITECTURE — QEEP

QEEP technical architecture for the MVP: components, data, contracts, SDK, database, API, indexer, workers, environments, SEO and caching, test plan, deployment, and audit. Requirements are in PRD.md; `DR-xx` decisions are in CLAUDE.md. Values with the status *Assumed* in the register may change before the audit freeze.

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
| PostgreSQL | `services/db` | Read model, subscriptions, outbox | Become the source of truth |
| API | `apps/web/app/api/v1` | Read endpoints, indexer status, subscriptions (DR-23) | Any endpoint that accepts key material |
| Indexer | `services/indexer` | Log ingestion, checkpoints, reorgs, derived tables | Write to the chain |
| Timekeeper worker | `services/timekeeper` | Rule evaluation, notifier, sending `flag` | Hold a Q-Key; cancel; execute |
| Relayer (optional) | `services/relayer` | Forwards Q-Key-signed transactions | Modify payloads (impossible without invalidating the signature) |

## 3. Data ownership

| Category | Data | Nature |
| --- | --- | --- |
| **Canonical on-chain** | Root and `pubSeed`, leaf bitmap per key epoch, nonce, request epoch, default Drip, Backup address, cancel-only address, Timekeepers, asset registry, requests (asset, destination, amount, `executeAfter`, status), pending changes, balances | The only source of truth |
| **Rebuildable** | Every PostgreSQL table derived from events (vaults, requests, changes, activity), vault list per root, indexer status | Can be dropped and refilled from logs without information loss |
| **Server-owned, non-canonical** | Notification subscriptions (encrypted), outbox, bot action log | Operational data; losing it only affects notifications |
| **Device only** | Q-Key seed (encrypted), tree cache, leaf journal, passphrase (never stored), Q-Key backup (a file the user owns) | Never sent to QEEP servers |

## 4. Contracts

Status note: this section is a draft for the P3 contract workstream. Behavior that depends on DR-14 (Spill partial failure, asset registry), DR-15 (message format), DR-16 (reserved leaves), DR-21 (effective timing of configuration changes), and DR-22 (cancel-only power over pending changes) is a proposal until decided in CLAUDE.md section 10. The frontend must not present it as final live behavior.

### 4.1 Contract boundaries

- **`WotsVerifier` (internal library):** WOTS+ and Merkle proof verification. Pure, no storage.
- **`QVault` (implementation, cloned):** assets, requests, changes, registry, leaf bitmap. Not upgradeable, no owner (DR-19).
- **`QVaultFactory`:** deploys clones, stores the implementation, the default asset list, the beta gate, and caps. The owner (multisig) can only change the beta gate, the cap for new vaults, and the default asset list for new vaults.

Dependencies: OpenZeppelin `Clones`, `SafeERC20`, `ReentrancyGuard` (versions pinned in the P3 contract workstream).

### 4.2 Constants

`TREE_HEIGHT = 10`, `LEAVES = 1024`, `WOTS_W = 16`, `WOTS_LEN = 67`, `MIN_DRIP = 1 hours`, `MAX_DELAY = 7 days`, `MAX_TIMEKEEPERS = 3`, `TK_MAX_EXT = 8 hours`, `MAX_ASSETS = 16`, `RESERVED_LEAVES = 8`, `SPILL_TRANSFER_GAS = 100_000` (Assumed, measured in P3).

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
function cancelChangeByAddress(uint8 kind) external;           // cancel-only address (DR-22)
function flag(uint256 requestId, uint64 extension) external;   // Timekeeper (DR-13)
function execute(uint256 requestId) external;                  // anyone, after executeAfter

// Views
function currentConfig() external view returns (Config memory);  // lazily applies due changes (DR-21, proposal: timing mechanism open)
function isLeafUsed(uint32 leafIndex) external view returns (bool);
function request(uint256 requestId) external view returns (Request memory);
function nonce() external view returns (uint64);
```

`asset = address(0)` means ETH. Change `kind`: `BACKUP`, `ROOT`, `TK_ADD`, `TK_REMOVE`, `CANCEL_ADDR`, `ASSET_REMOVE`.

### 4.4 Events

| Contract | Event |
| --- | --- |
| Factory | `VaultCreated(address indexed vault, bytes32 indexed root, address indexed creator, address backup, address cancelAddr, uint64 defaultDrip, address[] timekeepers)` |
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
2. For each chain `i`, continue `sig[i]` for `15 − digit[i]` steps with `F(pubSeed, adrs(keyEpoch, leaf, i, step), x)`.
3. Leaf = `keccak256(pubSeed ‖ leafAdrs ‖ pk_0 … pk_66)`.
4. Climb 10 levels using `proof` and the bits of `leafIndex`; compare with the active root.
5. Mark the bitmap; reject when already used (AC-07). For `leafIndex ≥ LEAVES − RESERVED_LEAVES`, only `SPILL`, `CANCEL`, and `QUEUE_CHANGE(ROOT)` are accepted (DR-16).

Calldata size per Q-Key action: 67×32 + 10×32 + overhead ≈ 2.5 KB. The Orbit L1 data cost is measured in P3 (AC-37).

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
- **Stolen cancel-only address:** the attacker can only cancel (griefing); the owner replaces the cancel-only address through `MAX_DELAY`.
- **Malicious Timekeeper:** at most +8 hours per request; the owner removes it through `MAX_DELAY`.
- **Q-Key lost without a backup:** funds cannot be moved. Mitigation: a mandatory backup during setup (AC-09). Social recovery is deferred (DR-66).

### 4.9 Beta cap in the contract (DR-20)

The factory copies `ethCap` and `capUntil` into the vault at creation. `receive()` reverts when `address(this).balance > ethCap` and `block.timestamp < capUntil`. Beta gate: `createVault` checks the creator allowlist when the gate is active. ERC-20 tokens are not capped on-chain (see PRD AC-40).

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

## 7. Minimal database schema (PostgreSQL)

One database per environment. Every table includes `chain_id`. Versioned migrations with drizzle-kit (DR-24), run explicitly by an operator.

```sql
CREATE TABLE indexer_checkpoint (
  chain_id      integer     NOT NULL,
  stream        text        NOT NULL,          -- 'factory' | 'vaults' | 'erc20_in'
  block_number  bigint      NOT NULL,
  block_hash    bytea       NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, stream)
);

CREATE TABLE indexed_block (                    -- reorg window, last 256 blocks
  chain_id     integer NOT NULL,
  number       bigint  NOT NULL,
  hash         bytea   NOT NULL,
  parent_hash  bytea   NOT NULL,
  timestamp    timestamptz NOT NULL,
  PRIMARY KEY (chain_id, number)
);

CREATE TABLE vault_event (                      -- raw log, source for all derived tables
  chain_id      integer NOT NULL,
  block_number  bigint  NOT NULL,
  block_hash    bytea   NOT NULL,
  tx_hash       bytea   NOT NULL,
  log_index     integer NOT NULL,
  address       bytea   NOT NULL,
  vault         bytea   NOT NULL,
  name          text    NOT NULL,
  args          jsonb   NOT NULL,
  removed       boolean NOT NULL DEFAULT false,
  PRIMARY KEY (chain_id, tx_hash, log_index)
);
CREATE INDEX ON vault_event (chain_id, vault, block_number, log_index);

CREATE TABLE vault (
  chain_id integer NOT NULL, address bytea NOT NULL,
  root bytea NOT NULL, creator bytea NOT NULL,
  backup bytea NOT NULL, cancel_addr bytea, default_drip_s integer NOT NULL,
  created_block bigint NOT NULL, created_tx bytea NOT NULL,
  PRIMARY KEY (chain_id, address)
);
CREATE INDEX ON vault (chain_id, root);

CREATE TABLE vault_timekeeper (
  chain_id integer NOT NULL, vault bytea NOT NULL, address bytea NOT NULL,
  active boolean NOT NULL,
  PRIMARY KEY (chain_id, vault, address)
);

CREATE TABLE withdrawal_request (
  chain_id integer NOT NULL, vault bytea NOT NULL, request_id numeric NOT NULL,
  asset bytea NOT NULL, to_addr bytea NOT NULL, amount numeric NOT NULL,
  execute_after timestamptz NOT NULL, epoch bigint NOT NULL,
  status text NOT NULL,              -- pending | cancelled | executed (ready is derived from time)
  extended_by bytea, closed_by bytea,
  closed_via text,                   -- qkey | cancel_addr | spill | execute
  created_tx bytea NOT NULL, closed_tx bytea,
  PRIMARY KEY (chain_id, vault, request_id)
);

CREATE TABLE pending_change (
  chain_id integer NOT NULL, vault bytea NOT NULL, kind text NOT NULL,
  data jsonb NOT NULL, effective_at timestamptz NOT NULL,
  status text NOT NULL,              -- pending | cancelled | applied
  queued_tx bytea NOT NULL,
  PRIMARY KEY (chain_id, vault, kind, queued_tx)
);

CREATE TABLE notification_subscription (
  id uuid PRIMARY KEY, chain_id integer NOT NULL, vault bytea NOT NULL,
  channel text NOT NULL,             -- 'telegram' | 'email'
  target_ciphertext bytea NOT NULL,  -- encrypted with server key, never logged
  rules jsonb NOT NULL, verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);

CREATE TABLE notification_outbox (
  id bigserial PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES notification_subscription(id),
  event_key text NOT NULL,           -- chainId:txHash:logIndex
  status text NOT NULL,              -- queued | sent | failed | dropped
  attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL,
  sent_at timestamptz,
  UNIQUE (subscription_id, event_key)
);

CREATE TABLE timekeeper_action (
  id bigserial PRIMARY KEY, chain_id integer NOT NULL, vault bytea NOT NULL,
  request_id numeric NOT NULL, rule text NOT NULL,
  tx_hash bytea, status text NOT NULL, attempts integer NOT NULL DEFAULT 0,
  UNIQUE (chain_id, vault, request_id)
);
```

**Isolation:** separate databases for Dev, Testnet, and Mainnet. Separate roles: `qeep_indexer` (writes event and derived tables), `qeep_api` (reads, writes subscriptions), `qeep_worker` (reads, writes outbox and actions). The encryption key for notification targets is stored in the hosting secret manager, not in the database.

## 8. Indexer

- **Streams:** `factory` (`VaultCreated`), `vaults` (all vault events by topic0, filtered to known vaults), `erc20_in` (`Transfer` logs with topic2 = vault address, batched by address).
- **Confirmation:** process up to the `safe` tag (fallback `latest − 20`); newer events are served as unconfirmed (DR-27).
- **Checkpoints:** each block batch is written in one database transaction together with events, derived rows, and the checkpoint. A restart resumes from the checkpoint.
- **Reorgs:** before each batch, check the first block's `parent_hash` against `indexed_block`. On a mismatch, walk back to the common ancestor, mark later events `removed = true`, rebuild derived rows for the affected vaults from `vault_event` (ordered by `block_number, log_index`), then continue.
- **Retries:** RPC errors use exponential backoff with jitter (max 60 seconds); batches shrink automatically when the RPC rejects large log ranges.
- **Deduplication:** primary key `(chain_id, tx_hash, log_index)` and `INSERT … ON CONFLICT DO NOTHING`; the outbox is unique per `(subscription_id, event_key)`.
- **Full rebuild:** the command `pnpm --filter indexer rebuild --chain <id>` clears derived tables and replays from `vault_event` or from the factory deployment block.
- **Lag:** `GET /api/v1/status` returns `headBlock`, `safeBlock`, `indexedBlock`, `lagSeconds`. Alert when lag > 5 minutes.
- **Beta cap:** after each batch, check vault balances against the cap and alert the operator (AC-40).

## 9. API (`/api/v1`, read)

| Method and path | Content | Cache |
| --- | --- | --- |
| `GET /status` | `chainId`, `headBlock`, `safeBlock`, `indexedBlock`, `lagSeconds` | `max-age=5` |
| `GET /vaults?chainId&root=0x…` | Vaults with a given root (restore, UF-06) | `no-store` |
| `GET /vaults/:chainId/:address` | Indexed configuration, number of open requests | `no-store` |
| `GET /vaults/:chainId/:address/requests?status&cursor` | Request list | `no-store` |
| `GET /vaults/:chainId/:address/requests/:id` | Indexed request detail | `no-store` |
| `GET /vaults/:chainId/:address/changes` | Pending and historical changes | `no-store` |
| `GET /vaults/:chainId/:address/activity?cursor` | Activity (deposit, request, cancel, flag, execute, spill, change) | `no-store` |
| `POST /subscriptions` | Creates an unverified subscription; returns a one-time Telegram start link | `no-store` |
| `DELETE /subscriptions/:id` | Unsubscribe (with a management token) | `no-store` |

Responses include `indexedBlock` so the UI can judge freshness. Pagination uses a `(block_number, log_index)` cursor. Rate limited per IP. The API never accepts seeds, Q-Key signatures, or passphrases.

## 10. Timekeeper worker and notifications

- **Input:** confirmed `WithdrawRequested` events from the read model, plus `latest` events for fast notifications marked "unconfirmed".
- **Reference rules:** a destination this vault has never used; an amount above a per-asset threshold; a request outside configured hours.
- **Notifications:** outbox → Telegram transport (DR-26). Content: shortened vault, asset, amount, shortened destination, ready time, deep link. Retries with backoff, max 8 attempts, then `dropped` with an alert.
- **Flag:** when a rule matches and the bot address is a Timekeeper of the vault, send `flag` once (unique per request). The bot key is an ECDSA key owned by the Timekeeper operator and stored in a secret manager; its power is limited to `flag`.
- **Privacy:** targets are encrypted; opt-in is verified through the start link; targets are deleted on unsubscribe; logs never contain targets; message content is public data only.

## 11. Optional relayer (DR-60, deferred)

The endpoint `POST /api/v1/relay` accepts Q-Key-signed action arguments and submits them from the relayer EOA. Because authority lives in the signature, the relayer cannot change the content. It needs rate limiting, a gas budget (Finance), and balance monitoring. It is not built before DR-60 is decided.

## 12. Environments

| Aspect | Dev | Demo | Testnet | Mainnet Pre-Token |
| --- | --- | --- | --- | --- |
| Chain | anvil 31337 (optional fork) | none | Robinhood Chain testnet 46630 | Robinhood Chain 4663 |
| Contracts | local deployment on every start | — | `deployments/46630.json` | `deployments/4663.json` |
| Database | local PostgreSQL | — | Testnet DB | Mainnet DB |
| Workers | local, log transport | — | active | active |
| Launch App | `/app` | `/demo/overview` | `/app` | `/app` |
| Banner | Dev | Simulation | Testnet | Beta + cap |
| Indexing | `noindex` | `noindex` (when hosted separately) | `noindex` | landing indexed |
| Beta gate/cap | off | — | off (or test) | on (DR-46) |
| QEEP token | — | — | — | **no token address** |

Configuration variables (P1 implements the frontend subset; the rest are named in P2/P3): `NEXT_PUBLIC_QEEP_ENV` (`dev` \| `demo` \| `testnet` \| `mainnet`), `NEXT_PUBLIC_CHAIN_ID`, `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_EXPLORER_URL`, `NEXT_PUBLIC_FACTORY_ADDRESS`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_ALLOW_INDEXING` (indexing is enabled only when this is `true` and `NEXT_PUBLIC_SITE_URL` is set), `DATABASE_URL`, `INDEXER_START_BLOCK`, `SUBSCRIPTION_ENCRYPTION_KEY`, `TELEGRAM_BOT_TOKEN`. Secret values live only in a secret manager or in uncommitted local files.

## 13. SEO, indexing, caching, and security headers

**SEO ownership:** the Product Owner owns copy, titles, descriptions, and share images; the Lead Engineer implements metadata, sitemap, robots, and measurement (P1); the domain comes from DR-48.

| Route | Indexing | Rendering | Cache |
| --- | --- | --- | --- |
| `/` | index, canonical to the production domain | Static (SSG) | CDN, revalidated per deployment |
| `/how-it-works` | index | Static | CDN |
| `/demo/*` | `noindex, nofollow` | Static + client | CDN for the shell |
| `/app/*` | `noindex, nofollow` | Static shell + client | The shell may be cached; data never |
| `/api/v1/*` | `X-Robots-Tag: noindex` | Dynamic | see section 9 |
| `/robots.txt` | Production: allow `/`, `/how-it-works`, disallow `/app`, `/demo`, `/api`; non-production: disallow all | Dynamic per environment | — |
| `/sitemap.xml` | Only `/` and `/how-it-works` | Static | — |
| `/opengraph-image` | — | Static | Immutable |

**Cache boundaries:** hashed assets are `immutable`; the service worker only caches the shell (DESIGN_SYSTEM.md section 14); RPC responses, vault API responses, preflight data, digests, and signatures are never cached in a CDN, the service worker, or `localStorage`. Q-Key material lives only in encrypted IndexedDB.

**Headers:** CSP `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `connect-src 'self'` + RPC/explorer origins per environment, `frame-ancestors 'none'`; `Referrer-Policy: strict-origin-when-cross-origin`; a minimal `Permissions-Policy`; HSTS in production.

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
| Indexer/worker | Vitest + recorded event fixtures + test PostgreSQL (P2); anvil (P3) | Reorgs, restarts, dedup, outbox, rules | EV-19, EV-36 |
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

## 15. Deployment, audit, and release

### 15.1 Testnet (P3)
1. Confirm the public chain parameters (DR-40), the provider access (DR-51), and the deployer keystore (DR-42).
2. `forge script script/Deploy.s.sol --rpc-url testnet --account qeep-testnet-deployer --broadcast --verify` (the keystore account name belongs to Head Dev).
3. Write `deployments/46630.json` (addresses, deployment block, commit, parameters).
4. Smoke test: create a vault, deposit, request, cancel, flag, execute, Spill on testnet.
5. Update the gas table in the README.

### 15.2 Mainnet rehearsal, independent of the token CA
1. The Mainnet Pre-Token configuration contains no QEEP token address; no logic depends on one.
2. Run the same deployment script against a mainnet fork (`anvil --fork-url <mainnet RPC>`), with a simulated signer and the final beta parameters (DR-46).
3. Run the full E2E suite against that fork, including real Stock Tokens (AC-39).
4. Compare the bytecode with the audited commit.
5. Broadcast the mainnet dry run only after sign-off (CLAUDE.md section 8) with the DR-49 signers.

### 15.3 Internal audit (P4)
Checklist (reentrancy, access control, arithmetic, signatures, griefing, Spill gas DoS, request/cancel front-running, reorgs and nonces), static analysis (Slither, Aderyn), manual review against the invariants in section 4.10, SDK review (crypto, storage, journal), threat model review.

### 15.4 External audit
Vendor and budget from DR-45. Scope: `contracts/src`, `packages/sdk` (crypto and storage), the WOTS+ specification (DR-15). The user tags the freeze commit. Findings are fixed, re-reviewed, and the report is published before the mainnet beta.

**Decisions that must be final before the audit freeze:** DR-12, DR-13, DR-14, DR-15, DR-16, DR-19, DR-20, DR-21, DR-22, the DR-46 values, and the Stock Token behavior from DR-41.

### 15.5 Mainnet beta and closeout
1. Deploy with the DR-49 signers; factory owner = multisig.
2. Enable the beta gate and cap (DR-20, DR-46).
3. Verify the contracts, publish addresses, the audit report, and the gas table.
4. Launch the bug bounty (DR-45) and monitoring (indexer lag, cap alerts, bot balance).
5. Closeout: the P4 AC checklist is green, evidence is stored, sign-off is recorded, the DR register is updated.

### 15.6 Inputs by owner

| Owner | Input |
| --- | --- |
| Product Owner | DR-11, DR-13 (values), DR-17, DR-25, DR-41, DR-46, DR-48, DR-50, new copy, release sign-off |
| Head Dev | DR-10..DR-24, DR-27, DR-40, DR-42, DR-49, audit freeze |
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
├─ packages/sdk/                                      (P3)
├─ contracts/  (foundry.toml, src/, test/, script/)   (P3; may start early, DR-10)
├─ services/db/, services/indexer/, services/timekeeper/ (P2, P3)
└─ deployments/                                       (P3, P4)
```
