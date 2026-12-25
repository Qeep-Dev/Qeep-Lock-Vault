#!/usr/bin/env node
/*
 * Prohibited-claims check (PRD.md AC-43, EV-43). Scans the web app source and, when present, the
 * prerendered HTML of the production build. Exits with code 1 when a prohibited phrase is found.
 * Usage: pnpm check:claims
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TARGETS = ['apps/web/src', 'apps/web/public', 'apps/web/.next/server/app', 'services/timekeeper/src'];
const PROHIBITED = [
  /unhackable/i,
  /hack[- ]?proof/i,
  /quantum[- ]?proof/i,
  /quantum[- ]?safe\b/i,
  /robinhood chain (becomes|is now) (quantum|post-quantum)/i,
  /(partner(ed|ship)? with|backed by|endorsed by|official) robinhood/i,
  /robinhood('s)? (official|partner)/i,
  /guaranteed (safe|secure|returns?)/i,
  /risk[- ]free/i,
  /\baudited\b/i,
  /\b(external|independent|third[- ]party|security) (audit|review)/i,
  /bug bounty/i,
];
const EXT = /\.(tsx?|jsx?|mjs|css|html|json|svg|txt|xml|webmanifest)$/;

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (EXT.test(e.name)) yield p;
  }
}

let hits = 0, files = 0;
for (const t of TARGETS) {
  for (const file of walk(path.join(ROOT, t))) {
    files++;
    const text = fs.readFileSync(file, 'utf8');
    for (const re of PROHIBITED) {
      const m = text.match(re);
      if (m) { hits++; console.error(`${path.relative(ROOT, file)}: prohibited phrase "${m[0]}"`); }
    }
  }
}
console.log(`check-claims: ${files} files scanned, ${hits} prohibited phrase(s) found.`);
process.exit(hits ? 1 : 0);
