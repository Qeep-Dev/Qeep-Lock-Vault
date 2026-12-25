/*
 * QEEP read model and operational tables (ARCHITECTURE.md section 7).
 *
 * Data classes:
 * - Rebuildable: indexer_checkpoint, indexed_block, indexer_status, vault_event, and every table derived
 *   from it (vault, vault_timekeeper, withdrawal_request, pending_change). The chain is authoritative;
 *   these rows can be dropped and refilled from logs.
 * - Operational: notification_subscription, notification_outbox, timekeeper_action, worker_cursor.
 *   They are not derivable from the chain and need independent persistence and backups.
 *
 * Conventions: every table carries chain_id; addresses and hashes are lowercase 0x hex text with CHECK
 * constraints; token amounts are numeric(78,0) (exact uint256); tables are unqualified and live in the
 * schema named by QEEP_DB_SCHEMA. No column ever holds a seed, Q-Key signature, passphrase, or private key.
 */
import { sql, type SQL } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const block = (name: string) => bigint(name, { mode: 'number' });
const uint256 = (name: string) => numeric(name, { precision: 78, scale: 0 });

const isAddr = (c: SQL) => sql`${c} ~ '^0x[0-9a-f]{40}$'`;
const isHash = (c: SQL) => sql`${c} ~ '^0x[0-9a-f]{64}$'`;
const col = (name: string) => sql.raw(`"${name}"`);
const addrCheck = (table: string, name: string, nullable = false) =>
  check(`${table}_${name}_addr`, nullable ? sql`${col(name)} IS NULL OR ${isAddr(col(name))}` : isAddr(col(name)));
const hashCheck = (table: string, name: string, nullable = false) =>
  check(`${table}_${name}_hash`, nullable ? sql`${col(name)} IS NULL OR ${isHash(col(name))}` : isHash(col(name)));
const inList = (table: string, name: string, values: readonly string[], nullable = false) =>
  check(
    `${table}_${name}_enum`,
    sql.raw(`${nullable ? `"${name}" IS NULL OR ` : ''}"${name}" IN (${values.map((v) => `'${v}'`).join(', ')})`),
  );

export const STREAMS = ['factory', 'vaults', 'erc20_in'] as const;
export const SOURCE_KINDS = ['fixture', 'rpc'] as const;
export const REQUEST_STATUS = ['pending', 'cancelled', 'executed'] as const;
export const CLOSED_VIA = ['qkey', 'cancel_addr', 'spill', 'execute'] as const;
export const CHANGE_KINDS = ['BACKUP', 'ROOT', 'TK_ADD', 'TK_REMOVE', 'CANCEL_ADDR', 'ASSET_REMOVE'] as const;
export const CHANGE_STATUS = ['pending', 'cancelled', 'applied'] as const;
export const OUTBOX_STATUS = ['queued', 'sending', 'sent', 'skipped', 'dropped'] as const;
export const CHANNELS = ['telegram', 'email', 'test'] as const;
export const TK_ACTION_STATUS = ['intent_recorded', 'sent', 'failed'] as const;

// ---------- Rebuildable: indexer state ----------

/** Last fully persisted block per stream. Written in the same transaction as the events it covers. */
export const indexerCheckpoint = pgTable(
  'indexer_checkpoint',
  {
    chainId: integer('chain_id').notNull(),
    stream: text('stream').notNull(),
    blockNumber: block('block_number').notNull(),
    blockHash: text('block_hash').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.chainId, t.stream] }), hashCheck('indexer_checkpoint', 'block_hash')],
);

/** Reorg window: hashes of the most recent indexed blocks (DR-27: last 256). */
export const indexedBlock = pgTable(
  'indexed_block',
  {
    chainId: integer('chain_id').notNull(),
    number: block('number').notNull(),
    hash: text('hash').notNull(),
    parentHash: text('parent_hash').notNull(),
    timestamp: ts('timestamp').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.number] }),
    hashCheck('indexed_block', 'hash'),
    hashCheck('indexed_block', 'parent_hash'),
  ],
);

