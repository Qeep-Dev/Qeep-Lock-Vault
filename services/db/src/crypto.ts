/*
 * Encryption for notification targets (AC-45). AES-256-GCM with a 32-byte key from
 * SUBSCRIPTION_ENCRYPTION_KEY (base64), held in the hosting secret manager, never in the database.
 * The subscription id is bound as associated data, so a ciphertext cannot be moved to another row.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export interface TargetKey {
  /** Short fingerprint stored next to the ciphertext to support key rotation. */
  id: string;
  key: Buffer;
}

export function parseTargetKey(b64: string | undefined): TargetKey | null {
  if (!b64) return null;
  const key = Buffer.from(b64, 'base64');
  if (key.length !== 32) throw new Error('SUBSCRIPTION_ENCRYPTION_KEY must be 32 bytes, base64 encoded.');
  return { id: createHash('sha256').update(key).digest('hex').slice(0, 12), key };
}

export const loadTargetKey = () => parseTargetKey(process.env.SUBSCRIPTION_ENCRYPTION_KEY);

export function encryptTarget(k: TargetKey, plaintext: string, aad: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k.key, iv);
  c.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

export function decryptTarget(k: TargetKey, sealed: string, aad: string): string {
  const [v, iv, tag, ct] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('Unsupported target ciphertext format.');
  const d = createDecipheriv('aes-256-gcm', k.key, Buffer.from(iv, 'base64url'));
  d.setAAD(Buffer.from(aad, 'utf8'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

export const sha256Hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** 32 random bytes, base64url (43 characters, valid as a Telegram start parameter). */
export const newToken = () => randomBytes(32).toString('base64url');

/** Shortens an error for storage in last_error. Callers never pass targets or tokens in messages. */
export const safeError = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);
