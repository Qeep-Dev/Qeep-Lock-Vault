/*
 * Demo vault and landing HTML templates, extracted from qeep-v2x1.html (script lines 1985-2499).
 * Pure string builders over the demo engine state: the server uses them for the initial
 * landing markup and the client runtime uses them to re-render. Copy is unchanged.
 * Ported as JavaScript to keep the approved output byte-for-byte; see templates.d.ts for types.
 */
import { E, isActive, reqById, pendingOf, available, keysLeft, nextKey, canPreset, tkSlots, progress, featured, CHANGE_TEXT } from './engine';
import { ADDR, DRIPS, dripOf, dripIdx, MAX_DELAY, TK_EXT, MAX_TK, CHAIN, ASSETS, SYMS, PRESET, VIEWS, TITLES, hex } from './fixtures';
import { esc, pad, ic, fmtInt, fmt, amt, parseAmount, isAddr, short, hms, clock, when, cells, timer, cap } from './format';

/* ---------- shared fragments ---------- */
export function tag(r) {
  if (r.status === 'pending') return r.extended ? '<span class="tag tag--extended">Extended</span>' : '<span class="tag tag--pending">Pending</span>';
  if (r.status === 'ready') return '<span class="tag tag--ready">Ready to execute</span>';
  if (r.status === 'cancelled') return '<span class="tag tag--cancelled">Cancelled</span>';
  return '<span class="tag tag--executed">Executed</span>';
}
export function dripLine(r) {
  const d = dripOf(r.dripId);
  return d.adj + ' Drip simulated in ' + d.demo + ' seconds.' + (r.extended ? ' Extended by ' + TK_EXT.label + ' (' + TK_EXT.demo + ' demo seconds).' : '');
}
export function closedLine(r) {
  if (r.status === 'executed') return 'Executed. ' + amt(r.amount, r.asset) + ' sent to ' + short(r.to) + '.';
  if (r.closedBy === 'spill') return 'Closed by Emergency Spill. All assets went to your backup address.';
  return 'Withdrawal cancelled. Your ' + amt(r.amount, r.asset) + ' stays in the vault.';
}
export const bal = sym => 'Vault balance ' + amt(E.state.balances[sym], sym);
const barHtml = (r, now) => '<div class="bar"><div class="bar__fill" data-bar="' + r.id + '" style="transform:scaleX(' + progress(r, now).toFixed(4) + ')"></div></div>';

/* ---------- landing: hero card ---------- */
export function heroCardHtml() {
  const r = featured(), now = Date.now(), d = dripOf(E.state.vault.drip);
  const top = (title, t) => '<div class="wcard__top"><p class="wcard__title">' + title + '</p>' + t + '</div>';
  const still = s => '<p class="wcard__cd"><span class="cd num">' + cells(s) + '</span></p>';
  const clock = (icon, time, label, what) => '<div class="wcard__clock">' + ic(icon) + '<div>' + time + '<p class="wcard__cdl">' + label + ' <span class="wcard__amt">· ' + what + '</span></p></div></div>';
  const btn = (id, action, label, kind) => '<button class="btn btn--' + (kind || 'line') + ' btn--block" type="button" id="' + id + '" data-action="' + action + '" data-from="card" data-primary>' + label + '</button>';
  const dep = '<a class="btn btn--line btn--block" id="hc-dep" href="/demo/deposit" data-primary>Simulate a deposit</a>';
  let h;
  if (!r) {      // nothing requested yet: the same card as an example, and one click starts it
    h = top('Withdrawal pending', '<span class="tag tag--preview">Preview</span>') +
      clock('clock', still(pad(d.hours) + ':00:00'), 'Drip remaining', amt(PRESET.amount, PRESET.asset)) +
      (canPreset() ? btn('hc-start', 'landing-start', 'Simulate withdrawal') : dep);
  } else if (r.status === 'pending') {
    h = top('Withdrawal pending', tag(r)) +
      clock('clock', timer('wcard__cd', r.id, r.deadline - now), 'Drip remaining', amt(r.amount, r.asset)) +
      btn('hc-cancel', 'landing-cancel', 'Cancel withdrawal');
  } else if (r.status === 'ready') {
    h = top('Drip finished', '<span class="tag tag--ready">Ready</span>') +
      clock('check', still('00:00:00'), 'Still in the vault', amt(r.amount, r.asset)) +
      btn('hc-exec', 'landing-execute', 'Execute withdrawal', 'amber');
  } else {
    h = top('<span class="num">' + amt(r.amount, r.asset) + '</span>', tag(r)) +
      '<div><p class="wcard__msg">' + closedLine(r) + '</p><p class="wcard__bal num">' + bal(r.asset) + '</p></div>' +
      (canPreset() ? btn('hc-again', 'landing-again', 'Try the demo again') : dep);
  }
  return h;
}

/* ---------- landing: Drip readout (text side of the dial) ---------- */
export function panelHtml() {
  const r = featured(), now = Date.now(), v = E.state.vault, d = dripOf(v.drip);
  const head = (a, sym, to, t) => '<div class="panel__head"><div><p class="panel__k">Withdrawal</p><p class="panel__amount num">' + fmt(a) + '<span>' + sym + '</span></p><p class="panel__dest">to <span class="num">' + short(to) + '</span></p></div>' + t + '</div>';
  const stops = (s, labels, cls) => '<div class="tl" data-state="' + s + '"><div class="tl__track">' + labels.fill + '<div class="tl__fill tl__fill--end"></div></div><ol class="tl__stops">' +
    labels.items.map((it, i) => '<li class="tl__stop ' + cls[i] + '"><b>' + it[0] + '</b><span class="num">' + it[1] + '</span></li>').join('') + '</ol></div>';
  let h;
  if (!r) {
    const ok = canPreset();
    h = head(PRESET.amount, PRESET.asset, ADDR.dest1, '<span class="tag tag--cancelled">Not requested</span>') +
      '<div class="panel__clock"><p class="panel__cd is-quiet"><span class="cd num">' + cells(hms(d.demo * 1000)) + '</span></p><p class="panel__cdl">Drip length in this demo</p></div>' +
      stops('idle', { fill: '<div class="tl__fill"></div>', items: [['Request', 'Q-Key approves'], ['Drip', d.label], ['Execute', 'Separate step']] }, ['', '', '']) +
      '<p class="panel__msg">' + (ok ? 'Nothing is waiting to leave the vault.' : 'The demo vault has less than ' + amt(PRESET.amount, PRESET.asset) + ' available.') + '</p>' +
      '<div class="panel__foot"><div class="panel__bal"><span>Vault balance</span><b class="num">' + amt(E.state.balances.ETH, 'ETH') + '</b></div><div class="panel__acts">' +
      (ok ? '<button class="btn btn--amber btn--lg" type="button" id="dp-start" data-action="landing-start" data-primary>Request ' + amt(PRESET.amount, PRESET.asset) + ' withdrawal</button>'
        : '<a class="btn btn--amber" id="dp-dep" href="/demo/deposit" data-primary>Simulate a deposit</a><button class="btn btn--line" type="button" id="dp-reset" data-action="reset-demo">Reset demo</button>') +
      '</div></div>' +
      '<p class="panel__note">' + d.adj + ' Drip simulated in ' + d.demo + ' seconds.</p>';
  } else {
    const st = r.status, live = st === 'pending';
    const mid = st === 'cancelled' ? ['Cancelled', clock(r.closedAt)] : [live ? 'Drip ends' : 'Drip ended', clock(r.deadline)];
    const end = st === 'executed' ? ['Executed', clock(r.closedAt)] : ['Execute', 'Separate step'];
    const cls = ['is-done', live || st === 'cancelled' ? 'is-now' : 'is-done', st === 'executed' ? 'is-done' : st === 'ready' ? 'is-now' : ''];
    const fill = '<div class="tl__fill" data-bar="' + r.id + '" style="transform:scaleX(' + progress(r, now).toFixed(4) + ')"></div>';
    let clk, msg, act;
    if (live) {
      clk = timer('panel__cd', r.id, r.deadline - now) + '<p class="panel__cdl">Drip remaining</p>';
      msg = '<p class="panel__msg">' + (r.extended ? 'Your Timekeeper pushed the ready time later.' : 'The Drip is running. You can still change your mind.') + '</p>';
      act = '<button class="btn btn--amber btn--lg" type="button" id="dp-cancel" data-action="landing-cancel" data-primary>Cancel withdrawal</button>';
    } else if (st === 'ready') {
      clk = '<p class="panel__cd"><span class="cd num">' + cells('00:00:00') + '</span></p><p class="panel__cdl">Drip finished</p>';
      msg = '<p class="panel__msg">Ready to execute</p><p class="panel__sub">Nothing has moved yet. The funds leave only when someone executes the request.</p>';
      act = '<button class="btn btn--amber btn--lg" type="button" id="dp-exec" data-action="landing-execute" data-primary>Execute withdrawal</button>';
    } else {
      clk = '<p class="panel__cd is-quiet"><span class="cd num">' + cells(st === 'cancelled' ? hms(r.deadline - r.closedAt) : '00:00:00') + '</span></p><p class="panel__cdl">' + (st === 'cancelled' ? 'Left on the Drip when it stopped' : 'Drip finished') + '</p>';
      msg = '<p class="panel__msg">' + closedLine(r) + '</p>';
      act = canPreset() ? '<button class="btn btn--line btn--lg" type="button" id="dp-again" data-action="landing-again" data-primary>Try the demo again</button>'
        : '<a class="btn btn--amber" id="dp-dep" href="/demo/deposit" data-primary>Simulate a deposit</a><button class="btn btn--line" type="button" id="dp-reset" data-action="reset-demo">Reset demo</button>';
    }
    h = head(r.amount, r.asset, r.to, tag(r)) +
      '<div class="panel__clock">' + clk + '</div>' +
      stops(st, { fill: fill, items: [['Requested', clock(r.createdAt)], mid, end] }, cls) + msg +
      '<div class="panel__foot"><div class="panel__bal"><span>Vault balance</span><b class="num">' + amt(E.state.balances[r.asset], r.asset) + '</b></div><div class="panel__acts">' + act + '</div></div>' +
      '<p class="panel__note">' + dripLine(r) + ' Authorized with a demo Q-Key, one-time key ' + r.key + '.</p>';
  }
  return h;
}