/** Freshness feed for /api/v1/status and the sync banner (AC-31). source_kind=fixture marks simulated data. */
export const indexerStatus = pgTable(
  'indexer_status',
  {
    chainId: integer('chain_id').primaryKey(),
    sourceKind: text('source_kind').notNull(),
    headBlock: block('head_block').notNull(),
    safeBlock: block('safe_block').notNull(),
    indexedBlock: block('indexed_block'),
    indexedBlockHash: text('indexed_block_hash'),
    indexedBlockTime: ts('indexed_block_time'),
    updatedAt: ts('updated_at').notNull(),
  },
  () => [inList('indexer_status', 'source_kind', SOURCE_KINDS), hashCheck('indexer_status', 'indexed_block_hash', true)],
);

/**
 * Raw decoded logs, the source for every derived table. Event names and argument shapes come from the
 * compiled ABI (DR-29 reconciled in P3) and can still change until the mainnet deployment.
 * seq is the ingest order used as the worker cursor; removed=true marks logs that left the canonical chain.
 */
export const vaultEvent = pgTable(
  'vault_event',
  {
    seq: bigserial('seq', { mode: 'number' }).notNull().unique(),
    chainId: integer('chain_id').notNull(),
    stream: text('stream').notNull(),
    blockNumber: block('block_number').notNull(),
    blockHash: text('block_hash').notNull(),
    blockTime: ts('block_time').notNull(),
    txHash: text('tx_hash').notNull(),
    logIndex: integer('log_index').notNull(),
    address: text('address').notNull(),
    vault: text('vault').notNull(),
    name: text('name').notNull(),
    args: jsonb('args').notNull(),
    removed: boolean('removed').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.txHash, t.logIndex] }),
    index('vault_event_vault_order_idx').on(t.chainId, t.vault, t.blockNumber, t.logIndex),
    index('vault_event_block_idx').on(t.chainId, t.blockNumber),
    index('vault_event_name_seq_idx').on(t.chainId, t.name, t.seq),
    inList('vault_event', 'stream', STREAMS),
    hashCheck('vault_event', 'block_hash'),
    hashCheck('vault_event', 'tx_hash'),
    addrCheck('vault_event', 'address'),
    addrCheck('vault_event', 'vault'),
    check('vault_event_log_index_nonneg', sql`"log_index" >= 0`),
  ],
);

// ---------- Rebuildable: derived from vault_event ----------

export const vault = pgTable(
  'vault',
  {
    chainId: integer('chain_id').notNull(),
    address: text('address').notNull(),
    factory: text('factory').notNull(),
    root: text('root').notNull(),
    creator: text('creator').notNull(),
    backup: text('backup').notNull(),
    cancelAddr: text('cancel_addr'),
    defaultDripS: bigint('default_drip_s', { mode: 'number' }).notNull(),
    keyEpoch: bigint('key_epoch', { mode: 'number' }).notNull().default(0),
    requestEpoch: bigint('request_epoch', { mode: 'number' }).notNull().default(0),
    leavesUsed: integer('leaves_used').notNull().default(0),
    createdBlock: block('created_block').notNull(),
    createdTx: text('created_tx').notNull(),
    createdAt: ts('created_at').notNull(),
    updatedBlock: block('updated_block').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.address] }),
    index('vault_root_idx').on(t.chainId, t.root),
    addrCheck('vault', 'address'),
    addrCheck('vault', 'factory'),
    hashCheck('vault', 'root'),
    addrCheck('vault', 'creator'),
    addrCheck('vault', 'backup'),
    addrCheck('vault', 'cancel_addr', true),
    hashCheck('vault', 'created_tx'),
    check('vault_default_drip_pos', sql`"default_drip_s" > 0`),
    check('vault_leaves_used_range', sql`"leaves_used" >= 0`),
  ],
);

