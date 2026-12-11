/*
 * Notification transports. P2 ships a log transport (local) and a mock transport (tests). The Telegram
 * transport needs a provisioned bot (DR-44) and is a separate integration step.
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

export function formatMessage(p: NotificationPayload, status: 'pending' | 'ready'): string {
  const asset = /^0x0{40}$/.test(p.asset) ? 'ETH' : short(p.asset);
  return [
    status === 'ready' ? 'Withdrawal ready to execute' : 'Withdrawal requested',
    `Vault ${short(p.vault)} · request #${p.requestId}`,
    `${p.amount} (base units) of ${asset} to ${short(p.to)}`,
    `${status === 'ready' ? 'Ready since' : 'Ready at'} ${p.executeAfter}`,
    p.link,
  ].join('\n');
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
