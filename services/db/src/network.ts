/*
 * Mainnet data never shares a schema with another chain. The indexer and the Timekeeper worker call this before they
 * write anything, so a wrong DATABASE_URL stops the process instead of mixing the two.
 */
import { sql } from 'drizzle-orm';
import { rows, withTx, type DbHandle } from './client';

export const MAINNET_CHAIN_ID = 4663;

export async function assertChainIsolated(h: DbHandle, chainId: number): Promise<void> {
  const found = await withTx(
    h,
    (tx) =>
      rows<{ chain_id: number }>(
        tx,
        sql`SELECT chain_id FROM indexer_checkpoint UNION SELECT chain_id FROM indexer_status UNION SELECT chain_id FROM notification_subscription`,
      ),
    { readOnly: true },
  );
  const others = found.map((r) => Number(r.chain_id)).filter((id) => id !== chainId && (chainId === MAINNET_CHAIN_ID || id === MAINNET_CHAIN_ID));
  if (others.length) throw new Error(`This database schema already holds chain ${others.join(', ')}. Chain ${chainId} needs its own database.`);
}