export const vaultTimekeeper = pgTable(
  'vault_timekeeper',
  {
    chainId: integer('chain_id').notNull(),
    vault: text('vault').notNull(),
    address: text('address').notNull(),
    active: boolean('active').notNull(),
    updatedBlock: block('updated_block').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.vault, t.address] }),
    addrCheck('vault_timekeeper', 'vault'),
    addrCheck('vault_timekeeper', 'address'),
  ],
);

/** Indexed withdrawal requests. "ready" is derived at read time from execute_after; the chain decides. */
export const withdrawalRequest = pgTable(
  'withdrawal_request',
  {
    chainId: integer('chain_id').notNull(),
    vault: text('vault').notNull(),
    requestId: uint256('request_id').notNull(),
    asset: text('asset').notNull(),
    toAddr: text('to_addr').notNull(),
    amount: uint256('amount').notNull(),
    executeAfter: ts('execute_after').notNull(),
    epoch: bigint('epoch', { mode: 'number' }).notNull(),
    status: text('status').notNull(),
    extensionCount: integer('extension_count').notNull().default(0),
    flaggedBy: text('flagged_by'),
    closedBy: text('closed_by'),
    closedVia: text('closed_via'),
    amountSent: uint256('amount_sent'),
    createdBlock: block('created_block').notNull(),
    createdLogIndex: integer('created_log_index').notNull(),
    createdTx: text('created_tx').notNull(),
    closedTx: text('closed_tx'),
    updatedBlock: block('updated_block').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.vault, t.requestId] }),
    index('withdrawal_request_order_idx').on(t.chainId, t.vault, t.createdBlock, t.createdLogIndex),
    index('withdrawal_request_dest_idx').on(t.chainId, t.vault, t.toAddr),
    inList('withdrawal_request', 'status', REQUEST_STATUS),
    inList('withdrawal_request', 'closed_via', CLOSED_VIA, true),
    addrCheck('withdrawal_request', 'vault'),
    addrCheck('withdrawal_request', 'asset'),
    addrCheck('withdrawal_request', 'to_addr'),
    addrCheck('withdrawal_request', 'flagged_by', true),
    addrCheck('withdrawal_request', 'closed_by', true),
    hashCheck('withdrawal_request', 'created_tx'),
    hashCheck('withdrawal_request', 'closed_tx', true),
    check('withdrawal_request_amount_nonneg', sql`"amount" >= 0 AND "request_id" >= 0`),
    check('withdrawal_request_amount_sent_nonneg', sql`"amount_sent" IS NULL OR "amount_sent" >= 0`),
    check('withdrawal_request_closed_consistent', sql`("status" = 'pending') = ("closed_via" IS NULL)`),
  ],
);

/** Queued sensitive changes (DR-21, proposal: application timing is open). */
export const pendingChange = pgTable(
  'pending_change',
  {
    chainId: integer('chain_id').notNull(),
    vault: text('vault').notNull(),
    kind: text('kind').notNull(),
    data: jsonb('data').notNull(),
    effectiveAt: ts('effective_at').notNull(),
    status: text('status').notNull(),
    queuedBlock: block('queued_block').notNull(),
    queuedTx: text('queued_tx').notNull(),
    queuedLogIndex: integer('queued_log_index').notNull(),
    closedBy: text('closed_by'),
    closedTx: text('closed_tx'),
  },
  (t) => [
    primaryKey({ columns: [t.chainId, t.vault, t.queuedTx, t.queuedLogIndex] }),
    index('pending_change_vault_idx').on(t.chainId, t.vault, t.kind, t.status),
    inList('pending_change', 'kind', CHANGE_KINDS),
    inList('pending_change', 'status', CHANGE_STATUS),
    addrCheck('pending_change', 'vault'),
    addrCheck('pending_change', 'closed_by', true),
    hashCheck('pending_change', 'queued_tx'),
    hashCheck('pending_change', 'closed_tx', true),
  ],
);

// ---------- Operational: not derivable from the chain ----------

/**
 * Notification opt-ins (AC-45). The delivery target (chat ID or email) is stored only after opt-in
 * verification, only as AES-256-GCM ciphertext, and is removed on unsubscribe. Tokens are stored as SHA-256.
 */
