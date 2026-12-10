/*
 * Formatting helpers for the demo vault, ported from qeep-v2x1.html.
 * Amounts are integers in hundredths (2 decimals), exactly as in the prototype.
 */

export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
export const pad = (n: number): string => String(n).padStart(2, '0');
export const ic = (name: string): string =>
  '<svg class="ic" aria-hidden="true" focusable="false"><use href="#i-' + name + '"/></svg>';
export const fmtInt = (n: number): string => Number(n).toLocaleString('en-US');

export function fmt(n: number): string {
  const a = Math.abs(n);
  return (n < 0 ? '-' : '') + Math.floor(a / 100).toLocaleString('en-US') + '.' + pad(a % 100);
}
export const amt = (n: number, sym: string): string => fmt(n) + ' ' + sym;

/** Parses "1,200.5" style input into hundredths; NaN when the format is not accepted. */
export function parseAmount(str: unknown): number {
  const s = String(str == null ? '' : str).trim().replace(/,/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return NaN;
  const parts = s.split('.');
  return parseInt(parts[0], 10) * 100 + parseInt(((parts[1] || '') + '00').slice(0, 2), 10);
}

export const isAddr = (s: unknown): boolean => /^0x[0-9a-fA-F]{40}$/.test(String(s || '').trim());
export const short = (a: string): string => a.slice(0, 6) + '…' + a.slice(-4);

export function hms(ms: number): string {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return pad(Math.floor(t / 3600)) + ':' + pad(Math.floor((t % 3600) / 60)) + ':' + pad(t % 60);
}
export function clock(ts: number): string {
  const d = new Date(ts);
  return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
export function when(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 12 * 3600e3) return clock(ts);
  const days = Math.round(diff / 864e5);
  return days <= 1 ? 'Yesterday' : days + ' days ago';
}
export function cells(str: string): string {
  let h = '';
  for (const ch of str) h += ch === ':' ? '<span class="c">:</span>' : '<span>' + ch + '</span>';
  return h;
}
export function timer(cls: string, key: string, ms: number): string {
  const s = hms(ms);
  return '<p class="' + cls + '" role="timer" aria-live="off" data-cd="' + key + '" data-v="' + s + '"><span class="sr-only">' + s +
    ' remaining</span><span class="cd num" aria-hidden="true">' + cells(s) + '</span></p>';
}
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
