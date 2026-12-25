/*
 * Q-Key secret handling (DR-18, Assumed). The only module that creates or reveals a plaintext seed.
 * Passphrase → Argon2id (WASM, ≥ 64 MiB, t = 3) → AES-256-GCM (WebCrypto). The backup file header is bound
 * to the ciphertext as additional authenticated data, so editing the header breaks decryption.
 * The IndexedDB adapter and the in-memory unlock timer belong to the live app (P3 step 3.5).
 */
import { argon2id } from 'hash-wasm';
import { bytesToHex, hexToBytes, type Address, type Hex } from 'viem';
import type { JournalState } from './journal';

export interface KdfParams {
  alg: 'argon2id';
  /** Memory in KiB. */
  m: number;
  t: number;
  p: number;
  salt: Hex;
}

export const DEFAULT_KDF = { m: 64 * 1024, t: 3, p: 1 } as const;
export const MIN_KDF = { m: 64 * 1024, t: 3 } as const;

export interface QKeyBackupV1 {
  version: 1;
  /**
   * The only chain this Q-Key may sign on. A one-time key must never sign on two chains. Backups made before this
   * field existed lack it; see `backupChainId`.
   */
  chainId?: number;
  kdf: KdfParams;
  cipher: { alg: 'AES-256-GCM'; iv: Hex };
  ciphertext: Hex;
  vaults: { chainId: number; address: Address }[];
  createdAt: string;
}

/** Backups without a chain id were made only while the app ran on testnet 46630. */
export const backupChainId = (b: Pick<QKeyBackupV1, 'version' | 'chainId'>): number => b.chainId ?? 46630;

export interface QKeySecret {
  seed: Uint8Array;
  keyEpoch: bigint;
  journal: JournalState | null;
}

export class WrongPassphraseError extends Error {
  constructor() {
    super('The passphrase is wrong or the Q-Key backup file is damaged');
    this.name = 'WrongPassphraseError';
  }
}

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('WebCrypto is unavailable');
  return s;
};

const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** New Q-Key seed from the platform CSPRNG. */
export const generateSeed = (): Uint8Array => random(32);

async function deriveKey(passphrase: string, kdf: KdfParams): Promise<CryptoKey> {
  if (passphrase.length < 1) throw new Error('passphrase required');
  const raw = await argon2id({
    password: passphrase,
    salt: hexToBytes(kdf.salt),
    parallelism: kdf.p,
    iterations: kdf.t,
    memorySize: kdf.m,
    hashLength: 32,
    outputType: 'binary',
  });
  return subtle().importKey('raw', raw as Uint8Array<ArrayBuffer>, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

const header = (b: Omit<QKeyBackupV1, 'ciphertext'>) => new TextEncoder().encode(JSON.stringify([b.version, b.kdf, b.cipher, b.vaults, b.createdAt, ...(b.chainId === undefined ? [] : [b.chainId])]));

function serialize(s: QKeySecret): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ seed: bytesToHex(s.seed), keyEpoch: s.keyEpoch.toString(), journal: s.journal }));
}

/**
 * Encrypts the seed, key epoch, and leaf journal for one chain. `kdf` overrides are for tests only;
 * production callers must keep at least MIN_KDF.
 */
export async function exportBackup(
  secret: QKeySecret,
  passphrase: string,
  { chainId, vaults = [] }: { chainId: number; vaults?: QKeyBackupV1['vaults'] },
  kdf: Partial<Pick<KdfParams, 'm' | 't' | 'p'>> & { allowWeak?: boolean } = {},
): Promise<QKeyBackupV1> {
  const params: KdfParams = { alg: 'argon2id', m: kdf.m ?? DEFAULT_KDF.m, t: kdf.t ?? DEFAULT_KDF.t, p: kdf.p ?? DEFAULT_KDF.p, salt: bytesToHex(random(16)) };
  if (!kdf.allowWeak && (params.m < MIN_KDF.m || params.t < MIN_KDF.t)) throw new Error('KDF parameters below the DR-18 minimum');
  const meta: Omit<QKeyBackupV1, 'ciphertext'> = {
    version: 1,
    chainId,
    kdf: params,
    cipher: { alg: 'AES-256-GCM', iv: bytesToHex(random(12)) },
    vaults,
    createdAt: new Date().toISOString(),
  };
  const key = await deriveKey(passphrase, params);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv: hexToBytes(meta.cipher.iv) as Uint8Array<ArrayBuffer>, additionalData: header(meta) as Uint8Array<ArrayBuffer> },
    key,
    serialize(secret) as Uint8Array<ArrayBuffer>,
  );
  return { ...meta, ciphertext: bytesToHex(new Uint8Array(ct)) };
}

export async function importBackup(file: QKeyBackupV1 | string, passphrase: string): Promise<QKeySecret> {
  const b: QKeyBackupV1 = typeof file === 'string' ? JSON.parse(file) : file;
  if (b.version !== 1 || b.kdf?.alg !== 'argon2id' || b.cipher?.alg !== 'AES-256-GCM') throw new Error('Unsupported Q-Key backup format');
  const key = await deriveKey(passphrase, b.kdf);
  let pt: ArrayBuffer;
  try {
    pt = await subtle().decrypt(
      { name: 'AES-GCM', iv: hexToBytes(b.cipher.iv) as Uint8Array<ArrayBuffer>, additionalData: header(b) as Uint8Array<ArrayBuffer> },
      key,
      hexToBytes(b.ciphertext) as Uint8Array<ArrayBuffer>,
    );
  } catch {
    throw new WrongPassphraseError();
  }
  const o = JSON.parse(new TextDecoder().decode(pt)) as { seed: Hex; keyEpoch: string; journal: JournalState | null };
  return { seed: hexToBytes(o.seed), keyEpoch: BigInt(o.keyEpoch), journal: o.journal };
}