/* ---------- landing: dial ticks (was Dial.build in the prototype) ---------- */
export function dialTicksHtml() {
  let t = '';
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2, major = i % 12 === 0, r1 = major ? 158 : 162, r2 = 170;
    t += '<line' + (major ? ' class="is-major"' : '') + ' x1="' + (200 + r1 * Math.sin(a)).toFixed(1) + '" y1="' + (200 - r1 * Math.cos(a)).toFixed(1) + '" x2="' + (200 + r2 * Math.sin(a)).toFixed(1) + '" y2="' + (200 - r2 * Math.cos(a)).toFixed(1) + '"/>';
  }
  return t;
}

/* ---------- landing: generated line work (kept out of the markup) ---------- */
export function rosetteHtml() {      // fine engraved lines behind the mascot, like the guilloche on a banknote
  let d = '';
  for (let k = 0; k < 16; k++) {
    const ph = k / 16 * Math.PI * 2;
    for (let i = 0; i <= 360; i++) {
      const t = i / 360 * Math.PI * 2, r = 100 * (0.6 + 0.38 * Math.cos(9 * t + ph));
      d += (i ? 'L' : 'M') + (r * Math.cos(t)).toFixed(1) + ' ' + (r * Math.sin(t)).toFixed(1);
    }
    d += 'Z';
  }
  return '<svg viewBox="-104 -104 208 208"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width=".22"/><circle r="99" fill="none" stroke="currentColor" stroke-width=".3"/><circle r="102.5" fill="none" stroke="currentColor" stroke-width=".18" stroke-dasharray=".6 1.4"/></svg>';
}
export function keysHtml() {         // ring of one-time keys around the mascot in the safeguards stage
  let h = '';
  const N = 40, R = 186;
  for (let j = 0; j < N; j++) {
    const deg = j / N * 360, a = deg * Math.PI / 180, x = R * Math.sin(a), y = -R * Math.cos(a);
    h += '<rect class="' + (j >= 2 && j < 9 ? 'is-used' : j === 9 ? 'is-now' : '') + '" style="--j:' + j + '" x="' + (x - 8.5).toFixed(1) + '" y="' + (y - 8.5).toFixed(1) + '" width="17" height="17" rx="4.5" transform="rotate(' + deg + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
    if (j === 9) h += '<rect class="g-stamp" x="' + (x - 16).toFixed(1) + '" y="' + (y - 16).toFixed(1) + '" width="32" height="32" rx="9" transform="rotate(' + (deg - 9) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
  }
  h += '<text class="g-txt" x="207" y="-31"><tspan class="b">Signing now</tspan><tspan x="207" dy="16">then retired</tspan></text>';
  return h;
}

/* ---------- landing: social links ----------
   Leave a value empty to show a "coming soon" placeholder in the footer. Set it to the full
   profile URL (for example https://x.com/your-handle) and the slot becomes a live link. */
