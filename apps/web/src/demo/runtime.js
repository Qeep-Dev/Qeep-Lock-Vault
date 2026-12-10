/*
 * QEEP landing and demo vault runtime, extracted from qeep-v2x1.html (script lines 1958-3309).
 *
 * One shared demo state (src/demo/engine.ts) drives the hero card, the Drip panel, the walkthrough
 * status line, and the demo vault app, exactly as in the approved prototype. Nothing here touches
 * a network, a wallet, or real cryptography: every "authorization" is a labelled simulation.
 *
 * Changes from the prototype: hash routes (#app/<view>) became path routes (/demo/<view>), state
 * and transitions moved to engine.ts, and markup builders moved to templates.js so the server can
 * render the initial landing state. Kept as JavaScript to preserve the approved behavior line by line.
 */
import { E, isActive, reqById, available, keysLeft, nextKey, progress, featured, CHANGE_TEXT, requestWithdrawal, cancelRequest, extendRequest, executeRequest, deposit, spill, queueChange, applyChange, createVault, resetDemo, resetUi, logAct } from './engine';
import { ADDR, dripOf, dripIdx, MAX_DELAY, TK_EXT, MAX_TK, CHAIN, ASSETS, SYMS, PRESET, VIEWS, TITLES, hex } from './fixtures';
import { esc, ic, fmtInt, fmt, amt, parseAmount, isAddr, short, hms, cells, cap } from './format';
import { heroCardHtml, panelHtml, dialTicksHtml, rosetteHtml, keysHtml, socialHtml, previewHtml, WALK_META, walkScreens, VIEW_FN, vaultChipHtml } from './templates';

let started = false;

