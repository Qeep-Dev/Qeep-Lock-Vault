/*
 * Describes a DATABASE_URL without exposing credentials, and identifies Supabase projects so an operator
 * can confirm the target before migrating.
 */
export interface TargetInfo {
  host: string;
  port: string;
  database: string;
  user: string;
  supabaseRef: string | null;
  pooler: 'direct' | 'session' | 'transaction' | 'unknown';
}

export function describeTarget(url: string): TargetInfo {
  const u = new URL(url);
  const host = u.hostname;
  const port = u.port || '5432';
  const user = decodeURIComponent(u.username);
  const direct = /^db\.([a-z0-9]+)\.supabase\.co$/.exec(host);
  const viaPooler = /\.pooler\.supabase\.com$/.test(host);
  const userRef = /^[^.]+\.([a-z0-9]+)$/.exec(user);
  const supabaseRef = direct ? direct[1] : viaPooler && userRef ? userRef[1] : null;
  const pooler = direct ? 'direct' : viaPooler ? (port === '6543' ? 'transaction' : 'session') : 'unknown';
  return { host, port, database: u.pathname.replace(/^\//, '') || 'postgres', user: user.replace(/\..*$/, '.<ref>'), supabaseRef, pooler };
}

/** The value an operator must set in QEEP_DB_TARGET_CONFIRM before migrating this target. */
export const confirmationValue = (t: TargetInfo) => t.supabaseRef ?? t.host;
