/*
 * Local environment files of the command-line tools. The default is services/.env.local (testnet).
 * QEEP_ENV_FILE=services/.env.mainnet.local selects another file, so testnet and mainnet values never share one.
 * An explicitly chosen file must exist and must not be mixed with a DATABASE_URL that is already set.
 */
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Not `new URL('../../..', import.meta.url)`: the web build would read that as a module import.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Loads the file unless `needed` is already set, as on a host that provides the variables itself. */
export function loadServiceEnv(needed: 'DATABASE_URL' | 'TELEGRAM_BOT_TOKEN' = 'DATABASE_URL', env: NodeJS.ProcessEnv = process.env): void {
  const chosen = env.QEEP_ENV_FILE?.trim();
  if (chosen) {
    const file = isAbsolute(chosen) ? chosen : resolve(ROOT, chosen);
    if (!existsSync(file)) throw new Error(`QEEP_ENV_FILE not found: ${chosen}`);
    if (env.DATABASE_URL || env.TELEGRAM_BOT_TOKEN) throw new Error('QEEP_ENV_FILE is set, but this shell already has DATABASE_URL or TELEGRAM_BOT_TOKEN. Open a new terminal.');
    process.loadEnvFile(file);
    return;
  }
  const file = resolve(ROOT, 'services/.env.local');
  if (!env[needed] && existsSync(file)) process.loadEnvFile(file);
}
