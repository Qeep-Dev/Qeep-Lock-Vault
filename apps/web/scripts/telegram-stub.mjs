/*
 * Preloaded into the web server and the Timekeeper during the fork rehearsal (NODE_OPTIONS=--import). Requests to the
 * Telegram Bot API go to the local stand-in of fork-e2e-server.ts, so the real code paths run and nothing is sent out.
 */
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : (input.url ?? String(input));
  return url.startsWith('https://api.telegram.org/') ? real(url.replace('https://api.telegram.org', process.env.TELEGRAM_STUB_URL), init) : real(input, init);
};