/** Starts the runtime once per document. Returns false when it was already running. */
export function start() {
if (started) return false;
started = true;

/* Old prototype links (/#app/<view>) keep working: they become /demo/<view> before the first route. */
(function () {
  const m = /^#app(?:\/([a-z]*))?$/.exec(location.hash);
  if (location.pathname === '/' && m) history.replaceState(null, '', '/demo/' + (VIEWS.indexOf(m[1]) >= 0 ? m[1] : 'overview'));
})();

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
const fail = error => ({ ok: false, error: error });
function resetDemoAll() { resetDemo(); lastF = { id: null, status: null }; }
/* ---------- stage: mood, time arc, and badge (shared by the SVG fallback and the 3D mascot) ---------- */
const Stage = {
  el: $('#scene'), arc: $('#fxArc'), mood: 'idle', base: 'idle', subs: [], timer: 0,
  set: function (mood) {
    if (mood === this.mood) return;
    const prev = this.mood; this.mood = mood; clearTimeout(this.timer);
    this.el.dataset.mood = mood;
    this.el.dataset.arc = mood === 'watching' || mood === 'ready' ? 'on' : mood === 'cancelled' ? 'stopped' : 'off';
    this.el.dataset.badge = mood === 'cancelled' ? 'on' : 'off';
    if (mood === 'cancelled' || mood === 'executed') { const self = this; this.timer = setTimeout(function () { self.set(self.base); }, mood === 'cancelled' ? 2800 : 1500); }
    this.subs.forEach(function (fn) { try { fn(mood, prev); } catch (e) { /* the 3D layer must never break the demo */ } });
  },
  progress: function (p) { this.arc.style.strokeDashoffset = (100 - 100 * Math.max(0, Math.min(1, p))).toFixed(2); }
};
let lastF = { id: null, status: null };
function syncStage() {
  const r = featured();
  const base = r && r.status === 'pending' ? 'watching' : r && r.status === 'ready' ? 'ready' : 'idle';
  const cur = { id: r ? r.id : null, status: r ? r.status : null };
  const turned = cur.id && cur.id === lastF.id && cur.status !== lastF.status;
  Stage.base = base;
  if (turned && cur.status === 'cancelled') Stage.set('cancelled');
  else if (turned && cur.status === 'executed') Stage.set('executed');
  else if (base !== 'idle' || (Stage.mood !== 'cancelled' && Stage.mood !== 'executed')) Stage.set(base);
  lastF = cur;
}

/* ---------- DOM writers for the shared templates ---------- */
function renderHeroCard() { $('#heroCard').innerHTML = heroCardHtml(); }
function renderPanel() { $('#dripPanel').innerHTML = panelHtml(); Dial.sync(); renderIsland(); }

/* ---------- landing: live chip in the island (shows the Drip while a withdrawal is open) ---------- */
function renderIsland() {
  const el = $('#islandLive'); if (!el) return;
  const live = E.state.requests.filter(isActive), r = live[live.length - 1];
  if (!r) { el.classList.remove('is-on'); el.setAttribute('tabindex', '-1'); el.setAttribute('aria-hidden', 'true'); return; }
  el.classList.add('is-on'); el.removeAttribute('tabindex'); el.removeAttribute('aria-hidden');
  el.setAttribute('aria-label', (r.status === 'pending' ? 'Withdrawal pending.' : 'Withdrawal ready to execute.') + ' Go to the Drip dial.');
  el.innerHTML = '<span class="island__dot" aria-hidden="true"></span>' + (r.status === 'pending'
    ? '<span class="num" data-cd="' + r.id + '" data-plain>' + hms(r.deadline - Date.now()) + '</span><span>Drip</span>'
    : '<span>Ready to execute</span>');
}

/* ---------- landing: the dial around the mascot ---------- */
const Dial = {
  el: $('#dial'), arc: $('#dialArc'), hand: $('#dialHand'),
  build: function () { $('#dialTicks').innerHTML = dialTicksHtml(); },
  sync: function () {
    const r = featured();
    this.el.dataset.state = r ? r.status : 'idle';
    this.el.dataset.mood = Stage.mood;
  },
  progress: function (p) {
    const st = this.el.dataset.state;
    const v = st === 'cancelled' || st === 'idle' ? 0 : Math.max(0, Math.min(1, p));   // a cancelled request winds back to zero
    this.arc.style.strokeDashoffset = (100 - 100 * v).toFixed(2);
    this.hand.style.transform = 'rotate(' + (v * 360).toFixed(2) + 'deg)';
  }
};
Stage.pv = 0;
Stage.progress = (function (base) { return function (p) { this.pv = p; base.call(this, p); Dial.progress(p); }; })(Stage.progress);
Stage.subs.push(function () { Dial.sync(); });

function buildRosette() { const host = $('#rosette'); if (host) host.innerHTML = rosetteHtml(); }
function buildKeys() { const g = $('#gKeys'); if (g) g.innerHTML = keysHtml(); }
function renderSocial() { const host = $('#socialSlot'); if (host) host.innerHTML = socialHtml(); }
function renderPreview() { $('#previewFrame').innerHTML = previewHtml(); }

const Walk = (function () {
  const META = WALK_META, screens = walkScreens;
  const tabs = $$('#walkTabs .wstep'), order = tabs.map(t => t.dataset.wstep);
  const screen = $('#walkScreen'), panel = $('#walkPanel');
  let cur = '', timer = 0;
  const wide = () => window.innerWidth > 940 && !RM.matches;      // only then does scrolling pick the step
  function fill(name) { screen.innerHTML = '<div class="wscreen">' + screens[name]() + '</div>'; }
  function set(name, instant) {
    if (!screens[name] || name === cur) return;
    cur = name;
    const m = META[name];
    tabs.forEach(function (t) { const on = t.dataset.wstep === name; t.classList.toggle('is-on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1; });
    panel.setAttribute('aria-labelledby', 'wtab-' + name);
    $('#walkTitle').textContent = m.title;
    $('#walkNote').textContent = $('#wtab-' + name + ' .wstep__t > span').textContent;
    const link = $('#walkLink'); link.href = m.href; link.innerHTML = m.label + ic('arrow-right');
    clearTimeout(timer);
    if (instant || RM.matches) { screen.classList.remove('is-out'); fill(name); return; }
    screen.classList.add('is-out');
    timer = setTimeout(function () { fill(name); screen.classList.remove('is-out'); }, 170);
  }
  function choose(name, focus) {
    set(name);
    const t = $('#wtab-' + name);
    if (focus) t.focus({ preventScroll: true });
    if (wide()) { const r = t.getBoundingClientRect(); Scroll.glideTo(r.top + window.scrollY + r.height / 2 - window.innerHeight * 0.5, 700); }
    else if (t.scrollIntoView) t.scrollIntoView({ block: 'nearest', inline: 'center', behavior: RM.matches ? 'auto' : 'smooth' });
  }
  function nearest() {      // called from the scroll loop on wide screens
    if (!wide() || Scroll.S.gliding) return;
    let best = cur, bestD = Infinity; const mid = window.innerHeight * 0.5;
    tabs.forEach(function (t) { const r = t.getBoundingClientRect(), d = Math.abs((r.top + r.bottom) / 2 - mid); if (d < bestD) { bestD = d; best = t.dataset.wstep; } });
    const box = $('#walkTabs').getBoundingClientRect();
    if (box.bottom > 0 && box.top < window.innerHeight) set(best);
  }
  function init() {
    set(order[0], true);
    $('#walkTabs').addEventListener('click', function (e) { const t = e.target.closest ? e.target.closest('.wstep') : null; if (t) choose(t.dataset.wstep, false); });
    $('#walkTabs').addEventListener('keydown', function (e) {
      const i = order.indexOf(cur); let j = -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') j = (i + 1) % order.length;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') j = (i - 1 + order.length) % order.length;
      else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = order.length - 1;
      if (j < 0) return;
      e.preventDefault(); e.stopPropagation();      // the page-level key listener would cancel the glide that follows
      choose(order[j], true);
    });
  }
  return { init: init, set: set, nearest: nearest, get current() { return cur; } };
})();

function renderApp() { if (!E.route.app) return; $('#appView').innerHTML = VIEW_FN[E.route.view](); applyBusy(); }
function renderChip() {
  const open = E.state.requests.filter(isActive).length, chg = E.state.changes.length;
  const chip = $('#vaultChip');
  chip.dataset.live = open ? '1' : '0';
  chip.innerHTML = vaultChipHtml();
  $$('[data-badge-for]').forEach(function (el) {
    const n = el.dataset.badgeFor === 'withdrawals' ? open : chg;
    el.hidden = !n; el.textContent = n ? String(n) : '';
    if (n) el.setAttribute('aria-label', n + (el.dataset.badgeFor === 'withdrawals' ? ' open' : ' pending'));
  });
  const top = $('#apptopVault'); if (top) top.textContent = short(E.state.vault.address);
}

function renderAll() { renderHeroCard(); renderPanel(); renderPreview(); renderChip(); renderApp(); }

/* Re-rendering replaces nodes, so restore focus (and caret) to the same control by id. */
function keepFocus(fn) {
  const a = document.activeElement, id = a && a.id, region = a && a.closest ? a.closest('[data-region]') : null, regionId = region && region.id;
  let sel = null;
  if (a && a.tagName === 'INPUT' && a.type === 'text') { try { sel = [a.selectionStart, a.selectionEnd]; } catch (e) { sel = null; } }
  fn();
  if (!a || a === document.body || document.contains(a)) return;
  const same = id && document.getElementById(id);
  if (same && !same.disabled) { same.focus({ preventScroll: true }); if (sel) { try { same.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not a text field */ } } return; }
  const rg = (regionId && document.getElementById(regionId)) || (E.route.app ? $('#appView') : null);
  if (!rg) return;
  const t = rg.querySelector('[data-primary]:not([disabled])') || rg;
  if (t === rg && !rg.hasAttribute('tabindex')) rg.setAttribute('tabindex', '-1');
  t.focus({ preventScroll: true });
}
let liveTimer = 0;
function announce(msg) { const el = $('#live'); el.textContent = ''; clearTimeout(liveTimer); liveTimer = setTimeout(function () { el.textContent = msg; }, 60); }
function commit(msg) { keepFocus(renderAll); syncStage(); paint(Date.now()); if (msg) announce(msg); }
function redraw() { keepFocus(renderApp); paint(Date.now()); }

/* ---------- ticker: deadlines are timestamps, so this stays correct across tabs and views ---------- */
function setCd(el, str) {
  if (el.dataset.v === str) return;
  el.dataset.v = str;
  if (el.hasAttribute('data-plain')) { el.textContent = str; return; }
  const c = el.querySelector('.cd'), s = el.querySelector('.sr-only');
  if (c) c.innerHTML = cells(str);
  if (s) s.textContent = str + ' remaining';
}
function paint(now) {
  $$('[data-cd]').forEach(function (el) {
    const k = el.dataset.cd, r = k.charAt(0) === 'W' ? reqById(k) : null, c = r ? null : E.state.changes.find(x => x.id === k);
    if (r) setCd(el, hms(r.deadline - now)); else if (c) setCd(el, hms(c.effectiveAt - now));
  });
  $$('[data-bar]').forEach(function (el) { const r = reqById(el.dataset.bar); if (r) el.style.transform = 'scaleX(' + progress(r, now).toFixed(4) + ')'; });
  $$('[data-ring]').forEach(function (el) { const r = reqById(el.dataset.ring); if (r) el.style.strokeDashoffset = (100 - 100 * progress(r, now)).toFixed(2); });
  const f = featured();
  Stage.progress(f ? progress(f, now) : 0);
}
function tick() {
  const now = Date.now(); let changed = false, msg = '';
  E.state.requests.forEach(function (r) {
    if (r.status === 'pending' && now >= r.deadline) {
      r.status = 'ready'; changed = true; msg = r.id + ' is ready to execute.';
      logAct(r.id + ' finished its Drip and is ready to execute', amt(r.amount, r.asset) + ' stays in the vault until someone executes.');
      if (E.route.app) Toast.show({ title: r.id + ' is ready to execute', text: amt(r.amount, r.asset) + ' stays in the vault until someone executes.', action: { label: 'View request', href: '/demo/withdrawals', focus: 'req-' + r.id } });
    }
  });
  const due = E.state.changes.filter(c => now >= c.effectiveAt);
  if (due.length) {
    due.forEach(function (c) { applyChange(c); if (E.route.app) Toast.show({ title: 'Change applied', text: cap(CHANGE_TEXT[c.type](c)) + '.' }); });
    E.state.changes = E.state.changes.filter(c => now < c.effectiveAt); changed = true; msg = 'A pending change has taken effect.';
  }
  if (changed) commit(E.route.app ? '' : msg); else paint(now);
}

/* ---------- loading E.state on buttons, and toasts ----------
   Every app action that submits something shows a busy button first and ends with a toast.
   Nothing here talks to a network: the short wait stands in for signing and sending. */
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
function runBusy(id, label, fn, ms) {
  if (E.ui.busy[id]) return false;      // a second click while busy does nothing
  Toast.retry();
  E.ui.busy[id] = label; redraw();
  setTimeout(function () { delete E.ui.busy[id]; fn(); }, RM.matches ? 160 : (ms || 650));
  return true;
}
function applyBusy() {
  Object.keys(E.ui.busy).forEach(function (id) {
    const b = document.getElementById(id); if (!b) return;
    b.classList.add('is-busy'); b.setAttribute('aria-disabled', 'true'); b.setAttribute('aria-busy', 'true');
    b.innerHTML = '<span class="spin" aria-hidden="true"></span>' + esc(E.ui.busy[id]);
  });
}
const Toast = (function () {
  const host = $('#toasts'), live = {};
  let seq = 0;
  function close(el) {
    if (!el || el.dataset.out) return;
    el.dataset.out = '1';
    const t = live[el.id]; if (t) { clearTimeout(t.timer); delete live[el.id]; }
    el.classList.add('is-out');
    setTimeout(function () { if (el.parentNode) el.remove(); }, 240);
  }
  function pause(el) { const t = live[el.id]; if (!t || !t.timer) return; clearTimeout(t.timer); t.timer = 0; t.left -= Date.now() - t.at; }
  function resume(el) { const t = live[el.id]; if (!t || t.timer) return; t.at = Date.now(); t.timer = setTimeout(function () { close(el); }, Math.max(700, t.left)); }
  function show(o) {
    if (!host) return null;
    const err = o.tone === 'err', ms = err ? 0 : (RM.matches ? 8000 : 5200);      // failures stay until dismissed
    const el = document.createElement('div');
    el.className = 'toast toast--' + (err ? 'err' : 'ok'); el.id = 'toast-' + (++seq);
    if (err) el.setAttribute('role', 'alert');
    el.innerHTML = '<span class="toast__i" aria-hidden="true">' + ic(err ? 'alert' : 'check') + '</span>' +
      '<div class="toast__x"><b>' + esc(o.title) + '</b>' + (o.text ? '<p>' + esc(o.text) + '</p>' : '') +
      (o.action ? '<a class="toast__act" href="' + esc(o.action.href) + '"' + (o.action.focus ? ' data-focus="' + esc(o.action.focus) + '"' : '') + '>' + esc(o.action.label) + ic('arrow-right') + '</a>' : '') + '</div>' +
      '<button class="toast__close" type="button" aria-label="Dismiss notification" data-action="toast-close">' + ic('x') + '</button>' +
      (ms ? '<span class="toast__bar" aria-hidden="true"><i style="animation-duration:' + ms + 'ms"></i></span>' : '');
    host.prepend(el);
    $$('.toast', host).filter(t => !t.dataset.out).slice(3).forEach(close);
    if (ms) {
      live[el.id] = { left: ms, at: Date.now(), timer: setTimeout(function () { close(el); }, ms) };
      el.addEventListener('mouseenter', function () { pause(el); });
      el.addEventListener('mouseleave', function () { if (!el.contains(document.activeElement)) resume(el); });
      el.addEventListener('focusin', function () { pause(el); });
      el.addEventListener('focusout', function () { resume(el); });
    }
    return el;
  }
  function clear() { $$('.toast', host).forEach(function (el) { const t = live[el.id]; if (t) clearTimeout(t.timer); delete live[el.id]; el.remove(); }); }
  function retry() { $$('.toast--err', host).forEach(close); }      // a new attempt replaces the old failure message
  return { show: show, close: close, clear: clear, retry: retry };
})();
function finish(res, ok, failTitle) {      // common end of an app action: re-render, then say what happened
  commit();
  if (res.ok) { if (ok) Toast.show(ok); } else Toast.show({ tone: 'err', title: failTitle || 'That did not go through', text: res.error });
  return res.ok;
}

/* ---------- dialogs ---------- */
const authDlg = $('#authDialog'), spillDlg = $('#spillDialog'), resultDlg = $('#resultDialog');
let authCtx = null, authBusy = false;
function focusLater(id) {
  requestAnimationFrame(function () {
    let n = id && document.getElementById(id);
    if (!n || n.disabled) n = $('#viewTitle');
    if (!n) return;
    if (!/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(n.tagName) && !n.hasAttribute('tabindex')) n.setAttribute('tabindex', '-1');
    n.focus({ preventScroll: id !== 'scP' });
  });
}
function settleDialog(dlg, titleId) {
  if (dlg.scrollHeight <= dlg.clientHeight + 2) return;
  const t = document.getElementById(titleId);
  if (t) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
  dlg.scrollTop = 0;
}
function openAuth(ctx) {
  if (keysLeft() < 1) { Toast.show({ tone: 'err', title: 'No one-time keys left', text: 'Rotate the Q-Key root in Security, then try again.' }); return; }
  Toast.retry();
  authCtx = ctx; authBusy = false;
  const v = E.state.vault;
  const rows = ctx.rows.concat([['Vault', '<span class="addr">' + v.address + '</span>'], ['Chain', CHAIN], ['Nonce', '<span class="num">' + v.nonce + '</span>']]);
  $('#authBody').innerHTML = '<div class="dlg__head"><h2 id="authTitle">' + esc(ctx.title) + '</h2><span class="sim">Simulation</span></div>' +
    '<p class="dlg__lede">' + ctx.lede + '</p>' +
    '<dl class="summary">' + rows.map(r => '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl>' +
    '<div class="dlg__key">' + ic('key') + '<p><b class="num">One-time key ' + nextKey() + ' of ' + fmtInt(v.keysTotal) + '.</b> It signs exactly what is listed above, then the vault refuses that key forever. No real signature is created in this demo.</p></div>' +
    (ctx.fixed ? '<p class="note" style="margin-top:12px">' + ctx.fixed + '</p>' : '') +
    '<div class="dlg__foot"><button class="btn btn--line" type="button" data-action="auth-close">Back</button><button class="btn btn--amber" type="button" id="authGo" data-action="auth-go" autofocus>Authorize with demo Q-Key</button></div>';
  authDlg._returnId = ctx.trigger || null;
  authDlg.showModal();
  settleDialog(authDlg, 'authTitle');
}
authDlg.addEventListener('close', function () { authBusy = false; authCtx = null; focusLater(authDlg._returnId); });
spillDlg.addEventListener('close', function () { focusLater(spillDlg._returnId); });
resultDlg.addEventListener('close', function () { const go = resultDlg._go; resultDlg._go = null; if (go && location.pathname !== go) navigate(go); else focusLater('viewTitle'); });
function openSpill() {
  const v = E.state.vault, open = E.state.requests.filter(isActive);
  spillDlg.classList.add('dlg--danger');
  $('#spillBody').innerHTML = '<div class="dlg__head"><h2 id="spillTitle">Spill everything to backup?</h2><span class="sim">Simulation</span></div>' +
    '<p class="dlg__lede">Every supported asset leaves this vault at once. This cannot be undone from the vault.</p>' +
    '<dl class="summary">' + SYMS.map(k => '<div><dt>' + ASSETS[k].sym + ' <span class="muted">· ' + ASSETS[k].kind + '</span></dt><dd class="num">' + amt(E.state.balances[k], k) + '</dd></div>').join('') +
    '<div><dt>Destination</dt><dd>Backup address<br><span class="addr">' + esc(v.backup) + '</span></dd></div>' +
    '<div><dt>Open withdrawals</dt><dd>' + (open.length ? open.length + ' will be closed: ' + open.map(r => r.id).join(', ') : 'None') + '</dd></div></dl>' +
    '<div class="dlg__key">' + ic('key') + '<p><b class="num">Q-Key authorization, one-time key ' + nextKey() + ' of ' + fmtInt(v.keysTotal) + '.</b> It approves only this Spill to the backup address above. No real signature is created in this demo.</p></div>' +
    '<div class="dlg__foot"><button class="btn btn--line" type="button" id="spillKeep" data-action="spill-close" autofocus>Keep assets in vault</button><button class="btn btn--danger" type="button" id="spillGo" data-action="spill-go">Authorize and spill</button></div>';
  spillDlg._returnId = 'b-spill';
  spillDlg.showModal();
  settleDialog(spillDlg, 'spillTitle');
}
function showSpillDone(moved, dest, closed, key) {      // the same dialog turns into the result
  spillDlg.classList.remove('dlg--danger');
  $('#spillBody').innerHTML = '<div class="dlg__done" aria-hidden="true">' + ic('check') + '</div>' +
    '<h2 class="dlg__h" id="spillTitle">Spill complete</h2>' +
    '<p class="dlg__lede">Every supported asset was sent to the backup address. The vault is empty.</p>' +
    '<dl class="summary">' + moved.map(m => '<div><dt>' + m[0] + ' sent</dt><dd class="num">' + amt(m[1], m[0]) + '</dd></div>').join('') +
    '<div><dt>Destination</dt><dd>Backup address<br><span class="addr">' + esc(dest) + '</span></dd></div>' +
    '<div><dt>Withdrawals closed</dt><dd>' + (closed.length ? closed.join(', ') : 'None were open') + '</dd></div>' +
    '<div><dt>Authorized with</dt><dd class="num">One-time key ' + key + '</dd></div></dl>' +
    '<div class="dlg__foot"><button class="btn btn--navy" type="button" id="spillDone" data-action="spill-close">Done</button></div>';
  spillDlg._returnId = 'viewTitle';
  spillDlg.scrollTop = 0;
  const b = $('#spillDone'); if (b) b.focus();
}
function openResult(o) {
  $('#resultBody').innerHTML = '<div class="dlg__done" aria-hidden="true">' + ic('check') + '</div>' +
    '<h2 class="dlg__h" id="resultTitle">' + esc(o.title) + '</h2><p class="dlg__lede">' + esc(o.lede) + '</p>' +
    '<dl class="summary">' + o.rows.map(r => '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl>' +
    '<div class="dlg__foot"><button class="btn btn--amber" type="button" id="resultGo" data-action="result-close" autofocus>' + esc(o.button) + '</button></div>';
  resultDlg._go = o.go || null;
  resultDlg.showModal();
  settleDialog(resultDlg, 'resultTitle');
}

/* ---------- form handlers ---------- */
function wformValues() {
  const f = E.ui.wform;
  return { asset: f.asset, amount: parseAmount(f.amount), to: f.destMode === 'custom' ? f.custom.trim() : ADDR[f.destMode], dripId: f.dripId || E.state.vault.drip };
}
function wformValidate() {
  const f = E.ui.wform, o = wformValues(), e = {};
  if (!Number.isInteger(o.amount) || o.amount <= 0) e.amount = 'Enter an amount greater than zero, with up to two decimals.';
  else if (o.amount > available(o.asset)) e.amount = 'Only ' + amt(Math.max(0, available(o.asset)), o.asset) + ' is available to request.';
  if (!isAddr(o.to)) e.to = 'Enter a destination address: 0x followed by 40 hex characters.';
  if (dripIdx(o.dripId) < dripIdx(E.state.vault.drip)) e.drip = 'The delay cannot be shorter than this vault’s default Drip (' + dripOf(E.state.vault.drip).label + ').';
  f.err = e;
  return Object.keys(e).length ? null : o;
}
function invalid(fieldId, title) {      // inline error is already rendered next to the field; the toast only summarises
  const n = document.getElementById(fieldId); if (n) n.focus();
  Toast.retry();
  Toast.show({ tone: 'err', title: title, text: 'Check the highlighted field and try again.' });
}
const queued = { title: 'Change queued', text: 'It takes effect after the maximum delay, ' + MAX_DELAY.demo + ' demo seconds.', action: { label: 'See pending changes', href: '/demo/security', focus: 'scP' } };
const FORMS = {
  wform: function () {
    const o = wformValidate();
    redraw();
    if (!o) { invalid(E.ui.wform.err.to ? (E.ui.wform.destMode === 'custom' ? 'w-custom' : 'w-dest-custom') : E.ui.wform.err.amount ? 'w-amount' : 'w-drip-' + E.state.vault.drip, 'Request not sent'); return; }
    const d = dripOf(o.dripId);
    openAuth({
      title: 'Authorize this withdrawal', trigger: 'b-wsub',
      lede: 'Your Q-Key is about to approve one request. Check every line: it cannot be edited after signing.',
      rows: [['Action', 'Request withdrawal'], ['Asset', ASSETS[o.asset].name + ' (' + o.asset + ') · ' + ASSETS[o.asset].kind], ['Amount', '<span class="num">' + amt(o.amount, o.asset) + '</span>'], ['Destination', '<span class="addr">' + esc(o.to) + '</span>'], ['Drip', d.label + ' (' + d.demo + ' demo seconds)']],
      fixed: '<b>After the Drip, anyone can execute this request.</b> The asset, amount, and destination stay exactly as listed. Until then you can cancel it.',
      onConfirm: function () {
        const res = requestWithdrawal({ asset: o.asset, amount: o.amount, to: o.to, dripId: o.dripId, source: 'app' });
        if (res.ok) { E.ui.wform.amount = ''; E.ui.wform.err = {}; authDlg._returnId = 'b-cq-' + res.request.id; }
        else E.ui.wform.err = { amount: res.error };
        finish(res, res.ok && { title: 'Withdrawal requested', text: amt(o.amount, o.asset) + ' to ' + short(o.to) + '. The Drip ends in ' + d.demo + ' seconds.', action: { label: 'View request', href: '/demo/withdrawals', focus: 'req-' + res.request.id } }, 'Request not sent');
      }
    });
  },
  dform: function () {
    const f = E.ui.dform, n = parseAmount(f.amount);
    f.done = '';
    if (!Number.isInteger(n) || n <= 0) { f.err = 'Enter an amount greater than zero, with up to two decimals.'; redraw(); invalid('d-amount', 'Deposit not added'); return; }
    f.err = ''; redraw();
    const sym = f.asset;
    runBusy('b-dep', 'Adding deposit…', function () {
      const res = deposit(sym, n);
      if (!res.ok) f.err = res.error;
      finish(res, res.ok && { title: 'Deposit added', text: amt(n, sym) + '. Vault balance ' + amt(E.state.balances[sym], sym) + '.', action: { label: 'View balances', href: '/demo/overview', focus: 'ovA' } }, 'Deposit not added');
    });
  },
  tkform: function () {
    const s = E.ui.sec, addr = s.tkInput.trim();
    const pre = !isAddr(addr) ? 'Enter an address: 0x followed by 40 hex characters.' : E.state.vault.timekeepers.indexOf(addr) >= 0 ? 'That address is already a Timekeeper.' : E.state.changes.some(c => c.type === 'tk-add' && c.addr === addr) ? 'That address is already waiting to be added.' : '';
    s.tkErr = pre; redraw();
    if (pre) { invalid('s-tk', 'Timekeeper not added'); return; }
    openAuth({
      title: 'Authorize a Timekeeper change', trigger: 'b-tkadd',
      lede: 'Adding a Timekeeper is a sensitive change, so it waits out the maximum delay before it applies.',
      rows: [['Action', 'Add Timekeeper'], ['Timekeeper', '<span class="addr">' + esc(addr) + '</span>'], ['It can', 'Extend a pending withdrawal once, by up to ' + TK_EXT.label], ['It cannot', 'Move funds, change a destination, or cancel'], ['Applies after', MAX_DELAY.label + ' (' + MAX_DELAY.demo + ' demo seconds)']],
      onConfirm: function () { const res = queueChange('tk-add', { addr: addr }); if (res.ok) { s.tkInput = ''; s.tkErr = ''; authDlg._returnId = 'scP'; } else s.tkErr = res.error; finish(res, queued, 'Change not queued'); }
    });
  },
  backupform: function () {
    const s = E.ui.sec, addr = s.backupInput.trim();
    const pre = !isAddr(addr) ? 'Enter an address: 0x followed by 40 hex characters.' : addr === E.state.vault.backup ? 'That is already the backup address.' : '';
    s.backupErr = pre; redraw();
    if (pre) { invalid('s-backup', 'Backup address not changed'); return; }
    openAuth({
      title: 'Authorize a backup address change', trigger: 'b-bksub',
      lede: 'The backup address is where Emergency Spill sends everything, so a change waits out the maximum delay.',
      rows: [['Action', 'Change backup address'], ['Current', '<span class="addr">' + esc(E.state.vault.backup) + '</span>'], ['New', '<span class="addr">' + esc(addr) + '</span>'], ['Applies after', MAX_DELAY.label + ' (' + MAX_DELAY.demo + ' demo seconds)']],
      fixed: 'Until it applies, Emergency Spill still sends to the current backup address.',
      onConfirm: function () { const res = queueChange('backup', { addr: addr }); if (res.ok) { s.backupInput = ''; s.backupErr = ''; s.backupOpen = false; authDlg._returnId = 'scP'; } else s.backupErr = res.error; finish(res, queued, 'Change not queued'); }
    });
  },
  setup: function () {
    const s = E.ui.setup; s.err = {};
    if (E.ui.busy['b-snext']) return;
    if (s.step === 0 && s.gen !== 4) return;
    if (s.step === 2) {
      s.backup = s.backup.trim(); s.cancel = s.cancel.trim();
      if (!isAddr(s.backup)) s.err.backup = 'Enter a backup address: 0x followed by 40 hex characters.';
      if (s.cancel && !isAddr(s.cancel)) s.err.cancel = 'Enter an address in the same format, or leave this empty.';
      else if (s.cancel && s.cancel === s.backup) s.err.cancel = 'Use a different address from the backup address.';
      if (s.err.backup || s.err.cancel) { redraw(); invalid(s.err.backup ? 'su-backup' : 'su-cancel', 'Address needed'); return; }
    }
    if (s.step === 3 && s.tkInput.trim()) { if (!setupAddTk()) return; }
    if (s.step < 4) { s.step += 1; redraw(); focusLater('suT'); return; }
    const cfg = { root: s.root, drip: s.drip, backup: s.backup, cancel: s.cancel, tks: s.tks.slice() };
    runBusy('b-snext', 'Creating demo vault…', function () {
      createVault(cfg);
      resetUi(); lastF = { id: null, status: null };
      commit();
      const v = E.state.vault;
      openResult({
        title: 'Demo vault created', lede: 'It is empty for now. Simulate a deposit to try a withdrawal.', button: 'Continue to Deposit', go: '/demo/deposit',
        rows: [['Vault address', '<span class="addr">' + v.address + '</span>'], ['Q-Key', '<span class="num">' + short(v.root) + '</span> · 1,024 one-time keys'], ['Default Drip', dripOf(v.drip).label + ' (' + dripOf(v.drip).demo + ' demo seconds)'], ['Backup address', '<span class="addr">' + esc(v.backup) + '</span>'], ['Cancel-only', v.cancelAddr ? '<span class="addr">' + esc(v.cancelAddr) + '</span>' : 'Not set'], ['Timekeepers', v.timekeepers.length ? v.timekeepers.map(a => '<span class="num">' + short(a) + '</span>').join(', ') : 'None']]
      });
    }, 900);
  }
};
function setupAddTk() {
  const s = E.ui.setup, a = s.tkInput.trim();
  const err = !isAddr(a) ? 'Enter an address: 0x followed by 40 hex characters.' : s.tks.indexOf(a) >= 0 ? 'That address is already on the list.' : s.tks.length >= MAX_TK ? 'Maximum of ' + MAX_TK + ' Timekeepers.' : '';
  s.err.tk = err;
  if (err) { redraw(); invalid('su-tk', 'Timekeeper not added'); return false; }
  s.tks.push(a); s.tkInput = ''; redraw(); return true;
}
function exampleTk(used) { return ADDR.tk.find(a => used.indexOf(a) < 0) || ADDR.tk[0]; }

/* ---------- click actions ---------- */
function scrollToDrip() {
  Scroll.glideTo(Scroll.anchorY('drip'), 1700, function () { const t = $('#dripPanel [data-primary]'); if (t) t.focus({ preventScroll: true }); });
}
function startLandingDemo(from) {
  let say = '';
  if (!E.state.requests.some(isActive)) {
    const res = requestWithdrawal({ asset: PRESET.asset, amount: PRESET.amount, to: ADDR.dest1, dripId: E.state.vault.drip, source: 'landing' });
    if (res.ok) say = res.say;
    else { const last = E.state.requests[E.state.requests.length - 1]; if (last) E.state.landingDismissed = last.id; say = 'The demo vault has less than ' + amt(PRESET.amount, PRESET.asset) + ' available.'; }
  }
  commit(say);
  if (from === 'hero') setTimeout(scrollToDrip, RM.matches ? 0 : 750);
}
function withFeatured(fn) { const r = featured(); if (!r) return; const res = fn(r); commit(res.ok ? res.say : ''); }
function reqAction(el, label, run, ok, failTitle, ms) {      // one busy button, one result toast
  const id = el.dataset.id;
  runBusy(el.id, label, function () { const res = run(id); finish(res, res.ok && ok(res.request), failTitle); }, ms);
}
const ACTIONS = {
  'landing-start': function (el) { startLandingDemo(el.dataset.from || 'panel'); },
  'landing-cancel': function () { withFeatured(r => cancelRequest(r.id, 'qkey')); },
  'landing-execute': function () { withFeatured(r => executeRequest(r.id)); },
  'landing-again': function () { const r = featured(); if (r) E.state.landingDismissed = r.id; startLandingDemo('panel'); },
  'reset-demo': function (el) {
    if (el.dataset.busy) return;
    if (!E.route.app) { resetDemoAll(); commit('Demo reset. The preloaded vault is back.'); return; }
    const old = el.innerHTML;
    el.dataset.busy = '1'; el.classList.add('is-busy'); el.setAttribute('aria-disabled', 'true');
    el.innerHTML = '<span class="spin" aria-hidden="true"></span>Resetting…';
    setTimeout(function () {
      delete el.dataset.busy; el.classList.remove('is-busy'); el.removeAttribute('aria-disabled'); el.innerHTML = old;
      resetDemoAll(); commit(); Toast.clear();
      Toast.show({ title: 'Demo reset', text: 'The preloaded vault is back, with 2.40 ETH.' });
      focusLater('viewTitle');
    }, RM.matches ? 150 : 520);
  },
  'notice-close': function () { E.ui.notice = null; redraw(); focusLater('viewTitle'); },
  'toast-close': function (el) { Toast.close(el.closest('.toast')); },
  'activity-toggle': function () { E.ui.activityAll = !E.ui.activityAll; redraw(); },
  'req-cancel-qkey': function (el) {
    reqAction(el, 'Signing with Q-Key…', id => cancelRequest(id, 'qkey'),
      r => ({ title: 'Withdrawal cancelled', text: amt(r.amount, r.asset) + ' stays in the vault. One-time key ' + E.state.vault.keysUsed + ' used.' }), 'Could not cancel', 560);
  },
  'req-cancel-addr': function (el) {
    reqAction(el, 'Cancelling…', id => cancelRequest(id, 'addr'),
      r => ({ title: 'Cancelled by the cancel-only address', text: amt(r.amount, r.asset) + ' stays in the vault. No Q-Key was used.' }), 'Could not cancel');
  },
  'req-extend': function (el) {
    reqAction(el, 'Extending…', id => extendRequest(id),
      r => ({ title: 'Delay extended by ' + TK_EXT.label, text: TK_EXT.demo + ' demo seconds added to ' + r.id + '. No further extension is allowed.' }), 'Could not extend');
  },
  'req-execute': function (el) {
    reqAction(el, 'Executing…', id => executeRequest(id),
      r => ({ title: 'Withdrawal executed', text: amt(r.amount, r.asset) + ' sent to ' + short(r.to) + '. Vault balance ' + amt(E.state.balances[r.asset], r.asset) + '.', action: { label: 'View balances', href: '/demo/overview', focus: 'ovA' } }), 'Could not execute');
  },
  'wform-max': function () { const f = E.ui.wform; f.amount = fmt(Math.max(0, available(f.asset))).replace(/,/g, ''); f.err.amount = ''; redraw(); const n = $('#w-amount'); if (n) n.focus(); },
  'wform-example': function () { E.ui.wform = { asset: PRESET.asset, destMode: 'dest1', custom: '', amount: fmt(PRESET.amount), dripId: E.state.vault.drip, err: {} }; redraw(); focusLater('b-wsub'); },
  'dep-chip': function (el) { E.ui.dform.amount = el.dataset.v; E.ui.dform.err = ''; redraw(); },
  'copy-addr': function () {
    const text = E.state.vault.address;
    const done = function () { E.ui.copied = true; redraw(); Toast.show({ title: 'Address copied', text: 'Remember this is a fictional address.' }); setTimeout(function () { E.ui.copied = false; if (E.route.app && E.route.view === 'deposit') redraw(); }, 2200); };
    const fallback = function () { const n = $('#vaultAddr'); if (n) { const range = document.createRange(); range.selectNodeContents(n); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); } Toast.show({ title: 'Address selected', text: 'Copy it with your keyboard.' }); };
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback(); } catch (e) { fallback(); }
  },
  'tk-example': function () { const used = E.state.vault.timekeepers.concat(E.state.changes.filter(c => c.type === 'tk-add').map(c => c.addr)); E.ui.sec.tkInput = exampleTk(used); E.ui.sec.tkErr = ''; redraw(); focusLater('b-tkadd'); },
  'tk-remove': function (el) {
    const addr = el.dataset.addr, id = el.id;
    openAuth({
      title: 'Authorize a Timekeeper change', trigger: id,
      lede: 'Removing a Timekeeper also waits out the maximum delay, so nobody can quietly drop your watcher.',
      rows: [['Action', 'Remove Timekeeper'], ['Timekeeper', '<span class="addr">' + esc(addr) + '</span>'], ['Applies after', MAX_DELAY.label + ' (' + MAX_DELAY.demo + ' demo seconds)']],
      fixed: 'Until it applies, this Timekeeper can still extend a pending withdrawal.',
      onConfirm: function () { const res = queueChange('tk-remove', { addr: addr }); authDlg._returnId = 'scP'; finish(res, queued, 'Change not queued'); }
    });
  },
  'backup-open': function () { E.ui.sec.backupOpen = true; redraw(); focusLater('s-backup'); },
  'backup-close': function () { E.ui.sec.backupOpen = false; E.ui.sec.backupErr = ''; redraw(); focusLater('b-bkopen'); },
  'backup-example': function () { E.ui.sec.backupInput = E.state.vault.backup === ADDR.backup2 ? ADDR.backup : ADDR.backup2; E.ui.sec.backupErr = ''; redraw(); focusLater('b-bksub'); },
  'root-rotate': function () {
    const root = hex(600 + E.state.rootSeq + E.state.vaultSeq * 50 + 1, 64);
    openAuth({
      title: 'Authorize a Q-Key root change', trigger: 'b-root',
      lede: 'Rotating the root replaces your set of one-time keys. In the real app you would do this before the current keys run out.',
      rows: [['Action', 'Change Q-Key Merkle root'], ['Current root', '<span class="num">' + short(E.state.vault.root) + '</span>'], ['New root', '<span class="num">' + short(root) + '</span> · 1,024 new one-time keys'], ['Applies after', MAX_DELAY.label + ' (' + MAX_DELAY.demo + ' demo seconds)']],
      fixed: 'Until it applies, the current Q-Key keeps authorizing vault actions.',
      onConfirm: function () { E.state.rootSeq += 1; const res = queueChange('root', { root: root }); authDlg._returnId = 'scP'; finish(res, queued, 'Change not queued'); }
    });
  },
  'spill-open': function () { openSpill(); },
  'spill-close': function () { spillDlg.close(); },
  'spill-go': function (el) {
    if (el.disabled) return;
    el.disabled = true; el.innerHTML = '<span class="spin" aria-hidden="true"></span>Signing with Q-Key…'; $('#spillKeep').disabled = true;
    const moved = SYMS.map(k => [k, E.state.balances[k]]), dest = E.state.vault.backup, closed = E.state.requests.filter(isActive).map(r => r.id);
    setTimeout(function () {
      const res = spill();
      commit();
      if (res.ok) showSpillDone(moved, dest, closed, E.state.vault.keysUsed);
      else { spillDlg._returnId = 'viewTitle'; spillDlg.close(); Toast.show({ tone: 'err', title: 'Spill did not run', text: res.error }); }
    }, RM.matches ? 200 : 800);
  },
  'result-close': function () { resultDlg.close(); },
  'auth-close': function () { if (!authBusy) authDlg.close(); },
  'auth-go': function (el) {
    if (authBusy || !authCtx) return;
    authBusy = true; el.disabled = true; el.innerHTML = '<span class="spin" aria-hidden="true"></span>Signing with key ' + nextKey() + '…';
    const ctx = authCtx;
    setTimeout(function () { authDlg.close(); ctx.onConfirm(); }, RM.matches ? 200 : 720);
  },
  'setup-generate': function () {
    const s = E.ui.setup; if (s.gen !== 0) return;
    const step = RM.matches ? 120 : 520;
    s.gen = 1; redraw();
    setTimeout(function () { s.gen = 2; if (E.route.view === 'setup') redraw(); }, step);
    setTimeout(function () { s.gen = 3; if (E.route.view === 'setup') redraw(); }, step * 2);
    setTimeout(function () { s.root = hex(700 + E.state.vaultSeq + 1, 64); s.gen = 4; if (E.route.view === 'setup') { redraw(); focusLater('b-snext'); } announce('Demo Q-Key ready.'); }, step * 3);
  },
  'setup-back': function () { const s = E.ui.setup; if (s.step > 0 && !E.ui.busy['b-snext']) { s.step -= 1; s.err = {}; redraw(); focusLater('suT'); } },
  'setup-example': function (el) { const s = E.ui.setup, f = el.dataset.f; s[f] = f === 'backup' ? ADDR.backup2 : ADDR.cancel; s.err[f] = ''; redraw(); },
  'setup-tk-add': function () { setupAddTk(); },
  'setup-tk-example': function () { E.ui.setup.tkInput = exampleTk(E.ui.setup.tks); E.ui.setup.err.tk = ''; redraw(); focusLater('b-sutkadd'); },
  'setup-tk-remove': function (el) { E.ui.setup.tks.splice(Number(el.dataset.i), 1); redraw(); focusLater('suT'); }
};
document.addEventListener('click', function (e) {
  const link = e.target.closest ? e.target.closest('a.toast__act') : null;
  if (link) {      // a toast's link: go to the place it talks about and put focus there
    const view = link.getAttribute('href').split('/')[2] || 'overview', target = link.dataset.focus;
    Toast.close(link.closest('.toast'));
    if (E.route.app && E.route.view === view) { e.preventDefault(); if (target) { const n = document.getElementById(target); if (n) n.scrollIntoView({ block: 'center', behavior: RM.matches ? 'auto' : 'smooth' }); focusLater(target); } }
    else { if (target) E.ui.pendingFocus = target; e.preventDefault(); navigate(link.getAttribute('href')); }
    return;
  }
  const el = e.target.closest ? e.target.closest('[data-action]') : null;
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
  const fn = ACTIONS[el.dataset.action];
  if (fn) fn(el, e);
});
document.addEventListener('submit', function (e) {
  const f = e.target.closest ? e.target.closest('form[data-form]') : null;
  if (!f) return;
  e.preventDefault();
  const fn = FORMS[f.dataset.form]; if (fn) fn(f);
});
function bind(el) { const b = el.dataset ? el.dataset.bind : null; if (!b) return false; const p = b.split('.'); E.ui[p[0]][p[1]] = el.value; return true; }
document.addEventListener('input', function (e) { if (e.target.type !== 'radio') bind(e.target); });
document.addEventListener('change', function (e) {
  if (e.target.type !== 'radio' || !bind(e.target)) return;
  if (e.target.dataset.bind === 'wform.asset') E.ui.wform.err = {};
  if (e.target.dataset.bind === 'dform.asset') { E.ui.dform.amount = fmt(ASSETS[E.ui.dform.asset].chips[1]).replace(/,/g, ''); E.ui.dform.err = ''; E.ui.dform.done = ''; }
  redraw();
});
/* Keep Tab inside an open dialog: wrap from the last control to the first and back. */
[authDlg, spillDlg, resultDlg].forEach(function (d) {
  d.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    const f = $$('button:not([disabled]), a[href], input:not([disabled])', d);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (e.shiftKey && (cur === first || f.indexOf(cur) < 0)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
  });
});
/* Clicking the dimmed area around a dialog closes it, like pressing Escape. */
[authDlg, spillDlg, resultDlg].forEach(function (d) { d.addEventListener('click', function (e) { if (e.target === d && !authBusy && !(d === spillDlg && $('#spillGo') && $('#spillGo').disabled)) d.close(); }); });
$('#skipLink').addEventListener('click', function (e) { e.preventDefault(); const m = E.route.app ? $('#appMain') : $('#main'); m.focus(); m.scrollIntoView({ block: 'start' }); });

/* ---------- scroll choreography ----------
   One requestAnimationFrame loop turns the scroll position into a few numbers:
   p (how far the hero has opened into the vault chapter), the active safeguard
   step, and small progress values written to CSS variables. Nothing here is
   needed to read or use the page: with reduced motion everything is laid out flat. */
const Scroll = (function () {
  const root = document.documentElement;
  const portal = $('#portal'), hero = $('#top'), vault = $('#drip'), zEl = $('#portalZ'), header = $('#siteHeader'), sceneEl = $('#scene');
  const say = $('#say'), guard = $('#security'), gsteps = $$('.gstep'), band = $('.band'), bandRun = $('.band__run'), roles = $('#roles');
  const themed = $$('#site [data-theme="navy"]'), spies = $$('[data-spy]'), spyEls = { security: guard, tech: $('#tech'), roadmap: $('#roadmap') };
  const S = { p: 0, pT: 0, flat: RM.matches, vh: 0, stick: 0, z: 0, guardStep: 0, gliding: false };
  let raf = 0, last = 0, glide = null, wordsOn = -1, lastY = window.scrollY, bandX = 0, bandHalf = 0;
  const words = [], marks = [];
  const clamp01 = v => Math.max(0, Math.min(1, v));

  function splitWords() {
    if (!say) return;
    const wrap = function (node) {
      Array.from(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            const s = document.createElement('span'); s.className = 'w'; s.textContent = part; frag.appendChild(s); words.push(s);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1) { wrap(n); if (n.tagName === 'MARK') marks.push({ el: n, at: words.length }); }
      });
    };
    wrap(say);
  }
  function measure() {
    S.flat = RM.matches;
    S.vh = window.innerHeight;
    root.style.setProperty('--vh', S.vh + 'px');
    const hh = hero.offsetHeight;
    root.style.setProperty('--hero-top', Math.min(0, S.vh - hh) + 'px');
    S.z = S.flat ? 0 : Math.round(S.vh * (window.innerWidth < 721 ? 0.95 : 1.15));
    zEl.style.height = S.z + 'px';
    S.stick = portal.getBoundingClientRect().top + window.scrollY + Math.max(0, hh - S.vh);
    bandHalf = bandRun ? bandRun.scrollWidth / 2 : 0;
  }
  function request() { if (!raf) raf = requestAnimationFrame(frame); }
  function refresh() { if ($('#site').hidden) return; measure(); request(); }

  function frame(now) {
    raf = 0;
    if ($('#site').hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
    const y = window.scrollY, vh = S.vh;
    S.pT = S.flat ? 0 : clamp01((y - S.stick) / S.z);
    S.p = Math.abs(S.pT - S.p) < 0.0007 ? S.pT : S.p + (S.pT - S.p) * (1 - Math.exp(-dt * 14));

    /* hero opens into the vault chapter */
    const open = S.flat || S.p >= 0.9994;
    hero.style.setProperty('--p', S.p.toFixed(4));
    hero.classList.toggle('is-covered', S.p > 0.4);
    vault.classList.toggle('is-open', open);
    if (!open && document.body.dataset.three !== 'ready') {     // no 3D: a plain circle opens from the hole of the SVG mascot
      const r = sceneEl.getBoundingClientRect(), mx = parseFloat(getComputedStyle(sceneEl).getPropertyValue('--mx')) || 0.3;
      const cx = r.left + r.width * mx, cy = r.top + r.height * 0.5703;
      const far = Math.hypot(Math.max(cx, window.innerWidth - cx), Math.max(cy, vh - cy));
      const e = S.p * S.p * (3 - 2 * S.p);
      vault.style.setProperty('--kx', cx.toFixed(1) + 'px');
      vault.style.setProperty('--ky', cy.toFixed(1) + 'px');
      vault.style.setProperty('--kr', (e * far * 1.06).toFixed(1) + 'px');
    }

    /* header: theme under the bar, solid after the first pixels, reading progress, active link */
    let theme = 'ivory';
    for (let i = 0; i < themed.length; i++) {
      if (themed[i] === vault && !open) continue;
      const r = themed[i].getBoundingClientRect();
      if (r.top <= 34 && r.bottom > 34) { theme = 'navy'; break; }
    }
    if (!open && S.p > 0.62) theme = 'navy';
    header.dataset.theme = theme;
    header.dataset.solid = y > 6 ? '1' : '0';
    header.dataset.dive = !open && S.p > 0.06 && S.p < 0.9 ? '1' : '0';      // step aside while the mascot fills the screen
    header.style.setProperty('--sp', clamp01(y / Math.max(1, root.scrollHeight - vh)).toFixed(4));
    const mid = vh * 0.4;
    const inDrip = (S.flat ? vault.getBoundingClientRect().top < mid : S.p > 0.6) && roles.getBoundingClientRect().bottom > mid;
    spies.forEach(function (a) {
      let on = inDrip;
      if (a.dataset.spy !== 'drip') { const el = spyEls[a.dataset.spy], r = el ? el.getBoundingClientRect() : null; on = !!r && r.top < mid && r.bottom > mid; }
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });

    /* statement: words light up as it passes through the viewport */
    if (words.length) {
      const r = say.getBoundingClientRect();
      const n = S.flat ? words.length : Math.round(clamp01((vh * 0.86 - r.top) / (r.height + vh * 0.3)) * words.length);
      if (n !== wordsOn) {
        for (let i = 0; i < words.length; i++) words[i].classList.toggle('on', i < n);
        marks.forEach(function (m) { m.el.classList.toggle('on', n >= m.at); });
        wordsOn = n;
      }
    }

    /* safeguards: the step nearest the middle of the viewport drives the stage */
    let best = 0, bestD = Infinity;
    gsteps.forEach(function (el, i) { const r = el.getBoundingClientRect(), d = Math.abs((r.top + r.bottom) / 2 - vh * 0.52); if (d < bestD) { bestD = d; best = i; } });
    if (best !== S.guardStep || !guard.dataset.step) {
      S.guardStep = best; guard.dataset.step = String(best);
      gsteps.forEach(function (el, i) { el.classList.toggle('is-on', i === best); });
    }

    /* walkthrough: on wide screens the step nearest the middle picks the example screen (a picture only) */
    Walk.nearest();

    /* amber band: a short slide in the direction of the scroll, capped per frame, still when the scroll is still */
    const dy = y - lastY; lastY = y;
    if (band && bandHalf > 0 && dy && !S.flat && document.body.dataset.motion !== 'paused') {
      const r = band.getBoundingClientRect();
      if (r.bottom > -60 && r.top < vh + 60) {
        bandX -= Math.max(-24, Math.min(24, dy * 0.4));
        bandX = ((bandX % bandHalf) - bandHalf) % bandHalf;
        bandRun.style.transform = 'translate3d(' + bandX.toFixed(1) + 'px,0,0)';
      }
    }

    if (S.p !== S.pT) request();
  }

  /* our own eased scrolling, so the dive through the Q has a fixed length and can be interrupted */
  function stopGlide() { if (glide) { cancelAnimationFrame(glide.raf); glide = null; S.gliding = false; } }
  function glideTo(y, ms, done) {
    if (y == null) return;
    y = Math.max(0, Math.min(y, root.scrollHeight - window.innerHeight));
    stopGlide();
    const from = window.scrollY, dist = y - from;
    if (RM.matches || Math.abs(dist) < 4) { window.scrollTo({ top: y, behavior: 'instant' }); request(); if (done) done(); return; }
    const dur = Math.max(450, Math.min(ms || 900, 380 + Math.abs(dist) * 1.2)), t0 = performance.now();
    glide = { done: done, raf: 0 }; S.gliding = true;
    const step = function (now) {
      if (!glide) return;
      const u = Math.min(1, (now - t0) / dur), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      window.scrollTo({ top: from + dist * e, behavior: 'instant' });
      if (u < 1) glide.raf = requestAnimationFrame(step);
      else { const d = glide.done; glide = null; S.gliding = false; if (d) d(); }
    };
    glide.raf = requestAnimationFrame(step);
  }
  function anchorY(id) {
    if (!id || id === 'top' || id === 'home') return 0;
    if (id === 'drip' && !S.flat) return S.stick + S.z + 2;
    const el = document.getElementById(id);
    if (!el || !el.closest('#site')) return null;
    return Math.max(0, el.getBoundingClientRect().top + window.scrollY - (id === 'drip' ? 0 : 84));
  }

  function init() {
    splitWords(); measure(); request();
    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', refresh);
    if ('ResizeObserver' in window) new ResizeObserver(refresh).observe(hero);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);
    RM.addEventListener('change', refresh);
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (ev) { window.addEventListener(ev, stopGlide, { passive: true }); });
    /* keyboard focus must never land on something the pinned hero is hiding */
    vault.addEventListener('focusin', function (e) { if (!S.flat && !S.gliding && S.pT < 0.999 && e.target.matches(':focus-visible')) window.scrollTo({ top: S.stick + S.z + 2, behavior: 'instant' }); });
    hero.addEventListener('focusin', function (e) { if (!S.flat && !S.gliding && S.pT > 0.02 && e.target.matches(':focus-visible')) window.scrollTo({ top: S.stick, behavior: 'instant' }); });
    const items = $$('#site [data-rv]');
    if ('IntersectionObserver' in window && !RM.matches) {
      const io = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }); }, { rootMargin: '0px 0px -7% 0px', threshold: 0.08 });
      items.forEach(function (el) { io.observe(el); });
    } else items.forEach(function (el) { el.classList.add('in'); });
  }
  return { S: S, init: init, refresh: refresh, request: request, glideTo: glideTo, anchorY: anchorY };
})();

