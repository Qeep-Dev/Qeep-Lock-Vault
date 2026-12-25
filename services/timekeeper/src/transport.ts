/*
 * Notification transports: log (local runs), mock (tests), and Telegram (`telegram.ts`, DR-44).
 * Message content is public on-chain data plus a deep link (AC-45). Targets never reach logs.
 */
export interface NotificationPayload {
  chainId: number;
  vault: string;
  requestId: string;
  asset: string;
  amount: string;
  to: string;
  executeAfter: string;
  /** Block time of the request (ISO). Optional: jobs queued before this field existed lack it. */
  requestedAt?: string;
  blockNumber: number;
  txHash: string;
  link: string;
  matchedRules: string[];
}

export interface OutgoingNotification {
  channel: string;
  /** Decrypted delivery target. Only the transport sees it. */
  target: string;
  /** Stable per (event, subscription); providers that support it use it to drop repeats. */
  idempotencyKey: string;
  payload: NotificationPayload;
  /** Status at send time: the Drip is running, or it ended and the request can be executed. */
  requestStatus: 'pending' | 'ready';
}

export interface Transport {
  send(n: OutgoingNotification): Promise<void>;
}

/** permanent=true: retrying cannot help (for example the user blocked the bot). */
export class TransportError extends Error {
  constructor(
    message: string,
    readonly permanent = false,
  ) {
    super(message);
  }
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const isEth = (asset: string) => /^0x0{40}$/.test(asset);

/** Formats a base-unit integer with `decimals`, thousands separators, and at most `maxFraction` digits (truncated). */
export function formatUnits(value: string, decimals: number, maxFraction = 6): string {
  const neg = value.startsWith('-');
  const digits = (neg ? value.slice(1) : value).replace(/^0+(?=\d)/, '');
  const padded = digits.padStart(decimals + 1, '0');
  const whole = padded.slice(0, padded.length - decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let frac = padded.slice(padded.length - decimals).slice(0, maxFraction).replace(/0+$/, '');
  if (!frac && /[1-9]/.test(padded.slice(padded.length - decimals))) frac = ''; // below the shown precision
  const tiny = whole === '0' && !frac && /[1-9]/.test(digits);
  return `${neg ? '-' : ''}${tiny ? '<0.' + '0'.repeat(maxFraction - 1) + '1' : whole + (frac ? '.' + frac : '')}`;
}

/** Amount with its unit. ETH has 18 decimals; ERC-20 decimals are not known here, so tokens stay in base units. */
export function formatAmount(p: Pick<NotificationPayload, 'asset' | 'amount'>): string {
  if (isEth(p.asset)) return `${formatUnits(p.amount, 18)} ETH`;
  return `${formatUnits(p.amount, 0)} base units of token ${short(p.asset)}`;
}

export interface MessageOptions {
  /** IANA zone for displayed times, for example Europe/Berlin. UTC is always shown too. */
  timeZone?: string;
  /** Send time, for the "in 59 min" hint. */
  now?: Date;
}

function zoned(d: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'shortOffset',
  }).formatToParts(d);
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  const tz = get('timeZoneName') === 'GMT' ? 'UTC' : get('timeZoneName').replace('GMT', 'UTC');
  return { date: `${get('day')} ${get('month')} ${get('year')}`, time: `${get('hour')}:${get('minute')}`, tz };
}

/** "22 Dec 2026, 18:05 UTC+7 (11:05 UTC)", or "22 Dec 2026, 11:05 UTC" when the zone is UTC. */
export function formatTime(iso: string, timeZone = 'UTC'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  let local: ReturnType<typeof zoned>;
  try {
    local = zoned(d, timeZone);
  } catch {
    local = zoned(d, 'UTC');
  }
  const utc = zoned(d, 'UTC');
  const head = `${local.date}, ${local.time} ${local.tz}`;
  if (local.tz === 'UTC') return head;
  return `${head} (${local.date === utc.date ? '' : utc.date + ', '}${utc.time} UTC)`;
}

