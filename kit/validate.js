#!/usr/bin/env node
// Clutch5 broadcast research kit: checks and merges researched rows into
// data/latest.json. Standalone (Node 18+, no packages). Generated alongside
// kit/catalog.json, kit/networks.json and kit/sources.json by the Clutch5
// app's scripts/export-research-kit.js; do not edit those by hand.
//
//   node kit/validate.js add <candidates.tsv> [--dry-run]
//   node kit/validate.js check
//
// candidates.tsv: one game per line, tab-separated, lines starting with # are
// notes (quote the source sentence there; notes are never published):
//   scope  start  away  home  networks  source  verifiedOn  [market]
// networks: separated by ';', a language after ':' (Peacock;Telemundo:es).
//
// This kit is a convenience. The Clutch5 app re-checks every row itself when
// it reads the file and drops any row that fails, so the kit is deliberately
// STRICTER than the app: team names must be the catalog's exact names.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data', 'latest.json');
const load = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, name), 'utf8'));
const CATALOG = load('catalog.json'); // { scope: [team names] }
const NETWORKS = new Map(load('networks.json').map((n) => [n.toLowerCase(), n]));
const SOURCES = load('sources.json'); // [{ domain, paths? }]

const DAY_MS = 86400000;
const MAX_BYTES = 512 * 1024;
const MAX_ROWS = 1500;
const MAX_VERIFIED_AGE_DAYS = 4;
const LANGS = new Set(['en', 'es', 'fr', 'pt']);
const KEYS = new Set(['scope', 'start', 'away', 'home', 'broadcasts', 'source', 'verifiedOn', 'market']);

const today = () => new Date().toISOString().slice(0, 10);

function sourceOk(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || value.length > 500) return false;
  const host = url.hostname.toLowerCase();
  return SOURCES.some((s) => (host === s.domain || host.endsWith(`.${s.domain}`)) && (!s.paths || s.paths.some((p) => url.pathname.startsWith(p))));
}

const scopeTeams = (scope) => (typeof scope === 'string' && Object.hasOwn(CATALOG, scope) ? CATALOG[scope] : null);

function teamOk(scope, name) {
  if (typeof name !== 'string' || name.length > 120) return null;
  const wanted = name.trim().toLowerCase();
  return (scopeTeams(scope) || []).find((t) => t.toLowerCase() === wanted) || null;
}

