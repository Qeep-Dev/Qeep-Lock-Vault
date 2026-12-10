/*
 * Contract for the live vault integration (P3). Phase 1 defines the states the UI must handle and a
 * status source that reports honestly that nothing is connected yet.
 *
 * Rule: live code (src/vault, src/components/live, src/app/(pages)/app) never imports src/demo.
 * The demo engine is a simulation and must not leak into live behavior. ESLint enforces this.
 */

/** Integration status shown at /app. Every value except `ready` disables chain and signing actions. */
export type LiveStatus =
  | { kind: 'pending-integration'; network: NetworkInfo }
  | { kind: 'offline'; network: NetworkInfo }
  | { kind: 'ready'; network: NetworkInfo };

export interface NetworkInfo {
  /** Display name, for example "Robinhood Chain testnet". Chain facts are unconfirmed until DR-40. */
  name: string;
  chainId: number | null;
  confirmed: boolean;
}

/** Cross-flow states from USER_FLOWS.md section 6 that every live view must render. */
export type CrossFlowState =
  | 'wrong-network' // XS-01
  | 'signing-rejected' // XS-02
  | 'stale-data' // XS-03
  | 'pending-confirmation' // XS-04
  | 'qkey-locked' // XS-05
  | 'qkey-missing' // XS-05
  | 'offline' // XS-06
  | 'rpc-failure'; // XS-07

/** Who is looking at a request. Decides which actions are enabled (AC-30). */
export type ViewerRole = 'owner' | 'cancel-only' | 'timekeeper' | 'anyone';

/** Transaction lifecycle stages (AC-26). */
export type TxStage = 'qkey-signing' | 'wallet' | 'submitted' | 'confirmed' | 'failed';
export const TX_STAGES: { stage: TxStage; label: string }[] = [
  { stage: 'qkey-signing', label: 'Q-Key signing' },
  { stage: 'wallet', label: 'Waiting for the wallet' },
  { stage: 'submitted', label: 'Submitted' },
  { stage: 'confirmed', label: 'Confirmed' },
];

/**
 * Read model a live vault source will provide in P3. Values used for signing are always read from the
 * chain right before signing, never from this model (DR-04).
 */
export interface LiveVaultSummary {
  chainId: number;
  address: `0x${string}`;
  keysLeft: number;
  keysTotal: number;
  defaultDripSeconds: number;
  backup: `0x${string}`;
  cancelOnly: `0x${string}` | null;
  timekeepers: `0x${string}`[];
  /** Block the data comes from, and whether the indexer lags the head (AC-31). */
  dataBlock: number;
  stale: boolean;
}
