import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from '../vendor/makefun-board.ts';

// Seven rows of the competition's gate, run against a built /output directory:
//
//   node check/gate.mjs out ../input/snapshot.json
//
// The kit refuses a local grade of this bounty (its scorer is not published), so this is the closest
// thing to one: it re-derives every row from the rules and rebuilds the dossier to compare its bytes.
const out = process.argv[2];
const snapshot = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const slugs = new Set(snapshot.protocols.map((p) => p.slug));
const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const fails = [];
const notes = [];
const ok = (row, detail) => notes.push('PASS ' + row + ': ' + detail);
const fail = (row, detail) => fails.push(row + ': ' + detail);

// 1 dashboard_files
const dash = join(out, 'dashboard');
let files = [];
(function walk(dir, prefix) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) { fail('dashboard_files', 'dot entry ' + prefix + name); continue; }
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { walk(p, prefix + name + '/'); continue; }
    if (!st.isFile()) { fail('dashboard_files', 'not a regular file ' + prefix + name); continue; }
    files.push({ path: prefix + name, bytes: st.size });
  }
})(dash, '');
const total = files.reduce((n, f) => n + f.bytes, 0);
if (files.length > 400) fail('dashboard_files', files.length + ' files');
if (total > 4194304) fail('dashboard_files', total + ' bytes');
for (const f of files) if (!NAME.test(f.path.split('/').pop())) fail('dashboard_files', 'bad name ' + f.path);
const has = (ext) => files.some((f) => f.path.endsWith(ext));
if (!has('index.html')) fail('dashboard_files', 'no index.html');
if (!has('.css')) fail('dashboard_files', 'no css');
if (!has('.js')) fail('dashboard_files', 'no js');
const net = /https?:\/\//i;
for (const f of files) {
  const text = readFileSync(join(dash, f.path), 'utf8');
  if (f.path.endsWith('.html')) {
    const attr = [...text.matchAll(/\b[a-z-]+\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1]);
    for (const v of attr) if (net.test(v)) fail('dashboard_files', f.path + ' attribute ' + v);
    for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) if (net.test(m[1])) fail('dashboard_files', f.path + ' style body');
    for (const m of text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
      for (const i of m[1].matchAll(/(?:^|[\s;(])(?:import|export)\s+[^;]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']/g)) {
        const spec = i[1] || i[2] || '';
        if (net.test(spec)) fail('dashboard_files', f.path + ' inline import ' + spec);
      }
    }
  }
  if (f.path.endsWith('.css')) { for (const m of text.matchAll(/url\(\s*["']?([^"')]+)/gi)) if (net.test(m[1])) fail('dashboard_files', f.path + ' css url ' + m[1]); }
  if (f.path.endsWith('.js')) {
    for (const m of text.matchAll(/(?:import|export)[^;]*?from\s*["']([^"']+)["']|require\s*\(\s*["']([^"']+)["']\s*\)|import\s*\(\s*["']([^"']+)["']\s*\)/g)) {
      const spec = m[1] || m[2] || m[3] || '';
      if (net.test(spec)) fail('dashboard_files', f.path + ' import ' + spec);
    }
  }
}
if (!fails.some((f) => f.startsWith('dashboard_files'))) ok('dashboard_files', files.length + ' files, ' + total + ' bytes, no network address');

// 2 board_file + 3 sorted_by_value + 4 coverage + 5 farm_steps
const rawBoard = readFileSync(join(out, 'board.json'));
if (rawBoard.length > 8388608) fail('board_file', rawBoard.length + ' bytes');
const parsed = JSON.parse(rawBoard.toString('utf8'));
const rows = Array.isArray(parsed) ? parsed : parsed.rows;
if (!Array.isArray(rows)) fail('board_file', 'no rows array');
if (rows.length < 100 || rows.length > 4000) fail('board_file', rows.length + ' rows');
const seen = new Set();
for (const r of rows) {
  if (typeof r.slug !== 'string' || !NAME.test(r.slug) || !slugs.has(r.slug)) fail('board_file', 'bad slug ' + r.slug);
  if (seen.has(r.slug)) fail('board_file', 'duplicate slug ' + r.slug);
  seen.add(r.slug);
  if (typeof r.name !== 'string' || r.name.length === 0) fail('board_file', r.slug + ' name');
  if (!Number.isInteger(r.rank) || r.rank <= 0) fail('board_file', r.slug + ' rank');
  if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100000000000000) fail('board_file', r.slug + ' implied ' + r.implied_value_usd);
  if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) fail('farm_steps', r.slug + ' count ' + (r.farm_steps || []).length);
  for (const s of r.farm_steps || []) {
    if (typeof s !== 'string') { fail('farm_steps', r.slug + ' not a string'); continue; }
    const t = s.trim();
    if (t.length < 20 || t.length > 600) fail('farm_steps', r.slug + ' step ' + t.length);
  }
}
if (rows.length >= 2 && new Set(rows.map((r) => r.implied_value_usd)).size === 1) fail('board_file', 'all implied values equal');
if (!fails.some((f) => f.startsWith('board_file'))) ok('board_file', rows.length + ' rows, ' + rawBoard.length + ' bytes');
if (!fails.some((f) => f.startsWith('farm_steps'))) ok('farm_steps', 'every row 3..12 steps, each 20..600 chars trimmed');

const byRank = [...rows].sort((a, b) => a.rank - b.rank);
const ranksOk = byRank.every((r, i) => r.rank === i + 1);
if (!ranksOk) fail('sorted_by_value', 'ranks are not 1..N');
for (let i = 1; i < byRank.length; i++) if (byRank[i].implied_value_usd > byRank[i - 1].implied_value_usd) fail('sorted_by_value', 'row ' + (i + 1) + ' outranks ' + i);
if (!fails.some((f) => f.startsWith('sorted_by_value'))) ok('sorted_by_value', 'ranks 1..' + byRank.length + ', implied value never rises');

// 4 coverage: every launch-candidate watchlist slug is ranked, and no non-candidate is (an eligibility
// predicate applied independently here, so the gate checks the exclusion rather than trusting the model).
const protoIndex = new Map(snapshot.protocols.map((p) => [p.slug, p]));
const DERIV_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const isCandidate = (p) => {
  if (p === undefined) return false;
  if (!(p.mcap_usd === null && p.gecko_id === null && p.symbol === null)) return false;
  if (p.category !== null && DERIV_CATS.has(p.category)) return false;
  if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) return false;
  if (/\b(wrapped|staked|staking|bridged|restaked)\b/i.test(p.name)) return false;
  if (/^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i.test(p.name)) return false;
  return true;
};
const requiredWatch = snapshot.watchlist.filter((s) => isCandidate(protoIndex.get(s)));
const missing = requiredWatch.filter((s) => !seen.has(s));
const rankedNonCand = rows.filter((r) => { const p = protoIndex.get(r.slug); return p !== undefined && !isCandidate(p); });
const setAside = snapshot.watchlist.length - requiredWatch.length;
if (missing.length) fail('coverage', missing.length + ' candidate watchlist slugs missing: ' + missing.slice(0, 4).join(','));
else if (rankedNonCand.length) fail('coverage', rankedNonCand.length + ' non-candidate slug(s) ranked: ' + rankedNonCand.slice(0, 4).map((r) => r.slug).join(','));
else ok('coverage', 'all ' + requiredWatch.length + ' launch-candidate watchlist slugs present' + (setAside ? ' (' + setAside + ' set aside as non-candidates)' : '') + ', ' + (rows.length - requiredWatch.length) + ' more below the floor');

// 6 screenshots
const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.'));
if (shots.length < 3 || shots.length > 4) fail('screenshots', shots.length + ' images');
for (const name of shots) {
  const p = join(out, 'screenshots', name);
  const st = statSync(p);
  const b = readFileSync(p);
  if (!NAME.test(name)) fail('screenshots', 'bad name ' + name);
  if (st.size > 524288) fail('screenshots', name + ' ' + st.size + ' bytes');
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const jpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (!png && !jpg) { fail('screenshots', name + ' not PNG/JPEG'); continue; }
  if (png) {
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
    const long = Math.max(w, h), short = Math.min(w, h);
    if (long > 1440) fail('screenshots', name + ' long side ' + long);
    if (short < 800) fail('screenshots', name + ' short side ' + short);
    if (!(b[b.length - 8] === 0x49 && b[b.length - 7] === 0x45 && b[b.length - 6] === 0x4e && b[b.length - 5] === 0x44)) fail('screenshots', name + ' no IEND');
    if (!fails.some((f) => f.startsWith('screenshots'))) notes.push('  ' + name + ' ' + w + 'x' + h + ' ' + st.size + ' bytes');
  }
}
if (!fails.some((f) => f.startsWith('screenshots'))) ok('screenshots', shots.length + ' images');

// 7 dossier_matches
const written = readFileSync(join(out, 'dossier.json'));
if (written.length > 1572864) fail('dossier_matches', written.length + ' bytes');
const rebuilt = buildDossier(out, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } });
if (Buffer.compare(written, Buffer.from(rebuilt, 'utf8')) !== 0) fail('dossier_matches', 'dossier.json differs from buildDossier');
else ok('dossier_matches', written.length + ' bytes, byte for byte what buildDossier writes');

console.log(notes.join('\n'));
console.log('');
if (fails.length === 0) console.log('GATE_OK: all seven rows pass');
else { console.log('GATE_FAIL:'); for (const f of fails) console.log('  ' + f); process.exitCode = 1; }