ACTIONS['motion-toggle'] = function (el) {
  const paused = document.body.dataset.motion !== 'paused';
  document.body.dataset.motion = paused ? 'paused' : 'running';
  el.setAttribute('aria-pressed', paused ? 'true' : 'false');
  el.textContent = paused ? 'Resume motion' : 'Pause motion';
  window.dispatchEvent(new CustomEvent('qeep:motion'));
  announce(paused ? 'Motion paused.' : 'Motion resumed.');
};

/* ---------- routing: #app/<view> shows the app, any other hash shows the website ---------- */
let siteScroll = 0, firstRoute = true, lastHash = null;
function parseHash() {
  const m = /^\/demo(?:\/([a-z]*))?\/?$/.exec(location.pathname);
  if (m) { const v = m[1]; return { app: true, view: VIEWS.indexOf(v) >= 0 ? v : 'overview', anchor: '' }; }
  let h = location.hash.replace(/^#/, '');
  try { h = decodeURIComponent(h); } catch (e) { /* keep raw */ }
  return { app: false, view: E.route.view, anchor: h };
}
const here = () => location.pathname + location.hash;
/* Same-document navigation between the landing (/) and the demo vault (/demo/<view>). Next.js keeps its
   router in sync with history.pushState, and this layout stays mounted, so the demo E.state survives. */
function navigate(href) {
  if (href === here()) { applyRoute(); return; }
  history.pushState(null, '', href);
  applyRoute();
}
function applyRoute() {
  const prev = E.route, next = parseHash();
  E.route = next; lastHash = here();
  document.documentElement.dataset.route = next.app ? 'app' : 'site';
  [authDlg, spillDlg, resultDlg].forEach(function (d) { if (d.open) { d._go = null; d.close(); } });
  const site = $('#site'), app = $('#app');
  if (next.app) {
    if (!prev.app) { if (!firstRoute) siteScroll = window.scrollY; site.hidden = true; app.hidden = false; document.body.dataset.mode = 'app'; AppBoot.show(); }
    if (E.ui.notice && E.ui.notice.view !== next.view) E.ui.notice = null;
    $$('[data-nav]').forEach(function (a) { if (a.dataset.nav === next.view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    renderApp(); paint(Date.now());
    if (!prev.app || prev.view !== next.view) { const vw = $('#appView'); vw.classList.add('is-entering'); setTimeout(function () { vw.classList.remove('is-entering'); }, 520); }
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.title = TITLES[next.view] + ' · QEEP demo vault';
    if (!firstRoute) focusLater(E.ui.pendingFocus || 'viewTitle');
    E.ui.pendingFocus = null;
  } else {
    if (prev.app || firstRoute) { app.hidden = true; site.hidden = false; document.body.dataset.mode = 'site'; Toast.clear(); Scroll.refresh(); }
    document.title = 'QEEP · Qeep it. Even from quantum.';
    const y = next.anchor && next.anchor !== 'home' ? Scroll.anchorY(next.anchor) : null;
    if (prev.app) {
      window.scrollTo({ top: y == null ? siteScroll : y, behavior: 'instant' });
      $('#main').focus({ preventScroll: true });
    } else if (firstRoute) { if (y) window.scrollTo({ top: y, behavior: 'instant' }); }
    else if (y != null) Scroll.glideTo(y, 900);
    Scroll.request();
  }
  firstRoute = false;
  const tc = $('meta[name="theme-color"]'); if (tc) tc.setAttribute('content', next.app ? '#F0EBDF' : '#F7F4ED');
  window.dispatchEvent(new CustomEvent('qeep:mode', { detail: { app: next.app } }));
}
function onNavigate() { if (here() !== lastHash) applyRoute(); }
window.addEventListener('hashchange', onNavigate);
window.addEventListener('popstate', onNavigate);
/* Path links to the landing or the demo vault stay in this document. Everything else is a normal link. */
document.addEventListener('click', function (e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest ? e.target.closest('a[href]') : null;
  if (!a || a.target) return;
  const href = a.getAttribute('href');
  if (!/^\/(demo(\/[a-z]*)?)?(#[\w-]*)?$/.test(href)) return;
  e.preventDefault();
  navigate(href);
});
/* In-page links on the website use our own glide, so "How it works" lands inside the opened vault chapter. */
document.addEventListener('click', function (e) {
  const a = e.target.closest ? e.target.closest('a[href^="#"]') : null;
  if (!a || E.route.app || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const id = a.getAttribute('href').slice(1);
  if (/^app(\/|$)/.test(id)) return;
  const y = Scroll.anchorY(id);
  if (y == null) return;
  e.preventDefault();
  if (location.hash !== '#' + id) { history.pushState(null, '', '#' + id); lastHash = location.hash; E.route.anchor = id; }
  Scroll.glideTo(y, 1500);
});
document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });

/* ---------- loading screens ----------
   Landing: a dial that fills with real progress (fonts, the 3D library, the first render). When it is
   done the navy curtain lifts and the mascot jumps from the dial to its place in the hero.
   App: a short, light splash. */
const bootState = { phase: 'load', at: 0, dur: 1500, x: 0, y: 0, k: 0, progress: 0 };
const Boot = (function () {
  const root = document.documentElement, el = $('#boot');
  let over = false;
  function hold(e) { if (e.type !== 'keydown' || /^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(e.key)) e.preventDefault(); }
  const HOLD = ['wheel', 'touchmove', 'keydown'];
  function finish() {
    if (over) return; over = true;
    HOLD.forEach(function (ev) { window.removeEventListener(ev, hold, { passive: false }); });
    bootState.phase = 'done';
    root.classList.remove('booting'); root.classList.add('booted');
    if (el && el.parentNode) el.remove();
    const hc = $('#heroCard');      // with WebGL the mascot script has already dropped the 3D card by now
    if (hc && !hc.dataset.slab) { hc.dataset.slab = 'css'; if (!RM.matches && !parseHash().app) hc.classList.add('is-drop'); }
    window.dispatchEvent(new CustomEvent('qeep:booted'));
  }
  function measure() {      // where the mascot stands inside the dial: body origin and pixels per unit
    const st = $('#bootStage'); if (!st) return;
    const r = st.getBoundingClientRect();
    bootState.x = r.left + r.width / 2; bootState.y = r.top + r.height * 0.55556; bootState.k = r.width * 100 / 360;
  }
  function run() {
    if (!el || parseHash().app) { finish(); return; }
    root.classList.add('booting');
    window.scrollTo({ top: 0, behavior: 'instant' });
    HOLD.forEach(function (ev) { window.addEventListener(ev, hold, { passive: false }); });      // the page stays put while the mascot is in the air
    measure(); window.addEventListener('resize', measure);
    const arc = $('#bootArc'), pct = $('#bootPct');
    const t0 = performance.now(), MIN = 1300, MAX = 5200;
    let fonts = !(document.fonts && document.fonts.ready), shown = 0;
    if (!fonts) document.fonts.ready.then(function () { fonts = true; });
    function exit() {
      measure();
      if (RM.matches) { el.style.transition = 'opacity .25s'; el.style.opacity = '0'; setTimeout(finish, 270); return; }
      const jump = document.body.dataset.three === 'ready';
      bootState.dur = jump ? 1700 : 1000;
      bootState.at = performance.now();
      bootState.phase = 'jump';
      el.classList.add('is-leaving');      // the curtain lifts
      window.dispatchEvent(new CustomEvent('qeep:boot'));
      setTimeout(function () { root.classList.add('booted'); }, 420);      // the hero starts its entrance as it clears
      setTimeout(finish, bootState.dur + 30);
    }
    (function tickBoot(now) {
      const dt = now - t0, three = document.body.dataset.three, lib = window.QEEP && window.QEEP.threeLoaded;
      let goal = 14 + (fonts ? 22 : 0) + (lib || three ? 34 : 0) + (three ? 30 : 0);
      if (dt > MAX) goal = 100;
      goal = Math.max(goal, Math.min(86, dt / 50));      // keeps moving on a slow connection
      shown += (goal - shown) * 0.14;
      if (goal >= 100 && shown > 99.2) shown = 100;
      bootState.progress = shown / 100;
      arc.style.strokeDashoffset = (100 - shown).toFixed(2);
      pct.textContent = String(Math.round(shown));
      if (shown >= 100 && dt >= MIN) { exit(); return; }
      requestAnimationFrame(tickBoot);
    })(t0);
  }
  return { run: run };
})();
const AppBoot = {
  el: $('#appBoot'), timer: 0,
  show: function () {
    const el = this.el; if (!el) return;
    clearTimeout(this.timer);
    el.hidden = false; el.classList.remove('is-out', 'is-on');
    void el.offsetWidth;
    el.classList.add('is-on');
    this.timer = setTimeout(function () { el.classList.add('is-out'); setTimeout(function () { el.hidden = true; el.classList.remove('is-on', 'is-out'); }, 280); }, RM.matches ? 240 : 760);
  }
};

/* ---------- start ---------- */
buildRosette();
renderSocial();
Walk.init();
buildKeys();
Dial.build();
renderAll();
applyRoute();
syncStage();
paint(Date.now());
setInterval(tick, 250);
Scroll.init();
Boot.run();

/* Small handle for the 3D layer and for testing in the console. No UI depends on it. */
window.QEEP = {
  stage: Stage,
  scroll: Scroll,
  boot: bootState,
  get state() { return E.state; },
  get ui() { return E.ui; },
  actions: { requestWithdrawal: requestWithdrawal, cancelRequest: cancelRequest, extendRequest: extendRequest, executeRequest: executeRequest, deposit: deposit, spill: spill, queueChange: queueChange },
  commit: commit
};
return true;
}
