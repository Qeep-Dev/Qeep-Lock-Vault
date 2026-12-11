CREATE TABLE "indexed_block" (
	"chain_id" integer NOT NULL,
	"number" bigint NOT NULL,
	"hash" text NOT NULL,
	"parent_hash" text NOT NULL,
	"timestamp" timestamp with time zone NOT NULL,
	CONSTRAINT "indexed_block_chain_id_number_pk" PRIMARY KEY("chain_id","number"),
	CONSTRAINT "indexed_block_hash_hash" CHECK ("hash" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "indexed_block_parent_hash_hash" CHECK ("parent_hash" ~ '^0x[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "indexer_checkpoint" (
	"chain_id" integer NOT NULL,
	"stream" text NOT NULL,
	"block_number" bigint NOT NULL,
	"block_hash" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "indexer_checkpoint_chain_id_stream_pk" PRIMARY KEY("chain_id","stream"),
	CONSTRAINT "indexer_checkpoint_block_hash_hash" CHECK ("block_hash" ~ '^0x[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "indexer_status" (
	"chain_id" integer PRIMARY KEY NOT NULL,
	"source_kind" text NOT NULL,
	"head_block" bigint NOT NULL,
	"safe_block" bigint NOT NULL,
	"indexed_block" bigint,
	"indexed_block_hash" text,
	"indexed_block_time" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "indexer_status_source_kind_enum" CHECK ("source_kind" IN ('fixture', 'rpc')),
	CONSTRAINT "indexer_status_indexed_block_hash_hash" CHECK ("indexed_block_hash" IS NULL OR "indexed_block_hash" ~ '^0x[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "notification_outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"subscription_id" uuid NOT NULL,
	"chain_id" integer NOT NULL,
	"vault" text NOT NULL,
	"request_id" numeric(78, 0) NOT NULL,
	"event_key" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"locked_until" timestamp with time zone,
	"last_error" text,
	"skip_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "notification_outbox_dedup" UNIQUE("subscription_id","event_key"),
	CONSTRAINT "notification_outbox_status_enum" CHECK ("status" IN ('queued', 'sending', 'sent', 'skipped', 'dropped')),
	CONSTRAINT "notification_outbox_vault_addr" CHECK ("vault" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "notification_outbox_attempts_nonneg" CHECK ("attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "notification_subscription" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chain_id" integer NOT NULL,
	"vault" text NOT NULL,
	"channel" text NOT NULL,
	"target_ciphertext" text,
	"target_key_id" text,
	"start_token_hash" text,
	"start_token_expires_at" timestamp with time zone,
	"management_token_hash" text NOT NULL,
	"rules" jsonb NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "notification_subscription_start_token_hash_unique" UNIQUE("start_token_hash"),
	CONSTRAINT "notification_subscription_channel_enum" CHECK ("channel" IN ('telegram', 'email', 'test')),
	CONSTRAINT "notification_subscription_vault_addr" CHECK ("vault" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "notification_subscription_target_after_verify" CHECK ("target_ciphertext" IS NULL OR "verified_at" IS NOT NULL),
	CONSTRAINT "notification_subscription_deleted_no_target" CHECK ("deleted_at" IS NULL OR "target_ciphertext" IS NULL),
	CONSTRAINT "notification_subscription_target_key" CHECK (("target_ciphertext" IS NULL) = ("target_key_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "pending_change" (
	"chain_id" integer NOT NULL,
	"vault" text NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"queued_block" bigint NOT NULL,
	"queued_tx" text NOT NULL,
	"queued_log_index" integer NOT NULL,
	"closed_by" text,
	"closed_tx" text,
	CONSTRAINT "pending_change_chain_id_vault_queued_tx_queued_log_index_pk" PRIMARY KEY("chain_id","vault","queued_tx","queued_log_index"),
	CONSTRAINT "pending_change_kind_enum" CHECK ("kind" IN ('BACKUP', 'ROOT', 'TK_ADD', 'TK_REMOVE', 'CANCEL_ADDR', 'ASSET_REMOVE')),
	CONSTRAINT "pending_change_status_enum" CHECK ("status" IN ('pending', 'cancelled', 'applied')),
	CONSTRAINT "pending_change_vault_addr" CHECK ("vault" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "pending_change_closed_by_addr" CHECK ("closed_by" IS NULL OR "closed_by" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "pending_change_queued_tx_hash" CHECK ("queued_tx" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "pending_change_closed_tx_hash" CHECK ("closed_tx" IS NULL OR "closed_tx" ~ '^0x[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "timekeeper_action" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"chain_id" integer NOT NULL,
	"vault" text NOT NULL,
	"request_id" numeric(78, 0) NOT NULL,
	"rule" text NOT NULL,
	"bot_address" text NOT NULL,
	"event_key" text NOT NULL,
	"status" text NOT NULL,
	"tx_hash" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timekeeper_action_once" UNIQUE("chain_id","vault","request_id"),
	CONSTRAINT "timekeeper_action_status_enum" CHECK ("status" IN ('intent_recorded', 'sent', 'failed')),
	CONSTRAINT "timekeeper_action_vault_addr" CHECK ("vault" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "timekeeper_action_bot_address_addr" CHECK ("bot_address" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "timekeeper_action_tx_hash_hash" CHECK ("tx_hash" IS NULL OR "tx_hash" ~ '^0x[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "vault" (
	"chain_id" integer NOT NULL,
	"address" text NOT NULL,
	"factory" text NOT NULL,
	"root" text NOT NULL,
	"creator" text NOT NULL,
	"backup" text NOT NULL,
	"cancel_addr" text,
	"default_drip_s" bigint NOT NULL,
	"key_epoch" bigint DEFAULT 0 NOT NULL,
	"request_epoch" bigint DEFAULT 0 NOT NULL,
	"leaves_used" integer DEFAULT 0 NOT NULL,
	"created_block" bigint NOT NULL,
	"created_tx" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_block" bigint NOT NULL,
	CONSTRAINT "vault_chain_id_address_pk" PRIMARY KEY("chain_id","address"),
	CONSTRAINT "vault_address_addr" CHECK ("address" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "vault_factory_addr" CHECK ("factory" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "vault_root_hash" CHECK ("root" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "vault_creator_addr" CHECK ("creator" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "vault_backup_addr" CHECK ("backup" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "vault_cancel_addr_addr" CHECK ("cancel_addr" IS NULL OR "cancel_addr" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "vault_created_tx_hash" CHECK ("created_tx" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "vault_default_drip_pos" CHECK ("default_drip_s" > 0),
	CONSTRAINT "vault_leaves_used_range" CHECK ("leaves_used" >= 0)
);
--> statement-breakpoint
CREATE TABLE "vault_event" (
	"seq" bigserial NOT NULL,
	"chain_id" integer NOT NULL,
	"stream" text NOT NULL,
	"block_number" bigint NOT NULL,
	"block_hash" text NOT NULL,
	"block_time" timestamp with time zone NOT NULL,
	"tx_hash" text NOT NULL,
	"log_index" integer NOT NULL,
	"address" text NOT NULL,
	"vault" text NOT NULL,
	"name" text NOT NULL,
	"args" jsonb NOT NULL,
	"removed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "vault_event_chain_id_tx_hash_log_index_pk" PRIMARY KEY("chain_id","tx_hash","log_index"),
	CONSTRAINT "vault_event_seq_unique" UNIQUE("seq"),
	CONSTRAINT "vault_event_stream_enum" CHECK ("stream" IN ('factory', 'vaults', 'erc20_in')),
	CONSTRAINT "vault_event_block_hash_hash" CHECK ("block_hash" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "vault_event_tx_hash_hash" CHECK ("tx_hash" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "vault_event_address_addr" CHECK ("address" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "vault_event_vault_addr" CHECK ("vault" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "vault_event_log_index_nonneg" CHECK ("log_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "vault_timekeeper" (
	"chain_id" integer NOT NULL,
	"vault" text NOT NULL,
	"address" text NOT NULL,
	"active" boolean NOT NULL,
	"updated_block" bigint NOT NULL,
	CONSTRAINT "vault_timekeeper_chain_id_vault_address_pk" PRIMARY KEY("chain_id","vault","address"),
	CONSTRAINT "vault_timekeeper_vault_addr" CHECK ("vault" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "vault_timekeeper_address_addr" CHECK ("address" ~ '^0x[0-9a-f]{40}$')
);
--> statement-breakpoint
CREATE TABLE "withdrawal_request" (
	"chain_id" integer NOT NULL,
	"vault" text NOT NULL,
	"request_id" numeric(78, 0) NOT NULL,
	"asset" text NOT NULL,
	"to_addr" text NOT NULL,
	"amount" numeric(78, 0) NOT NULL,
	"execute_after" timestamp with time zone NOT NULL,
	"epoch" bigint NOT NULL,
	"status" text NOT NULL,
	"extension_count" integer DEFAULT 0 NOT NULL,
	"flagged_by" text,
	"closed_by" text,
	"closed_via" text,
	"amount_sent" numeric(78, 0),
	"created_block" bigint NOT NULL,
	"created_log_index" integer NOT NULL,
	"created_tx" text NOT NULL,
	"closed_tx" text,
	"updated_block" bigint NOT NULL,
	CONSTRAINT "withdrawal_request_chain_id_vault_request_id_pk" PRIMARY KEY("chain_id","vault","request_id"),
	CONSTRAINT "withdrawal_request_status_enum" CHECK ("status" IN ('pending', 'cancelled', 'executed')),
	CONSTRAINT "withdrawal_request_closed_via_enum" CHECK ("closed_via" IS NULL OR "closed_via" IN ('qkey', 'cancel_addr', 'spill', 'execute')),
	CONSTRAINT "withdrawal_request_vault_addr" CHECK ("vault" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "withdrawal_request_asset_addr" CHECK ("asset" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "withdrawal_request_to_addr_addr" CHECK ("to_addr" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "withdrawal_request_flagged_by_addr" CHECK ("flagged_by" IS NULL OR "flagged_by" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "withdrawal_request_closed_by_addr" CHECK ("closed_by" IS NULL OR "closed_by" ~ '^0x[0-9a-f]{40}$'),
	CONSTRAINT "withdrawal_request_created_tx_hash" CHECK ("created_tx" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "withdrawal_request_closed_tx_hash" CHECK ("closed_tx" IS NULL OR "closed_tx" ~ '^0x[0-9a-f]{64}$'),
	CONSTRAINT "withdrawal_request_amount_nonneg" CHECK ("amount" >= 0 AND "request_id" >= 0),
	CONSTRAINT "withdrawal_request_amount_sent_nonneg" CHECK ("amount_sent" IS NULL OR "amount_sent" >= 0),
	CONSTRAINT "withdrawal_request_closed_consistent" CHECK (("status" = 'pending') = ("closed_via" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "worker_cursor" (
	"worker" text NOT NULL,
	"chain_id" integer NOT NULL,
	"last_seq" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "worker_cursor_worker_chain_id_pk" PRIMARY KEY("worker","chain_id")
);
--> statement-breakpoint
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_subscription_id_notification_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "notification_subscription"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_outbox_due_idx" ON "notification_outbox" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "notification_subscription_vault_idx" ON "notification_subscription" USING btree ("chain_id","vault");--> statement-breakpoint
CREATE INDEX "pending_change_vault_idx" ON "pending_change" USING btree ("chain_id","vault","kind","status");--> statement-breakpoint
CREATE INDEX "vault_root_idx" ON "vault" USING btree ("chain_id","root");--> statement-breakpoint
CREATE INDEX "vault_event_vault_order_idx" ON "vault_event" USING btree ("chain_id","vault","block_number","log_index");--> statement-breakpoint
CREATE INDEX "vault_event_block_idx" ON "vault_event" USING btree ("chain_id","block_number");--> statement-breakpoint
CREATE INDEX "vault_event_name_seq_idx" ON "vault_event" USING btree ("chain_id","name","seq");--> statement-breakpoint
CREATE INDEX "withdrawal_request_order_idx" ON "withdrawal_request" USING btree ("chain_id","vault","created_block","created_log_index");--> statement-breakpoint
CREATE INDEX "withdrawal_request_dest_idx" ON "withdrawal_request" USING btree ("chain_id","vault","to_addr");