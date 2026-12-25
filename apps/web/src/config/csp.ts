/*
 * Content-Security-Policy (ARCHITECTURE.md section 13, AC-44).
 *
 * /app/* opens the Q-Key in the browser, so it gets the strict policy: scripts run only from this origin, with this
 * request's nonce, or when they match a known hash. proxy.ts builds it per request. Every other page is static HTML,
 * where Next.js inlines its page data without a nonce; those pages keep 'unsafe-inline' but still load scripts only
 * from this origin. Links between the two are full page loads, so the app never runs under the static policy.
 */
type Directives = Record<string, string[]>;

const BASE: Directives = {
  'default-src': ["'self'"],
  // React style attributes and the WalletConnect dialog write inline styles.
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'"],
  'connect-src': ["'self'"],
  'worker-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
};

const join = (d: Directives) => Object.entries(d).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
// React uses eval for debugging in development only.
const devEval = (dev: boolean) => (dev ? ["'unsafe-eval'"] : []);

export function staticCsp(dev: boolean): string {
  return join({ ...BASE, 'script-src': ["'self'", "'unsafe-inline'", ...devEval(dev)] });
}

/** Hosts the WalletConnect relay, wallet list, and dialog use. Its telemetry host (pulse) is left out on purpose. */
const WALLETCONNECT = {
  connect: ['wss://relay.walletconnect.org', 'https://rpc.walletconnect.org', 'https://api.web3modal.org', 'https://verify.walletconnect.org'],
  font: ['https://fonts.reown.com'],
  frame: ['https://verify.walletconnect.org', 'https://verify.walletconnect.com'],
};

export interface AppCspInput {
  nonce: string;
  /** Hashes of the inline scripts in inlineScripts.ts, as `sha256-<base64>`. */
  hashes: string[];
  /** RPC URL of this build's network, and its explorer when the app reads token icons from it. */
  rpcUrl?: string | null;
  explorer?: string | null;
  walletConnect: boolean;
  dev: boolean;
}

export function appCsp({ nonce, hashes, rpcUrl, explorer, walletConnect, dev }: AppCspInput): string {
  const origins = [rpcUrl, explorer].filter((u): u is string => !!u).map((u) => new URL(u).origin);
  return join({
    ...BASE,
    // WebAssembly runs Argon2id, which encrypts the Q-Key (DR-18).
    'script-src': ["'self'", `'nonce-${nonce}'`, ...hashes.map((h) => `'${h}'`), "'wasm-unsafe-eval'", ...devEval(dev)],
    // Token icons load from the explorer only; icons hosted elsewhere fall back to letters (TokenLogo.tsx).
    'img-src': [...BASE['img-src'], ...(explorer ? [new URL(explorer).origin] : [])],
    'connect-src': [...BASE['connect-src'], ...new Set(origins), ...(walletConnect ? WALLETCONNECT.connect : [])],
    'font-src': [...BASE['font-src'], ...(walletConnect ? WALLETCONNECT.font : [])],
    'frame-src': walletConnect ? WALLETCONNECT.frame : ["'none'"],
  });
}