/** "in 59 min", "in 2 h 5 min", "now" for future instants; null for past ones. */
export function formatIn(iso: string, now: Date): string | null {
  const ms = new Date(iso).getTime() - now.getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'now';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  return 'in ' + [d && `${d} d`, h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ');
}

const EXPLORERS: Record<number, string> = { 4663: 'https://robinhoodchain.blockscout.com', 46630: 'https://explorer.testnet.chain.robinhood.com' };
export const explorerTxUrl = (chainId: number, tx: string) => (EXPLORERS[chainId] ? `${EXPLORERS[chainId]}/tx/${tx}` : null);

interface Line {
  label: string;
  value: string;
}

function content(p: NotificationPayload, status: 'pending' | 'ready', o: MessageOptions) {
  const tz = o.timeZone ?? 'UTC';
  const ready = status === 'ready';
  const lines: Line[] = [
    { label: 'Amount', value: formatAmount(p) },
    { label: 'To', value: p.to },
    { label: 'Vault', value: `${short(p.vault)} · request #${p.requestId}` },
  ];
  if (p.requestedAt) lines.push({ label: 'Requested', value: formatTime(p.requestedAt, tz) });
  const left = !ready && o.now ? formatIn(p.executeAfter, o.now) : null;
  lines.push({ label: ready ? 'Ready since' : 'Ready at', value: formatTime(p.executeAfter, tz) + (left ? ` · ${left}` : '') });
  return {
    title: ready ? 'Withdrawal ready to execute' : 'Withdrawal requested',
    icon: ready ? '✅' : '🔔',
    lines,
    hint: ready
      ? 'The Drip has ended. If you did not request this, Spill now in QEEP.'
      : 'If you did not request this, cancel it or Spill in QEEP before it is ready.',
    explorer: explorerTxUrl(p.chainId, p.txHash),
  };
}

/** Plain text for logs and transports without formatting. */
export function formatMessage(p: NotificationPayload, status: 'pending' | 'ready', o: MessageOptions = {}): string {
  const c = content(p, status, o);
  return [
    `${c.icon} ${c.title}`,
    '',
    ...c.lines.map((l) => `${l.label}: ${l.value}`),
    '',
    c.hint,
    '',
    `Open in QEEP: ${p.link}`,
    ...(c.explorer ? [`Transaction: ${c.explorer}`] : []),
  ].join('\n');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Telegram accepts URL buttons only for public http(s) addresses. */
export function isPublicUrl(u: string): boolean {
  try {
    const url = new URL(u);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    return !/^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.)/.test(url.hostname);
  } catch {
    return false;
  }
}

/** Telegram HTML message with URL buttons for the request page and the transaction. */
export function formatTelegram(p: NotificationPayload, status: 'pending' | 'ready', o: MessageOptions = {}) {
  const c = content(p, status, o);
  const value = (l: Line) => (l.label === 'To' ? `<code>${esc(l.value)}</code>` : l.label === 'Amount' ? `<b>${esc(l.value)}</b>` : esc(l.value));
  const buttons = [
    ...(isPublicUrl(p.link) ? [{ text: 'Open in QEEP', url: p.link }] : []),
    ...(c.explorer ? [{ text: 'View transaction', url: c.explorer }] : []),
  ];
  const text = [
    `${c.icon} <b>${esc(c.title)}</b>`,
    '',
    ...c.lines.map((l) => `<b>${esc(l.label)}:</b> ${value(l)}`),
    '',
    `<i>${esc(c.hint)}</i>`,
    ...(isPublicUrl(p.link) ? [] : ['', esc(p.link)]),
  ].join('\n');
  return { text, parse_mode: 'HTML' as const, ...(buttons.length ? { reply_markup: { inline_keyboard: [buttons] } } : {}) };
}

export class LogTransport implements Transport {
  constructor(private log: (m: string) => void = console.log) {}
  async send(n: OutgoingNotification) {
    this.log(`[notify:${n.channel}] target=[redacted] key=${n.idempotencyKey}\n${formatMessage(n.payload, n.requestStatus)}`);
  }
}

export class MockTransport implements Transport {
  readonly sent: OutgoingNotification[] = [];
  private script: (Error | null)[] = [];
  /** Queue outcomes for the next sends: an Error fails that send, null succeeds. */
  queue(...outcomes: (Error | null)[]) {
    this.script.push(...outcomes);
  }
  async send(n: OutgoingNotification) {
    const next = this.script.shift();
    if (next) throw next;
    this.sent.push(n);
  }
}