/* DR-48: the official X profile URL comes from NEXT_PUBLIC_SOCIAL_X; empty keeps the placeholder. */
const SOCIAL = { x: process.env.NEXT_PUBLIC_SOCIAL_X || '' };
export function socialHtml() {
  const mark = '<span class="social__x" aria-hidden="true">X</span>';
  return /^https:\/\/[^\s"'<>]+$/.test(SOCIAL.x)
    ? '<a class="social" id="socialX" href="' + esc(SOCIAL.x) + '" target="_blank" rel="noopener noreferrer">' + mark + '<span><b>QEEP on X</b><small>Opens in a new tab</small></span>' + ic('arrow-right') + '</a>'
    : '<div class="social social--soon" id="socialX">' + mark + '<span><b>QEEP on X</b><small>Coming soon</small></span></div>';
}

/* ---------- landing: live status line under the walkthrough (mirrors the demo state, never drives it) ---------- */
export function previewHtml() {
  const v = E.state.vault, live = E.state.requests.filter(isActive), r = live[live.length - 1], now = Date.now(), last = E.state.activity[0];
  return '' +
    '<p class="pvline__k">Your demo vault right now · <span class="num">' + short(v.address) + '</span></p>' +
    '<p class="pvline__v num">' + amt(E.state.balances.ETH, 'ETH') + ' <span>· ' + amt(E.state.balances.EXM, 'EXM') + ' · ' + amt(E.state.balances.ACME, 'ACME') + '</span></p>' +
    '<p class="pvline__s">' + (r
      ? '<b class="num">' + amt(r.amount, r.asset) + '</b> withdrawal to <span class="num">' + short(r.to) + '</span> ' + tag(r) +
        (r.status === 'pending' ? ' <span class="num" data-cd="' + r.id + '" data-plain>' + hms(r.deadline - now) + '</span> remaining.' : ' waiting for execution.')
      : 'No withdrawal waiting.') + (last ? ' Latest: ' + esc(last.text) + '.' : '') + '</p>';
}

/* ---------- landing: walkthrough ----------
   Six example screens built from the same components as the app. They are illustrations with fixed
   example data: choosing a step swaps the picture and nothing else. */
  const EX = { eth: 240, exm: 120000, acme: 800, amount: 50 };
export const WALK_META = {
    setup: { title: 'Create demo vault', href: '/demo/setup', label: 'Try setup' },
    deposit: { title: 'Deposit', href: '/demo/deposit', label: 'Try a deposit' },
    request: { title: 'Withdrawals · authorize', href: '/demo/withdrawals', label: 'Try a request' },
    cancel: { title: 'Withdrawals · open request', href: '/demo/withdrawals', label: 'See the roles' },
    execute: { title: 'Withdrawals · ready', href: '/demo/withdrawals', label: 'Try execution' },
    spill: { title: 'Security · Emergency Spill', href: '/demo/security', label: 'See Emergency Spill' }
  };
  const fake = (cls, text) => '<span class="btn ' + cls + '">' + text + '</span>';
  const asset = (k, n) => { const a = ASSETS[k]; return '<div class="asset"><span class="asset__mark' + a.cls + '">' + a.sym + '</span><div class="asset__name"><b>' + a.name + '</b><span>' + a.kind + '</span></div><div class="asset__bal"><b class="num">' + amt(n, k) + '</b></div></div>'; };
  const row = (k, v) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>';
  const ringSvg = (p, done) => '<svg class="ring' + (done ? ' ring--done' : '') + '" viewBox="0 0 64 64"><circle class="ring__t" cx="32" cy="32" r="27"/><circle class="ring__a" cx="32" cy="32" r="27" pathLength="100" transform="rotate(-90 32 32)" style="stroke-dashoffset:' + (100 - 100 * p) + '"/>' + (done ? '<path class="ring__tick" d="m23 32.5 6 6 12-12.5"/>' : '') + '</svg>';
  const reqCard = (tagHtml, p, done, clock, label, action) =>
    '<div class="req req--live"><div class="req__top"><div><p class="req__id num">W-02</p><p class="req__amount num">' + fmt(EX.amount) + '<span>ETH</span></p><p class="req__dest">to <span class="num">' + short(ADDR.dest1) + '</span></p></div>' + tagHtml + '</div>' +
    '<div class="req__mid"><div class="req__time">' + ringSvg(p, done) + '<div><p class="req__cd"><span class="cd num">' + cells(clock) + '</span></p><p class="req__cdl">' + label + '</p></div></div><div class="req__acts">' + action + '</div></div></div>';
  const result = (tagHtml, text) => '<div class="wdown">' + ic('arrow-right') + '</div><div class="wresult"><p>' + text + '</p>' + tagHtml + '</div>';
export const walkScreens = {
    setup: function () {
      const names = ['Q-Key', 'Default Drip', 'Addresses', 'Timekeepers', 'Review'];
      return '<ol class="steps">' + names.map((n, i) => '<li class="' + (i < 1 ? 'is-done' : i === 1 ? 'is-now' : '') + '"><i>' + (i < 1 ? ic('check') : i + 1) + '</i>' + n + '</li>').join('') + '</ol>' +
        '<div class="card"><h3 class="card__title">Choose a default Drip</h3><p class="card__sub">Every withdrawal waits at least this long.</p><div class="choices choices--2">' +
        DRIPS.map(d => '<div class="choice' + (d.id === '24h' ? ' is-on' : '') + '"><span class="wr"></span><span class="choice__t">' + d.label + '</span><span class="choice__s">' + d.demo + ' seconds in this demo</span></div>').join('') + '</div></div>' +
        '<p class="note note--ok"><b>Demo Q-Key ready.</b> 1,024 one-time keys, only the Merkle root goes on-chain.</p>';
    },
    deposit: function () {
      return '<div class="card"><h3 class="card__title">Demo vault address</h3><div class="vaddr"><span class="addr">' + ADDR.vault + '</span>' + fake('btn--line btn--sm', ic('copy') + 'Copy address') + '</div><p class="card__sub">An ordinary transfer to this address is a deposit. No Q-Key needed.</p></div>' +
        '<div class="card">' + asset('ETH', EX.eth) + asset('EXM', EX.exm) + asset('ACME', EX.acme) + '</div>';
    },
    request: function () {
      return '<div class="card"><h3 class="card__title">Authorize this withdrawal</h3><dl class="summary">' +
        row('Action', 'Request withdrawal') + row('Asset', 'Ether (ETH) · Native asset') + row('Amount', '<span class="num">' + amt(EX.amount, 'ETH') + '</span>') +
        row('Destination', '<span class="addr">' + ADDR.dest1 + '</span>') + row('Drip', '24 hours') + row('Nonce', '<span class="num">2</span>') + '</dl>' +
        '<div class="dlg__key">' + ic('key') + '<p><b class="num">One-time key 3 of 1,024.</b> It signs exactly what is listed, then the vault refuses that key forever.</p></div>' +
        '<div class="wbtns">' + fake('btn--line btn--sm', 'Back') + fake('btn--amber btn--sm is-cue', 'Authorize with Q-Key') + '</div></div>';
    },
    cancel: function () {
      return reqCard('<span class="tag tag--pending">Pending</span>', 0.42, false, '00:00:18', 'Drip remaining', fake('btn--navy btn--sm is-cue', 'Cancel with Q-Key')) +
        result('<span class="tag tag--cancelled">Cancelled</span>', '<b>Cancelled. ' + amt(EX.amount, 'ETH') + ' stays in the vault.</b> Balance still ' + amt(EX.eth, 'ETH') + '.');
    },
    execute: function () {
      return reqCard('<span class="tag tag--ready">Ready to execute</span>', 1, true, '00:00:00', 'Drip finished. Anyone can execute, details fixed.', fake('btn--amber btn--sm is-cue', 'Execute withdrawal')) +
        result('<span class="tag tag--executed">Executed</span>', '<b>Executed. ' + amt(EX.amount, 'ETH') + ' sent to ' + short(ADDR.dest1) + '.</b> Balance now ' + amt(EX.eth - EX.amount, 'ETH') + '.');
    },
    spill: function () {
      return '<div class="wspill"><h3>' + ic('alert') + 'Spill everything to backup?</h3><dl class="summary">' +
        row('ETH', '<span class="num">' + amt(EX.eth, 'ETH') + '</span>') + row('EXM', '<span class="num">' + amt(EX.exm, 'EXM') + '</span>') + row('ACME', '<span class="num">' + amt(EX.acme, 'ACME') + '</span>') +
        row('Destination', 'Backup address<br><span class="addr">' + ADDR.backup + '</span>') + '</dl>' +
        '<div class="dlg__key">' + ic('key') + '<p><b>One Q-Key authorization.</b> It approves only this Spill, to the backup address set at setup.</p></div>' +
        '<div class="wbtns">' + fake('btn--line btn--sm', 'Keep assets in vault') + fake('btn--danger btn--sm is-cue', 'Authorize and spill') + '</div></div>';
    }
  };

/* ==========================================================================
   APP VIEWS
   ========================================================================== */
export function notice() {
  const n = E.ui.notice;
  if (!n || n.view !== E.route.view) return '';
  return '<div class="banner" role="status"><p>' + esc(n.text) + '</p><button class="btn btn--quiet btn--sm" type="button" id="b-notice" data-action="notice-close">Dismiss</button></div>';
}
export function assetList() {
  return '<div class="card">' + SYMS.map(k => {
    const a = ASSETS[k], p = pendingOf(k);
    return '<div class="asset"><span class="asset__mark' + a.cls + '" aria-hidden="true">' + a.sym + '</span><div class="asset__name"><b>' + a.name + '</b><span>' + a.kind + '</span></div>' +
      '<div class="asset__bal"><b class="num">' + amt(E.state.balances[k], k) + '</b>' + (p ? '<span class="num">' + fmt(p) + ' in open withdrawals</span>' : '') + '</div></div>';
  }).join('') + '</div>';
}
export function actIcon(text) {
  if (/^Deposited/.test(text)) return 'in';
  if (/^Emergency Spill/.test(text)) return 'alert';
  if (/^Change/.test(text)) return 'shield';
  if (/executed/.test(text)) return 'out';
  if (/requested/.test(text)) return 'key';
  if (/cancelled/.test(text)) return 'stop';
  if (/extended|finished its Drip/.test(text)) return 'clock';
  return 'vault';
}
export function activityList(limit) {
  const all = E.state.activity, list = E.ui.activityAll ? all : all.slice(0, limit);
  return '<div class="card">' + list.map(a => '<div class="act"><span class="act__i" aria-hidden="true">' + ic(actIcon(a.text)) + '</span><div class="act__x"><b>' + esc(a.text) + '</b>' + (a.sub ? '<span>' + esc(a.sub) + '</span>' : '') + '</div><span class="act__t num">' + when(a.at) + '</span></div>').join('') +
    (all.length > limit ? '<div class="formfoot" style="margin-top:14px"><button class="btn btn--quiet btn--sm" type="button" id="b-actall" data-action="activity-toggle">' + (E.ui.activityAll ? 'Show fewer' : 'Show all ' + all.length + ' entries') + '</button></div>' : '') + '</div>';
}
export function reqFacts(r) {
  const d = dripOf(r.dripId);
  return '<p class="req__facts"><span>Requested <b class="num">' + when(r.createdAt) + '</b></span><span>' + (r.status === 'pending' ? 'Ready at' : 'Ready since') + ' <b class="num">' + clock(r.deadline) + '</b></span><span>Drip <b>' + d.label + '</b>' + (r.extended ? ' + ' + TK_EXT.label : '') + '</span><span>One-time key <b class="num">' + r.key + '</b></span></p>';
}
export function ring(r, now) {
  const done = r.status !== 'pending';
  return '<svg class="ring' + (done ? ' ring--done' : '') + '" viewBox="0 0 64 64" aria-hidden="true"><circle class="ring__t" cx="32" cy="32" r="27"/>' +
    '<circle class="ring__a" cx="32" cy="32" r="27" pathLength="100" transform="rotate(-90 32 32)"' + (done ? '' : ' data-ring="' + r.id + '"') + ' style="stroke-dashoffset:' + (100 - 100 * progress(r, now)).toFixed(2) + '"/>' +
    (done ? '<path class="ring__tick" d="m23 32.5 6 6 12-12.5"/>' : '') + '</svg>';
}
export function reqMid(r, now) {
  return '<div class="req__time">' + ring(r, now) + (r.status === 'pending'
    ? '<div>' + timer('req__cd', r.id, r.deadline - now) + '<p class="req__cdl">Drip remaining · ' + dripLine(r) + '</p></div>'
    : '<div><p class="req__cd"><span class="cd num">' + cells('00:00:00') + '</span></p><p class="req__cdl">Drip finished. Nothing moves until someone executes.</p></div>') + '</div>';
}
export function reqCompact(r) {
  const now = Date.now(), pend = r.status === 'pending', busy = E.ui.busy['cq:' + r.id];
  const action = pend
    ? '<button class="btn btn--navy" type="button" id="b-cq-' + r.id + '" data-action="req-cancel-qkey" data-id="' + r.id + '" data-primary' + (busy ? ' disabled' : '') + '>' + (busy ? 'Signing with Q-Key…' : 'Cancel with Q-Key') + '</button>'
    : '<button class="btn btn--amber" type="button" id="b-ex-' + r.id + '" data-action="req-execute" data-id="' + r.id + '" data-primary>Execute withdrawal</button>';
  return '<article class="req req--live" id="req-' + r.id + '" data-region aria-label="Withdrawal ' + r.id + '">' +
    '<div class="req__top"><div><p class="req__id num">' + r.id + '</p><p class="req__amount num">' + fmt(r.amount) + '<span>' + r.asset + '</span></p><p class="req__dest">to <span class="num">' + short(r.to) + '</span></p></div>' + tag(r) + '</div>' +
    '<div class="req__mid">' + reqMid(r, now) + '<div class="req__acts">' + action + '<a class="btn btn--quiet btn--sm" href="/demo/withdrawals">All actions</a></div></div>' +
    reqFacts(r) +
    '<p class="req__perm">' + (pend
      ? 'You can cancel with your Q-Key while the Drip is running. ' + (E.state.vault.timekeepers.length && !r.extended ? 'A Timekeeper can add ' + TK_EXT.label + ' once. ' : '') + 'After the Drip, anyone can execute, with the asset, amount, and destination fixed.'
      : 'Anyone can execute now. The asset, amount, and destination were fixed when the request was authorized.') + '</p></article>';
}
export function reqFull(r) {
  const now = Date.now(), v = E.state.vault, pend = r.status === 'pending', ready = r.status === 'ready', tk = v.timekeepers[0], busy = E.ui.busy['cq:' + r.id];
  const role = (icon, who, desc, btn) => '<li class="role"><div class="role__who">' + ic(icon) + '<div><b>' + who + '</b><p>' + desc + '</p></div></div>' + (btn || '') + '</li>';
  const roles =
    role('key', 'You, with your Q-Key', pend ? 'Cancel while the Drip is running. Uses one one-time key.' : 'Cancelling was available only while the Drip was running.',
      '<button class="btn ' + (pend ? 'btn--navy' : 'btn--line') + ' btn--sm" type="button" id="b-cq-' + r.id + '" data-action="req-cancel-qkey" data-id="' + r.id + '"' + (pend ? ' data-primary' : '') + (pend && !busy ? '' : ' disabled') + '>' + (busy ? 'Signing with Q-Key…' : 'Cancel with Q-Key') + '</button>') +
    role('stop', 'Cancel-only address <span class="sim">Simulation</span>', v.cancelAddr ? '<span class="num">' + short(v.cancelAddr) + '</span> can cancel a pending request. It cannot move funds or request anything.' : 'This vault has no cancel-only address.',
      v.cancelAddr ? '<button class="btn btn--line btn--sm" type="button" id="b-ca-' + r.id + '" data-action="req-cancel-addr" data-id="' + r.id + '"' + (pend ? '' : ' disabled') + '>Cancel from this address</button>' : '') +
    role('clock', 'Timekeeper <span class="sim">Simulation</span>', !tk ? 'This vault has no Timekeeper. You can add one in Security.' : r.extended ? '<span class="num">' + short(r.extendedBy || tk) + '</span> already added ' + TK_EXT.label + '. The limit for this request is reached.' : '<span class="num">' + short(tk) + '</span> can add ' + TK_EXT.label + ' (' + TK_EXT.demo + ' demo seconds), once. It cannot move funds or cancel.',
      tk ? '<button class="btn btn--line btn--sm" type="button" id="b-tk-' + r.id + '" data-action="req-extend" data-id="' + r.id + '"' + (pend && !r.extended ? '' : ' disabled') + '>Extend delay by ' + TK_EXT.label + '</button>' : '') +
    role('people', 'Anyone', ready ? 'The Drip has ended, so anyone can send the execute transaction. Asset, amount, and destination are fixed.' : 'Available after the Drip ends. Asset, amount, and destination are fixed.',
      '<button class="btn ' + (ready ? 'btn--amber' : 'btn--line') + ' btn--sm" type="button" id="b-ex-' + r.id + '" data-action="req-execute" data-id="' + r.id + '"' + (ready ? ' data-primary' : ' disabled') + '>Execute withdrawal</button>');
  return '<article class="req req--live" id="req-' + r.id + '" data-region aria-label="Withdrawal ' + r.id + '">' +
    '<div class="req__top"><div><p class="req__id num">' + r.id + '</p><p class="req__amount num">' + fmt(r.amount) + '<span>' + r.asset + '</span></p><p class="req__dest">to <span class="addr">' + esc(r.to) + '</span></p></div>' + tag(r) + '</div>' +
    '<div class="req__mid">' + reqMid(r, now) + '</div>' + reqFacts(r) +
    '<ul class="roles" aria-label="Who can act on ' + r.id + '">' + roles + '</ul></article>';
}
export function closedNote(r) {
  if (r.status === 'executed') return 'Executed after the Drip. ' + amt(r.amount, r.asset) + ' left the vault.';
  if (r.closedBy === 'spill') return 'Closed by Emergency Spill.';
  if (r.closedBy === 'addr') return 'Cancelled by the cancel-only address. Nothing left the vault.';
  return 'Cancelled with Q-Key. Nothing left the vault.';
}

export function viewOverview() {
  const v = E.state.vault, d = dripOf(v.drip), live = E.state.requests.filter(isActive).sort((a, b) => a.deadline - b.deadline);
  const ready = live.filter(r => r.status === 'ready').length, waiting = live.length - ready;
  const line = !live.length ? 'Locked. Nothing is waiting to leave.'
    : (waiting ? (waiting > 1 ? waiting + ' withdrawals are waiting out their Drip.' : 'One withdrawal is waiting out its Drip.') : '') +
      (ready ? (waiting ? ' ' : '') + (ready > 1 ? ready + ' are ready to execute.' : 'One withdrawal is ready to execute.') : '');
  const pct = Math.max(0, Math.min(100, keysLeft() / v.keysTotal * 100));
  const summary = '<section class="vsum" aria-label="Vault summary"><div>' +
    '<p class="vsum__k">' + (v.preloaded ? 'Preloaded demo vault' : 'Demo vault you created') + ' · <span class="num">' + short(v.address) + '</span></p>' +
    '<p class="vsum__state">' + line + '</p>' +
    '<div class="vsum__acts"><a class="btn btn--amber btn--sm" id="b-ov-req" href="/demo/withdrawals" data-primary>Request withdrawal</a><a class="btn btn--line btn--sm" id="b-ov-dep" href="/demo/deposit">Deposit</a></div></div>' +
    '<div class="vsum__art" aria-hidden="true"><svg viewBox="-125 -178 250 300"><use href="#qlock" x="-125" y="-178" width="250" height="300"/></svg></div>' +
    '<dl class="vsum__facts">' +
    '<div><dt>Q-Key</dt><dd><span class="num">' + fmtInt(keysLeft()) + ' of ' + fmtInt(v.keysTotal) + '</span> keys left<span class="meter" aria-hidden="true"><i style="width:' + pct.toFixed(1) + '%"></i></span></dd></div>' +
    '<div><dt>Default Drip</dt><dd>' + d.label + '</dd></div>' +
    '<div><dt>Timekeepers</dt><dd>' + (v.timekeepers.length ? v.timekeepers.length + ' active' : 'None') + '</dd></div>' +
    '<div><dt>Backup address</dt><dd class="num">' + short(v.backup) + '</dd></div></dl></section>';
  return '<header class="view__head"><h1 id="viewTitle" tabindex="-1">Overview</h1><p>What the vault holds, what is waiting to leave, and what happened lately.</p></header>' + notice() + summary +
    '<section aria-labelledby="ovW"><h2 class="h-sec" id="ovW">' + (live.length > 1 ? 'Withdrawals waiting' : live.length ? 'Withdrawal waiting' : 'Withdrawals') + '</h2>' +
    (live.length ? live.map(reqCompact).join('') : '<div class="empty"><h3>No withdrawal waiting</h3><p>Every asset is resting in the vault. A request starts a Drip, and you can cancel it at any point before the Drip ends.</p><a class="btn btn--line btn--sm" id="b-ov-req2" href="/demo/withdrawals">Request withdrawal</a></div>') + '</section>' +
    '<section aria-labelledby="ovA"><h2 class="h-sec" id="ovA">Assets</h2>' + assetList() + '</section>' +
    '<section aria-labelledby="ovL"><h2 class="h-sec" id="ovL">Recent activity</h2>' + activityList(6) + '</section>';
}

export function viewDeposit() {
  const v = E.state.vault, f = E.ui.dform, a = ASSETS[f.asset];
  return '<header class="view__head"><h1 id="viewTitle" tabindex="-1">Deposit</h1><p>Send assets to the vault address like any other transfer. Depositing needs no Q-Key.</p></header>' + notice() +
    '<div class="cols"><div>' +
    '<section class="card" aria-labelledby="depA"><h2 class="card__title" id="depA">Demo vault address</h2><p class="card__sub">Fictional address for this prototype. Do not send real assets to it.</p>' +
    '<div class="vaddr"><span class="addr" id="vaultAddr">' + v.address + '</span><button class="btn btn--line btn--sm" type="button" id="b-copy" data-action="copy-addr">' + ic('copy') + (E.ui.copied ? 'Copied' : 'Copy address') + '</button></div></section>' +
    '<form class="card" id="dform" data-form="dform" novalidate aria-labelledby="depS"><h2 class="card__title" id="depS">Simulate deposit <span class="sim">Simulation</span></h2><p class="card__sub">Adds to the demo balance so you can try larger or different withdrawals.</p>' +
    '<fieldset class="field"><legend class="field__label">Asset</legend><div class="choices choices--3">' + SYMS.map(k => '<label class="choice' + (f.asset === k ? ' is-on' : '') + '"><input type="radio" name="d-asset" id="d-asset-' + k + '" value="' + k + '" data-bind="dform.asset"' + (f.asset === k ? ' checked' : '') + '><span class="choice__t">' + k + '</span><span class="choice__s">' + ASSETS[k].kind + '</span></label>').join('') + '</div></fieldset>' +
    '<div class="field"><label class="field__label" for="d-amount">Amount</label><div class="input-wrap"><input class="input num" id="d-amount" inputmode="decimal" autocomplete="off" value="' + esc(f.amount) + '" data-bind="dform.amount"' + (f.err ? ' aria-invalid="true" aria-describedby="d-err"' : '') + '><span>' + a.sym + '</span></div>' +
    '<div class="chips">' + a.chips.map(c => '<button class="chip num" type="button" id="b-chip-' + c + '" data-action="dep-chip" data-v="' + fmt(c).replace(/,/g, '') + '">' + amt(c, a.sym) + '</button>').join('') + '</div>' +
    (f.err ? '<p class="field__error" id="d-err" role="alert">' + esc(f.err) + '</p>' : '') + '</div>' +
    '<div class="formfoot"><button class="btn btn--amber" type="submit" id="b-dep" data-primary>Simulate deposit</button></div>' +
    (f.done ? '<p class="note note--ok" style="margin-top:16px" role="status">' + esc(f.done) + '</p>' : '') + '</form>' +
    '</div><section aria-labelledby="depB"><h2 class="h-sec" id="depB">Vault balances</h2>' + assetList() + '</section></div>';
}

export function wformHtml() {
  const f = E.ui.wform, v = E.state.vault, min = dripIdx(v.drip);
  if (!f.dripId || dripIdx(f.dripId) < min) f.dripId = v.drip;
  const dests = [['dest1', 'Personal wallet', ADDR.dest1], ['dest2', 'Exchange deposit', ADDR.dest2]];
  const e = f.err;
  return '<form class="card" id="wform" data-form="wform" novalidate aria-labelledby="wfT"><h2 class="card__title" id="wfT">New withdrawal</h2><p class="card__sub">Choose what to move, where, and how long it should wait. You will review everything before the Q-Key signs.</p>' +
    '<fieldset class="field"><legend class="field__label">Asset</legend><div class="choices choices--3">' + SYMS.map(k => '<label class="choice' + (f.asset === k ? ' is-on' : '') + '"><input type="radio" name="w-asset" id="w-asset-' + k + '" value="' + k + '" data-bind="wform.asset"' + (f.asset === k ? ' checked' : '') + '><span class="choice__t">' + k + '</span><span class="choice__s num">' + fmt(Math.max(0, available(k))) + ' available</span></label>').join('') + '</div></fieldset>' +
    '<fieldset class="field"><legend class="field__label">Destination</legend><div class="choices">' +
    dests.map(d => '<label class="choice' + (f.destMode === d[0] ? ' is-on' : '') + '"><input type="radio" name="w-dest" id="w-dest-' + d[0] + '" value="' + d[0] + '" data-bind="wform.destMode"' + (f.destMode === d[0] ? ' checked' : '') + '><span class="choice__t">' + d[1] + '</span><span class="choice__s num">' + short(d[2]) + '</span></label>').join('') +
    '<label class="choice' + (f.destMode === 'custom' ? ' is-on' : '') + '"><input type="radio" name="w-dest" id="w-dest-custom" value="custom" data-bind="wform.destMode"' + (f.destMode === 'custom' ? ' checked' : '') + '><span class="choice__t">Another address</span><span class="choice__s">Type any fictional address</span></label></div>' +
    (f.destMode === 'custom' ? '<input class="input input--addr" id="w-custom" style="margin-top:8px" aria-label="Destination address" placeholder="0x followed by 40 hex characters" autocomplete="off" spellcheck="false" value="' + esc(f.custom) + '" data-bind="wform.custom"' + (e.to ? ' aria-invalid="true" aria-describedby="w-to-err"' : '') + '>' : '') +
    (e.to ? '<p class="field__error" id="w-to-err" role="alert">' + esc(e.to) + '</p>' : '') + '</fieldset>' +
    '<div class="field"><label class="field__label" for="w-amount">Amount</label><div class="input-row"><div class="input-wrap"><input class="input num" id="w-amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + esc(f.amount) + '" data-bind="wform.amount" aria-describedby="w-amount-help' + (e.amount ? ' w-amount-err' : '') + '"' + (e.amount ? ' aria-invalid="true"' : '') + '><span>' + f.asset + '</span></div><button class="btn btn--line btn--sm" type="button" id="b-wmax" data-action="wform-max">Max</button></div>' +
    '<p class="field__help num" id="w-amount-help">' + amt(Math.max(0, available(f.asset)), f.asset) + ' available. The balance does not change until the request is executed.</p>' +
    (e.amount ? '<p class="field__error" id="w-amount-err" role="alert">' + esc(e.amount) + '</p>' : '') + '</div>' +
    '<fieldset class="field"><legend class="field__label">Delay <small>(Drip for this request)</small></legend><div class="choices choices--2">' +
    DRIPS.map((d, i) => { const off = i < min; return '<label class="choice' + (f.dripId === d.id ? ' is-on' : '') + (off ? ' is-off' : '') + '"><input type="radio" name="w-drip" id="w-drip-' + d.id + '" value="' + d.id + '" data-bind="wform.dripId"' + (f.dripId === d.id ? ' checked' : '') + (off ? ' disabled' : '') + '><span class="choice__t">' + d.label + '</span><span class="choice__s">' + (off ? 'Below the vault default' : d.demo + ' seconds in this demo' + (i === min ? ' · vault default' : '')) + '</span></label>'; }).join('') + '</div>' +
    '<p class="field__help">The minimum is this vault’s default Drip, ' + dripOf(v.drip).label + '. A request can wait longer, never shorter.</p>' +
    (e.drip ? '<p class="field__error" id="w-drip-err" role="alert">' + esc(e.drip) + '</p>' : '') + '</fieldset>' +
    '<div class="formfoot"><button class="btn btn--amber" type="submit" id="b-wsub">Review and authorize</button><button class="btn btn--quiet btn--sm" type="button" id="b-wex" data-action="wform-example">Fill the example: ' + amt(PRESET.amount, PRESET.asset) + '</button></div></form>';
}
export function viewWithdrawals() {
  const live = E.state.requests.filter(isActive).sort((a, b) => a.deadline - b.deadline);
  const done = E.state.requests.filter(r => !isActive(r)).sort((a, b) => b.closedAt - a.closedAt);
  return '<header class="view__head"><h1 id="viewTitle" tabindex="-1">Withdrawals</h1><p>Each request waits out its Drip. Every action below shows who is allowed to take it.</p></header>' + notice() +
    '<div class="cols' + (live.length ? '' : ' cols--formfirst') + '"><div>' +
    '<section aria-labelledby="wdL"><h2 class="h-sec" id="wdL">Open requests</h2>' + (live.length ? live.map(reqFull).join('') : '<div class="empty"><h3>No open requests</h3><p>Use the form to create one. The example is ' + amt(PRESET.amount, PRESET.asset) + ' to your personal wallet with the vault’s default Drip.</p></div>') + '</section>' +
    '<section aria-labelledby="wdH"><h2 class="h-sec" id="wdH">History</h2>' + (done.length ? '<div class="card">' + done.map(r => '<div class="hist"><div><b class="num">' + r.id + ' · ' + amt(r.amount, r.asset) + '</b> <span class="soft">to <span class="num">' + short(r.to) + '</span></span><p>' + closedNote(r) + ' <span class="num">' + when(r.closedAt) + '</span></p></div>' + tag(r) + '</div>').join('') + '</div>' : '<p class="muted">Closed requests will appear here.</p>') + '</section>' +
    '</div><div>' + wformHtml() + '</div></div>';
}

export function viewSecurity() {
  const v = E.state.vault, s = E.ui.sec, total = SYMS.reduce((n, k) => n + E.state.balances[k], 0);
  const pendType = t => E.state.changes.some(c => c.type === t);
  const tkPendingRemove = a => E.state.changes.some(c => c.type === 'tk-remove' && c.addr === a);
  const config = '<section class="card" aria-labelledby="scC"><h2 class="card__title" id="scC">Vault configuration</h2><dl class="kv" style="margin-top:16px">' +
    '<div><dt>Q-Key</dt><dd><b>Active</b> · <span class="num">' + fmtInt(keysLeft()) + ' of ' + fmtInt(v.keysTotal) + '</span> one-time keys left<p>Merkle root <span class="num">' + short(v.root) + '</span>. Demo key, not real cryptography.</p>' +
    '<button class="btn btn--line btn--sm" type="button" id="b-root" data-action="root-rotate"' + (pendType('root') ? ' disabled' : '') + '>' + (pendType('root') ? 'Root change pending' : 'Rotate Q-Key root') + '</button></dd></div>' +
    '<div><dt>Default Drip</dt><dd><b>' + dripOf(v.drip).label + '</b><p>' + dripOf(v.drip).demo + ' seconds in this demo. The minimum delay for every withdrawal.</p></dd></div>' +
    '<div><dt>Backup address</dt><dd><span class="addr">' + esc(v.backup) + '</span><p>The only destination Emergency Spill can use.</p>' +
    (s.backupOpen && !pendType('backup')
      ? '<form id="backupform" data-form="backupform" novalidate style="margin-top:10px"><label class="field__label" for="s-backup">New backup address</label><input class="input input--addr" id="s-backup" autocomplete="off" spellcheck="false" placeholder="0x followed by 40 hex characters" value="' + esc(s.backupInput) + '" data-bind="sec.backupInput"' + (s.backupErr ? ' aria-invalid="true" aria-describedby="s-backup-err"' : '') + '>' + (s.backupErr ? '<p class="field__error" id="s-backup-err" role="alert">' + esc(s.backupErr) + '</p>' : '') +
        '<div class="formfoot" style="margin-top:10px"><button class="btn btn--navy btn--sm" type="submit" id="b-bksub">Review change</button><button class="btn btn--quiet btn--sm" type="button" id="b-bkex" data-action="backup-example">Use example address</button><button class="btn btn--quiet btn--sm" type="button" id="b-bkcancel" data-action="backup-close">Close</button></div></form>'
      : '<button class="btn btn--line btn--sm" type="button" id="b-bkopen" data-action="backup-open"' + (pendType('backup') ? ' disabled' : '') + '>' + (pendType('backup') ? 'Backup change pending' : 'Change backup address') + '</button>') + '</dd></div>' +
    '<div><dt>Cancel-only address</dt><dd>' + (v.cancelAddr ? '<span class="addr">' + esc(v.cancelAddr) + '</span><p>Can cancel a pending withdrawal. Cannot request, execute, or move anything.</p>' : '<b>Not set</b><p>Only the Q-Key can cancel a pending withdrawal.</p>') + '</dd></div>' +
    '<div><dt>Maximum delay</dt><dd><b>' + MAX_DELAY.label + '</b><p>' + MAX_DELAY.demo + ' seconds in this demo. Changes to the backup address, the Q-Key root, and the Timekeeper list wait this long before they apply.</p></dd></div></dl></section>';
  const tks = '<section class="card" aria-labelledby="scT"><h2 class="card__title" id="scT">Timekeepers</h2><p class="card__sub">A Timekeeper can extend a pending withdrawal once, by up to ' + TK_EXT.label + ' (' + TK_EXT.demo + ' demo seconds). It cannot move funds, change a destination, or cancel.</p>' +
    (v.timekeepers.length ? '<div style="margin-top:8px">' + v.timekeepers.map((a, i) => '<div class="tkrow"><div><span class="addr">' + esc(a) + '</span><p>' + (tkPendingRemove(a) ? 'Removal pending. Still active until the maximum delay ends.' : 'Active') + '</p></div><button class="btn btn--line btn--sm" type="button" id="b-tkrm-' + i + '" data-action="tk-remove" data-addr="' + esc(a) + '"' + (tkPendingRemove(a) ? ' disabled' : '') + '>Remove</button></div>').join('') + '</div>' : '<p class="note" style="margin-top:14px">No Timekeeper is active. Withdrawals wait out their Drip without anyone able to extend it.</p>') +
    (tkSlots() < MAX_TK
      ? '<form id="tkform" data-form="tkform" novalidate class="field"><label class="field__label" for="s-tk">Add a Timekeeper <small>(up to ' + MAX_TK + ')</small></label><input class="input input--addr" id="s-tk" autocomplete="off" spellcheck="false" placeholder="0x followed by 40 hex characters" value="' + esc(s.tkInput) + '" data-bind="sec.tkInput"' + (s.tkErr ? ' aria-invalid="true" aria-describedby="s-tk-err"' : '') + '>' + (s.tkErr ? '<p class="field__error" id="s-tk-err" role="alert">' + esc(s.tkErr) + '</p>' : '') +
        '<div class="formfoot" style="margin-top:10px"><button class="btn btn--navy btn--sm" type="submit" id="b-tkadd">Review change</button><button class="btn btn--quiet btn--sm" type="button" id="b-tkex" data-action="tk-example">Use example address</button></div></form>'
      : '<p class="field__help" style="margin-top:14px">This vault has the maximum of ' + MAX_TK + ' Timekeepers, counting pending additions.</p>') + '</section>';
  const pending = '<section class="card" aria-labelledby="scP"><h2 class="card__title" id="scP">Pending changes</h2>' +
    (E.state.changes.length ? '<div style="margin-top:16px">' + E.state.changes.map(c => '<div class="pend"><div><b>' + esc(CHANGE_TEXT[c.type](c).replace(/^./, m => m.toUpperCase())) + '</b><p>Authorized with one-time key ' + c.key + '. The current setting stays in force until this applies' + (c.type === 'backup' ? ', so Spill still goes to ' + short(v.backup) : '') + '.</p></div><div>' + timer('pend__cd', c.id, c.effectiveAt - Date.now()) + '<span>until it applies</span></div></div>').join('') + '</div>'
      : '<p class="card__sub">Nothing is pending. Sensitive changes are never instant: each waits out the maximum delay of ' + MAX_DELAY.label + ' before it applies.</p>') + '</section>';
  const spillSec = '<section class="spill" aria-labelledby="scS"><h2 id="scS">' + ic('alert') + 'Emergency Spill</h2><p>Sends every supported asset in this vault to the backup address in one Q-Key authorization, and closes any open withdrawal. Use it when you believe the vault is at risk.</p>' +
    '<button class="btn btn--danger" type="button" id="b-spill" data-action="spill-open"' + (total > 0 ? '' : ' disabled') + '>Emergency Spill…</button>' + (total > 0 ? '' : '<p class="small">The vault is empty, so there is nothing to spill.</p>') + '</section>';
  return '<header class="view__head"><h1 id="viewTitle" tabindex="-1">Security</h1><p>Who can do what with this vault, and how long a change has to wait.</p></header>' + notice() + config + tks + pending + spillSec;
}

export function viewSetup() {
  const s = E.ui.setup, names = ['Q-Key', 'Default Drip', 'Addresses', 'Timekeepers', 'Review'];
  const steps = '<ol class="steps" aria-label="Setup steps">' + names.map((n, i) => '<li class="' + (i < s.step ? 'is-done' : i === s.step ? 'is-now' : '') + '"' + (i === s.step ? ' aria-current="step"' : '') + '><i>' + (i < s.step ? ic('check') : i + 1) + '</i>' + n + '</li>').join('') + '</ol>';
  const nav = (nextLabel, nextOk) => '<div class="formfoot">' + (s.step > 0 ? '<button class="btn btn--line" type="button" id="b-sback" data-action="setup-back">Back</button>' : '') + '<button class="btn btn--amber" type="submit" id="b-snext" data-primary' + (nextOk === false ? ' disabled' : '') + '>' + nextLabel + '</button></div>';
  let body;
  if (s.step === 0) {
    const g = s.gen, li = (n, t) => '<li class="' + (g > n ? 'is-done' : '') + '">' + ic('check') + t + '</li>';
    body = '<h2 class="card__title" id="suT" tabindex="-1">Create your Q-Key</h2><p class="card__sub">In the real app, a seed is generated on your device and never leaves it. From that seed the app derives 1,024 one-time signing keys and a Merkle tree, and the vault stores only the root. This prototype creates nothing real and never asks for a seed.</p>' +
      (g === 0 ? '<div class="formfoot"><button class="btn btn--navy" type="button" id="b-sgen" data-action="setup-generate" data-primary>Generate demo Q-Key</button></div>'
        : '<ul class="gen" aria-live="polite">' + li(1, 'Deriving 1,024 one-time keys') + li(2, 'Building the Merkle tree') + li(3, 'Root ready') + '</ul>' + (g === 4 ? '<p class="note note--ok" style="margin-top:16px"><b>Demo Q-Key ready.</b> Merkle root <span class="num">' + short(s.root) + '</span>, 1,024 one-time keys.</p>' : '')) +
      nav('Continue', g === 4);
  } else if (s.step === 1) {
    body = '<h2 class="card__title" id="suT" tabindex="-1">Choose a default Drip</h2><p class="card__sub">Every withdrawal waits at least this long. A single request can ask for a longer delay, never a shorter one.</p>' +
      '<fieldset class="field"><legend class="sr-only">Default Drip</legend><div class="choices choices--2">' + DRIPS.map(d => '<label class="choice' + (s.drip === d.id ? ' is-on' : '') + '"><input type="radio" name="su-drip" id="su-drip-' + d.id + '" value="' + d.id + '" data-bind="setup.drip"' + (s.drip === d.id ? ' checked' : '') + '><span class="choice__t">' + d.label + '</span><span class="choice__s">' + d.demo + ' seconds in this demo</span></label>').join('') + '</div></fieldset>' + nav('Continue');
  } else if (s.step === 2) {
    body = '<h2 class="card__title" id="suT" tabindex="-1">Set your addresses</h2><p class="card__sub">Use fictional addresses. Changing the backup address later is possible, but only after the maximum delay.</p>' +
      '<div class="field"><label class="field__label" for="su-backup">Backup address</label><input class="input input--addr" id="su-backup" autocomplete="off" spellcheck="false" placeholder="0x followed by 40 hex characters" value="' + esc(s.backup) + '" data-bind="setup.backup"' + (s.err.backup ? ' aria-invalid="true" aria-describedby="su-backup-err"' : ' aria-describedby="su-backup-help"') + '>' +
      (s.err.backup ? '<p class="field__error" id="su-backup-err" role="alert">' + esc(s.err.backup) + '</p>' : '<p class="field__help" id="su-backup-help">Emergency Spill sends everything here, and nowhere else.</p>') +
      '<button class="btn btn--quiet btn--sm" type="button" id="b-suexb" data-action="setup-example" data-f="backup">Use example address</button></div>' +
      '<div class="field"><label class="field__label" for="su-cancel">Cancel-only address <small>(optional)</small></label><input class="input input--addr" id="su-cancel" autocomplete="off" spellcheck="false" placeholder="0x followed by 40 hex characters" value="' + esc(s.cancel) + '" data-bind="setup.cancel"' + (s.err.cancel ? ' aria-invalid="true" aria-describedby="su-cancel-err"' : ' aria-describedby="su-cancel-help"') + '>' +
      (s.err.cancel ? '<p class="field__error" id="su-cancel-err" role="alert">' + esc(s.err.cancel) + '</p>' : '<p class="field__help" id="su-cancel-help">A separate key that can cancel a pending withdrawal and do nothing else.</p>') +
      '<button class="btn btn--quiet btn--sm" type="button" id="b-suexc" data-action="setup-example" data-f="cancel">Use example address</button></div>' + nav('Continue');
  } else if (s.step === 3) {
    body = '<h2 class="card__title" id="suT" tabindex="-1">Add Timekeepers <span class="muted" style="font-weight:500">(optional)</span></h2><p class="card__sub">A Timekeeper watches your withdrawals and can extend a delay once, by up to ' + TK_EXT.label + '. It can never move funds or cancel.</p>' +
      (s.tks.length ? '<div style="margin-top:10px">' + s.tks.map((a, i) => '<div class="tkrow"><span class="addr">' + esc(a) + '</span><button class="btn btn--line btn--sm" type="button" id="b-sutkrm-' + i + '" data-action="setup-tk-remove" data-i="' + i + '">Remove</button></div>').join('') + '</div>' : '') +
      (s.tks.length < MAX_TK ? '<div class="field"><label class="field__label" for="su-tk">Timekeeper address <small>(up to ' + MAX_TK + ')</small></label><input class="input input--addr" id="su-tk" autocomplete="off" spellcheck="false" placeholder="0x followed by 40 hex characters" value="' + esc(s.tkInput) + '" data-bind="setup.tkInput"' + (s.err.tk ? ' aria-invalid="true" aria-describedby="su-tk-err"' : '') + '>' + (s.err.tk ? '<p class="field__error" id="su-tk-err" role="alert">' + esc(s.err.tk) + '</p>' : '') +
        '<div class="formfoot" style="margin-top:10px"><button class="btn btn--navy btn--sm" type="button" id="b-sutkadd" data-action="setup-tk-add">Add Timekeeper</button><button class="btn btn--quiet btn--sm" type="button" id="b-sutkex" data-action="setup-tk-example">Use example address</button></div></div>' : '<p class="field__help" style="margin-top:12px">Maximum of ' + MAX_TK + ' Timekeepers reached.</p>') +
      nav(s.tks.length ? 'Continue' : 'Continue without a Timekeeper');
  } else {
    const d = dripOf(s.drip);
    body = '<h2 class="card__title" id="suT" tabindex="-1">Review and create</h2><p class="card__sub">This is what the vault would be deployed with.</p>' +
      '<dl class="summary"><div><dt>Q-Key root</dt><dd><span class="num">' + short(s.root) + '</span> · 1,024 one-time keys</dd></div><div><dt>Default Drip</dt><dd>' + d.label + ' (' + d.demo + ' demo seconds)</dd></div><div><dt>Backup address</dt><dd><span class="addr">' + esc(s.backup) + '</span></dd></div><div><dt>Cancel-only</dt><dd>' + (s.cancel ? '<span class="addr">' + esc(s.cancel) + '</span>' : 'Not set') + '</dd></div><div><dt>Timekeepers</dt><dd>' + (s.tks.length ? s.tks.map(a => '<span class="num">' + short(a) + '</span>').join(', ') : 'None') + '</dd></div></dl>' +
      '<p class="note note--warn" style="margin-top:16px"><b>This replaces the current demo vault</b> and its balances, requests, and activity. Reset demo brings the preloaded vault back.</p>' +
      '<div class="formfoot"><button class="btn btn--line" type="button" id="b-sback" data-action="setup-back"' + (s.creating ? ' disabled' : '') + '>Back</button><button class="btn btn--amber" type="submit" id="b-snext" data-primary' + (s.creating ? ' disabled' : '') + '>' + (s.creating ? 'Creating demo vault…' : 'Create demo vault') + '</button></div>';
  }
  return '<header class="view__head"><h1 id="viewTitle" tabindex="-1">Create demo vault</h1><p>The first-time setup, simulated. Nothing is deployed and no key or seed is created.</p></header>' + steps +
    '<form class="card" id="suform" data-form="setup" novalidate aria-labelledby="suT" style="max-width:680px">' + body + '</form>';
}

export const VIEW_FN = { overview: viewOverview, deposit: viewDeposit, withdrawals: viewWithdrawals, security: viewSecurity, setup: viewSetup };

/* ---------- app: vault chip (was renderChip in the prototype) ---------- */
export function vaultChipHtml() {
  const v = E.state.vault, open = E.state.requests.filter(isActive).length;
  return '<b>Demo vault</b><span class="num">' + short(v.address) + '</span><span>' + (open ? open + ' open withdrawal' + (open > 1 ? 's' : '') : v.preloaded ? 'Preloaded example' : 'Created in this session') + '</span>';
}

/** Server-rendered initial state of the landing regions that the runtime later keeps live (AC-34). */
export function landingHtml() {
  return {
    heroCard: heroCardHtml(), panel: panelHtml(), preview: previewHtml(),
    walkScreen: '<div class="wscreen">' + walkScreens.setup() + '</div>',
    walkNote: 'Create a Q-Key on your device, then pick a default Drip, a backup address, and optional Timekeepers.',
    rosette: rosetteHtml(), keys: keysHtml(), dialTicks: dialTicksHtml(), social: socialHtml()
  };
}