export const notificationSubscription = pgTable(
  'notification_subscription',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chainId: integer('chain_id').notNull(),
    vault: text('vault').notNull(),
    channel: text('channel').notNull(),
    targetCiphertext: text('target_ciphertext'),
    targetKeyId: text('target_key_id'),
    startTokenHash: text('start_token_hash').unique(),
    startTokenExpiresAt: ts('start_token_expires_at'),
    managementTokenHash: text('management_token_hash').notNull(),
    rules: jsonb('rules').notNull(),
    verifiedAt: ts('verified_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [
    index('notification_subscription_vault_idx').on(t.chainId, t.vault),
    inList('notification_subscription', 'channel', CHANNELS),
    addrCheck('notification_subscription', 'vault'),
    check('notification_subscription_target_after_verify', sql`"target_ciphertext" IS NULL OR "verified_at" IS NOT NULL`),
    check('notification_subscription_deleted_no_target', sql`"deleted_at" IS NULL OR "target_ciphertext" IS NULL`),
    check('notification_subscription_target_key', sql`("target_ciphertext" IS NULL) = ("target_key_id" IS NULL)`),
  ],
);

/** Durable notification jobs. One row per (subscription, event): the dedup key for AC-19. */
export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => notificationSubscription.id, { onDelete: 'cascade' }),
    chainId: integer('chain_id').notNull(),
    vault: text('vault').notNull(),
    requestId: uint256('request_id').notNull(),
    eventKey: text('event_key').notNull(),
    payload: jsonb('payload').notNull(),
    status: text('status').notNull(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('next_attempt_at').notNull(),
    lockedUntil: ts('locked_until'),
    lastError: text('last_error'),
    skipReason: text('skip_reason'),
    createdAt: ts('created_at').notNull().defaultNow(),
    sentAt: ts('sent_at'),
  },
  (t) => [
    unique('notification_outbox_dedup').on(t.subscriptionId, t.eventKey),
    index('notification_outbox_due_idx').on(t.status, t.nextAttemptAt),
    inList('notification_outbox', 'status', OUTBOX_STATUS),
    addrCheck('notification_outbox', 'vault'),
    check('notification_outbox_attempts_nonneg', sql`"attempts" >= 0`),
  ],
);

/** Timekeeper bot decisions. P2 records intents only; sending flag() on-chain is P3 work. */
export const timekeeperAction = pgTable(
  'timekeeper_action',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    chainId: integer('chain_id').notNull(),
    vault: text('vault').notNull(),
    requestId: uint256('request_id').notNull(),
    rule: text('rule').notNull(),
    botAddress: text('bot_address').notNull(),
    eventKey: text('event_key').notNull(),
    status: text('status').notNull(),
    txHash: text('tx_hash'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('timekeeper_action_once').on(t.chainId, t.vault, t.requestId),
    inList('timekeeper_action', 'status', TK_ACTION_STATUS),
    addrCheck('timekeeper_action', 'vault'),
    addrCheck('timekeeper_action', 'bot_address'),
    hashCheck('timekeeper_action', 'tx_hash', true),
  ],
);

/** Progress of workers that read vault_event, by ingest sequence. */
export const workerCursor = pgTable(
  'worker_cursor',
  {
    worker: text('worker').notNull(),
    chainId: integer('chain_id').notNull(),
    lastSeq: bigint('last_seq', { mode: 'number' }).notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.worker, t.chainId] })],
);

/**
 * Shared API rate limit counters (DR-33), one row per client and minute. `client` is a keyed hash, never an IP
 * address. Rows are deleted a few minutes after their window.
 */
export const apiRateWindow = pgTable(
  'api_rate_window',
  {
    client: text('client').notNull(),
    windowStart: ts('window_start').notNull(),
    hits: integer('hits').notNull(),
  },
  (t) => [primaryKey({ columns: [t.client, t.windowStart] }), index('api_rate_window_start_idx').on(t.windowStart)],
);