// A row -> its error, or null. `now` makes the window checks testable.
function checkRow(row, now = Date.now()) {
  if (!row || typeof row !== 'object') return 'not an object';
  for (const key of Object.keys(row)) if (!KEYS.has(key)) return `unexpected field "${key}"`;
  if (!scopeTeams(row.scope)) return `unknown scope "${row.scope}"`;
  if (!teamOk(row.scope, row.home)) return `home team "${row.home}" is not a catalog name for ${row.scope} (see kit/catalog.json)`;
  if (!teamOk(row.scope, row.away)) return `away team "${row.away}" is not a catalog name for ${row.scope}`;
  if (teamOk(row.scope, row.home) === teamOk(row.scope, row.away)) return 'home and away are the same team';
  if (typeof row.start !== 'string' || row.start.length > 40) return 'start must be ISO with a zone';
  const startMs = Date.parse(row.start);
  if (!Number.isFinite(startMs) || !/(Z|[+-]\d{2}:\d{2})$/.test(String(row.start))) return 'start must be ISO with a zone';
  if (startMs < now - 2 * DAY_MS || startMs > now + 9 * DAY_MS) return 'start is outside the window (2 days ago to 9 days ahead)';
  if (!Array.isArray(row.broadcasts) || row.broadcasts.length === 0 || row.broadcasts.length > 8) return 'one to eight broadcasts are required';
  for (const b of row.broadcasts) {
    if (!b || typeof b.name !== 'string' || NETWORKS.get(b.name.trim().toLowerCase()) !== b.name) return `"${b?.name}" is not a known network (see kit/networks.json)`;
    if (b.lang != null && !LANGS.has(String(b.lang).toLowerCase())) return `language "${b.lang}" is not supported`;
    for (const key of Object.keys(b)) if (key !== 'name' && key !== 'lang') return `unexpected broadcast field "${key}"`;
  }
  if (typeof row.source !== 'string' || !sourceOk(row.source)) return `source "${row.source}" is not https on a reviewed official source (see kit/sources.json)`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row.verifiedOn || ''))) return 'verifiedOn (YYYY-MM-DD) is required';
  const verifiedMs = Date.parse(`${row.verifiedOn}T00:00:00Z`);
  if (!Number.isFinite(verifiedMs) || new Date(verifiedMs).toISOString().slice(0, 10) !== row.verifiedOn) return 'verifiedOn is not a real date';
  const todayMs = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`);
  if (verifiedMs > todayMs + DAY_MS) return 'verifiedOn is in the future';
  if (verifiedMs < todayMs - MAX_VERIFIED_AGE_DAYS * DAY_MS) return `verifiedOn is over ${MAX_VERIFIED_AGE_DAYS} days old`;
  if (row.market != null && row.market !== 'national' && row.market !== 'regional') return 'market must be national or regional';
  return null;
}

function parseLine(line, number) {
  const cells = line.split('\t').map((c) => c.trim());
  if (cells.length !== 7 && cells.length !== 8) throw new Error(`line ${number}: expected 7 or 8 tab-separated fields, found ${cells.length}`);
  const [scope, start, away, home, networks, source, verifiedOn, market] = cells;
  const broadcasts = networks.split(';').map((n) => n.trim()).filter(Boolean).map((entry) => {
    const [name, lang] = entry.split(':').map((p) => p.trim());
    const canonical = NETWORKS.get(name.toLowerCase()) || name;
    return lang ? { name: canonical, lang: lang.toLowerCase() } : { name: canonical };
  });
  const row = { scope, start, away: teamOk(scope, away) || away, home: teamOk(scope, home) || home, broadcasts, source, verifiedOn };
  if (market && market !== 'national') row.market = market;
  const error = checkRow(row);
  if (error) throw new Error(`line ${number}: ${error}`);
  return row;
}

const gameKey = (r) => `${r.scope}|${[r.home, r.away].map((t) => t.toLowerCase()).sort().join('|')}|${Date.parse(r.start)}`;

function readData() {
  const text = fs.readFileSync(DATA, 'utf8');
  const doc = JSON.parse(text);
  if (!Array.isArray(doc.assignments)) throw new Error('data/latest.json has no assignments array');
  return doc;
}

function writeData(doc) {
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error(`data/latest.json would be over ${MAX_BYTES} bytes`);
  if (doc.assignments.length > MAX_ROWS) throw new Error(`over ${MAX_ROWS} rows`);
  fs.writeFileSync(DATA, text);
}

function add(file, dryRun) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const incoming = [];
  lines.forEach((line, i) => { if (line.trim() && !line.trim().startsWith('#')) incoming.push(parseLine(line, i + 1)); });
  const doc = readData();
  const byKey = new Map();
  let expired = 0;
  for (const row of doc.assignments) {
    if (checkRow(row)) { expired += 1; continue; } // out of window or too old: dropped
    byKey.set(gameKey(row), row);
  }
  let replaced = 0;
  for (const row of incoming) { if (byKey.has(gameKey(row))) replaced += 1; byKey.set(gameKey(row), row); }
  const assignments = [...byKey.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.scope.localeCompare(b.scope));
  const summary = `${incoming.length} lines ok; ${incoming.length - replaced} added, ${replaced} replaced, ${expired} expired rows dropped; ${assignments.length} rows in the file`;
  if (dryRun) { console.log(`dry run: ${summary}`); return; }
  writeData({ ...doc, updated: today(), assignments });
  console.log(summary);
}

function check() {
  const size = fs.statSync(DATA).size;
  if (size > MAX_BYTES) throw new Error(`data/latest.json is ${size} bytes, over ${MAX_BYTES}`);
  const doc = readData();
  if (doc.assignments.length > MAX_ROWS) throw new Error(`over ${MAX_ROWS} rows`);
  const errors = [];
  const seen = new Set();
  doc.assignments.forEach((row, i) => {
    const error = checkRow(row);
    if (error) errors.push(`row ${i + 1}: ${error}`);
    else if (seen.has(gameKey(row))) errors.push(`row ${i + 1}: duplicate game`);
    else seen.add(gameKey(row));
  });
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(`data/latest.json ok: ${doc.assignments.length} rows, ${size} bytes`);
}

if (require.main === module) {
  const [mode, file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  try {
    if (mode === 'add' && file) add(file, process.argv.includes('--dry-run'));
    else if (mode === 'check') check();
    else { console.error('usage: node kit/validate.js add <candidates.tsv> [--dry-run] | check'); process.exit(2); }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { checkRow };
