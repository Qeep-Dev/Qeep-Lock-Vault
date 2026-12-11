/*
 * The only place that knows the event ABI shape. Turns raw logs into normalized events:
 * addresses and hashes lowercase hex, integers as decimal strings, enums as names (@qeep/abi enums).
 */
import { decodeAbiParameters, decodeEventLog, type Abi } from 'viem';
import { CANCEL_VIA_BY_ID, CHANGE_KIND_BY_ID, ERC20_EVENTS, FACTORY_EVENTS, LEAF_ACTION_BY_ID, VAULT_EVENTS } from './abi';
import type { RawLog } from './source';

export type Stream = 'factory' | 'vaults' | 'erc20_in';

export interface DecodedEvent {
  stream: Stream;
  name: string;
  /** The vault this event belongs to (created vault, emitting vault, or deposit recipient). */
  vault: string;
  args: Record<string, unknown>;
  log: RawLog;
}

const ABI_BY_STREAM: Record<Stream, Abi> = { factory: FACTORY_EVENTS, vaults: VAULT_EVENTS, erc20_in: ERC20_EVENTS };

function normalize(v: unknown): unknown {
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'string') return v.startsWith('0x') ? v.toLowerCase() : v;
  if (Array.isArray(v)) return v.map(normalize);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalize(x)]));
  return v;
}

/** ChangeQueued payload encoding (QVault._validateChange): abi.encode(address) or, for ROOT, abi.encode(bytes32 root, bytes32 pubSeed). */
export function decodeChangeData(kind: string, data: `0x${string}`): Record<string, unknown> {
  try {
    if (kind === 'ROOT') {
      const [root, pubSeed] = decodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], data);
      return { raw: data, root: root.toLowerCase(), pubSeed: pubSeed.toLowerCase() };
    }
    const [address] = decodeAbiParameters([{ type: 'address' }], data);
    return { raw: data, address: address.toLowerCase() };
  } catch {
    return { raw: data, decoded: null };
  }
}

export function decodeLog(stream: Stream, log: RawLog): DecodedEvent | null {
  let decoded: { eventName: string; args: unknown };
  try {
    decoded = decodeEventLog({ abi: ABI_BY_STREAM[stream], data: log.data, topics: log.topics as [`0x${string}`, ...`0x${string}`[]], strict: true });
  } catch {
    return null; // Unknown or malformed log: ignored, never guessed.
  }
  const args = normalize(decoded.args) as Record<string, unknown>;
  const name = decoded.eventName;
  if (name === 'WithdrawCancelled') args.via = CANCEL_VIA_BY_ID[Number(args.via)] ?? `unknown_${args.via}`;
  if (name === 'LeafUsed') args.action = LEAF_ACTION_BY_ID[Number(args.action)] ?? `unknown_${args.action}`;
  if (name === 'ChangeQueued' || name === 'ChangeCancelled' || name === 'ChangeApplied') {
    args.kind = CHANGE_KIND_BY_ID[Number(args.kind)] ?? `unknown_${args.kind}`;
    if (name === 'ChangeQueued') args.data = decodeChangeData(String(args.kind), args.data as `0x${string}`);
  }
  const vault = name === 'VaultCreated' ? (args.vault as string) : name === 'Transfer' ? (args.to as string) : log.address.toLowerCase();
  return { stream, name, vault, args, log };
}
