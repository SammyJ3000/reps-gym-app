// iPod logs → Reps. Reads finished GYM logs off the iPod and posts them to the Reps inbox (api/inbox.js);
// the phone merges them next time Reps opens (never overwrites a session it already has).
//
//   node scripts/ipod_logs_up.mjs --dry                       show what would be sent
//   node scripts/ipod_logs_up.mjs                             send, then move sent logs to .rockbox/gym/sent/
//   node scripts/ipod_logs_up.mjs --ended "2026-11-30 19:30"  the iPod clock was wrong: anchor the log's end to this time
//   node scripts/ipod_logs_up.mjs --dir some/folder           read logs from a folder instead of the iPod
//   node scripts/ipod_logs_up.mjs --ipod PATH                 where the iPod is mounted (Windows/Linux)
//
// Needs the online backup: REPS_URL and REPS_BACKUP_KEY in .env (see .env.example). The passphrase is never printed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

// Settings come from .env at the project root (see .env.example) or the shell: REPS_URL and REPS_BACKUP_KEY.
function env(name) {
  if (process.env[name]) return process.env[name].trim();
  const file = path.join(ROOT, '.env');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const m = text.match(new RegExp('^' + name + '=(.*)$', 'm'));
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
}
const LIVE = () => {
  const u = env('REPS_URL').replace(/\/+$/, '');
  if (!u) throw new Error('Set REPS_URL in .env to your Reps address, e.g. https://your-reps.vercel.app');
  return u;
};
const SANE = Date.UTC(2020, 0, 1) / 1000;   // an iPod clock before 2020 hasn't been set

// Finds the iPod: --ipod PATH if given, otherwise any drive under /Volumes (Mac) with Rockbox on it.
function findIpod() {
  if (opt('--ipod')) return fs.existsSync(path.join(opt('--ipod'), '.rockbox')) ? opt('--ipod') : null;
  if (!fs.existsSync('/Volumes')) return null;
  for (const v of fs.readdirSync('/Volumes')) {
    const p = path.join('/Volumes', v);
    if (fs.existsSync(path.join(p, '.rockbox', 'rockbox.ipod'))) return p;
  }
  return null;
}

const iso = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const kgStr = s => String(parseFloat(s));

function parse(text, file) {
  const lines = text.split(/\r?\n/).filter(Boolean).map(l => l.split('|'));
  const start = lines.find(l => l[0] === 'START');
  if (!start) return { skip: 'no START line' };
  if (!lines.some(l => l[0] === 'END')) return { skip: 'not finished (still in progress on the iPod)' };
  if (lines.some(l => l[0] === 'DISCARD')) return { skip: 'thrown away on the iPod' };
  const [, startT, day, week, programmeId] = start;
  const endT = Number(lines.find(l => l[0] === 'END')[1]);
  let shift = 0;
  if (Number(startT) < SANE) {
    if (!opt('--ended')) return { skip: `the iPod clock was wrong (${new Date(Number(startT) * 1000).getFullYear()}). Re-run with --ended "YYYY-MM-DD HH:MM"` };
    shift = Math.round(new Date(opt('--ended').replace(' ', 'T')).getTime() / 1000) - endT;
  }
  const t = s => (Number(s) + shift) * 1000;
  const exercises = [];
  const byName = new Map();
  const ex = (name, swappedFrom) => {
    if (!byName.has(name)) { const e = { exercise: name, sets: [] }; if (swappedFrom) e.swappedFrom = swappedFrom; byName.set(name, e); exercises.push(e); }
    return byName.get(name);
  };
  for (const l of lines) {
    if (l[0] === 'ADD') ex(l[1]);
    else if (l[0] === 'SWAP') ex(l[1], l[2]);
    else if (l[0] === 'SET') {
      const e = ex(l[1]); const n = Number(l[2]);
      const set = l[3].startsWith('T') ? { secs: l[3].slice(1), done: true, at: t(l[5]) } : { reps: l[3], weight: kgStr(l[4]), done: true, at: t(l[5]) };
      e.sets[n - 1] = set;
    } else if (l[0] === 'FIX') {
      const e = ex(l[1]); const n = Number(l[2]);
      if (e.sets[n - 1]) Object.assign(e.sets[n - 1], e.sets[n - 1].secs !== undefined ? { secs: l[3] } : { reps: l[3], weight: kgStr(l[4]) });
    }
  }
  for (const e of exercises) e.sets = e.sets.filter(Boolean);
  const startedAt = t(startT), finishedAt = t(endT);
  return { session: { id: String(startedAt), date: iso(startedAt), day, programmeId, week: Number(week), startedAt, finishedAt, source: 'ipod', exercises: exercises.filter(e => e.sets.length) } };
}

const dir = opt('--dir') ? path.resolve(ROOT, opt('--dir')) : (() => { const v = findIpod(); return v && path.join(v, '.rockbox', 'gym', 'logs'); })();
if (!dir || !fs.existsSync(dir)) { console.error('No iPod (or log folder) found.'); process.exit(1); }
const files = fs.readdirSync(dir).filter(f => f.endsWith('.txt') && !f.startsWith('._'));   // skip macOS ._ copies
const out = [];
for (const f of files) {
  const r = parse(fs.readFileSync(path.join(dir, f), 'utf8'), f);
  if (r.skip) { console.log(`skip ${f}: ${r.skip}`); continue; }
  out.push({ f, s: r.session });
  const sets = r.session.exercises.reduce((n, e) => n + e.sets.length, 0);
  console.log(`${r.session.day}, ${r.session.date} ${new Date(r.session.startedAt).toTimeString().slice(0, 5)}: ${r.session.exercises.length} exercises, ${sets} sets`);
}
if (flag('--dry')) { if (flag('--json')) console.log(JSON.stringify(out.map(o => o.s), null, 1)); process.exit(0); }
if (!out.length) { console.log('Nothing to send.'); process.exit(0); }
const key = env('REPS_BACKUP_KEY');
if (!key) { console.error('No passphrase: put it in .env after REPS_BACKUP_KEY= (see .env.example)'); process.exit(1); }
let base; try { base = LIVE(); } catch (e) { console.error(e.message); process.exit(1); }
const r = await fetch(`${base}/api/inbox`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-backup-key': key }, body: JSON.stringify({ sessions: out.map(o => o.s) }) });
const j = await r.json().catch(() => ({}));
if (!r.ok) { console.error(`Inbox answered ${r.status}${j.error ? ': ' + j.error : ''}`); process.exit(1); }
console.log(`Sent to Reps: ${j.added} new, ${j.pending} waiting for the phone. Open Reps to bring them in.`);
if (!opt('--dir')) {
  const sent = path.join(path.dirname(dir), 'sent'); fs.mkdirSync(sent, { recursive: true });
  for (const o of out) fs.renameSync(path.join(dir, o.f), path.join(sent, o.f));
}
