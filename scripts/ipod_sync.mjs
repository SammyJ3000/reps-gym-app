// iPod sync: puts this week's Reps programme onto the iPod's GYM app.
//
//   node scripts/ipod_sync.mjs                 read your online backup (REPS_URL + REPS_BACKUP_KEY in .env), write to the iPod
//   node scripts/ipod_sync.mjs --from FILE     use a backup file saved from Reps (Plan > Backup) instead: no online backup needed
//   node scripts/ipod_sync.mjs --dry           print the plan, don't write anything
//   node scripts/ipod_sync.mjs --ipod PATH     where the iPod is mounted (Windows/Linux, or if it isn't found by itself)
//
// Read-only on Reps: it only GETs the latest online backup. Nothing is sent back here.
// The passphrase lives in .env as REPS_BACKUP_KEY=... (gitignored). Never print it.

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

// ── load the snapshot ──────────────────────────────────────────────
async function loadSnapshot() {
  if (opt('--from')) return JSON.parse(fs.readFileSync(opt('--from'), 'utf8'));
  const key = env('REPS_BACKUP_KEY');
  if (!key) throw new Error('No passphrase yet. Put it in .env after REPS_BACKUP_KEY= (or use --from with a backup file).');
  const r = await fetch(`${LIVE()}/api/backup`, { headers: { 'x-backup-key': key }, cache: 'no-store' });
  if (r.status === 401) throw new Error('The passphrase in .env does not match the one in Reps.');
  if (!r.ok) throw new Error(`Online backup answered ${r.status}.`);
  return r.json();
}

// ── mirror Reps' own logic ─────────────────────────────────────────
const parse = (snap, k, d) => { try { return snap.data[k] !== undefined ? JSON.parse(snap.data[k]) : d; } catch { return d; } };
const parseWeight = s => { if (s === null || s === undefined || s === '') return null; const n = parseFloat(String(s).replace(/[^0-9.]/g, '')); return isNaN(n) ? null : n; };
const TIMED_RE = /\((s|sec|secs|seconds?)\)|\bseconds?\b|\bsecs?\b|plank|\bhold\b|wall sit|dead hang|carry/i;
// Exercise-name matching is lifted from Reps itself (index.html), so it always agrees with the app.
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const exKey = new Function(SRC.slice(SRC.indexOf('const TOKEN_ALIASES'), SRC.indexOf('// Merges made in the Plan screen')) + '; return exKey;')();
let ALIASES = {};
const key = name => { let k = exKey(name), hops = 0; while (ALIASES[k] && hops < 6) { k = exKey(ALIASES[k]); hops++; } return k; };
const easeWeight = w => { const x = w * 0.9; return x >= 20 ? Math.round(x / 2.5) * 2.5 : Math.round(x * 2) / 2; };
const sessionTime = s => { const n = Number(s.id); return isNaN(n) ? new Date(s.date + 'T12:00:00').getTime() : n; };
// Rest: heavy compound lifts get 2:30, isolation moves 1:30 (90s everywhere was too short).
const COMPOUND_RE = /press|squat|deadlift|\brdl\b|row|pulldown|pull down|pull.?up|chin.?up|\bdips?\b|lunge|split squat|hip thrust|step.?up/i;
const restFor = name => COMPOUND_RE.test(name) && !/calf|fly|pec deck|raise|curl|extension|pushdown|straight.?arm/i.test(name) ? 150 : 90;
// Weight steps on the iPod: free-weight compounds move in 2.5 kg, cables/machines/isolation in 1 kg.
const stepFor = name => /barbell|\bbb\b|dumbbell|\bdb\b|bench|squat|deadlift|\brdl|leg press|hip thrust|lunge|ez bar|kettlebell|smith/i.test(name) && !/cable|pulldown|pec deck|fly|raise|curl|extension|pushdown|crunch/i.test(name) ? 2.5 : 1;
const num = n => Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
const clean = s => String(s).replace(/[|\r\n]/g, ' ').trim();

function lastEntry(sessions, name) {
  const target = key(name);
  const sorted = [...sessions].sort((a, b) => sessionTime(b) - sessionTime(a));
  for (const s of sorted) for (const e of s.exercises || []) {
    if (key(e.exercise) === target && (e.sets || []).some(x => x.done || parseWeight(x.weight) !== null || x.secs)) return Object.assign({ date: s.date }, e);
  }
  return null;
}
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const shortDate = d => { const [, m, day] = String(d || '').split('-'); return m ? `${parseInt(day)} ${MON[parseInt(m) - 1]}` : ''; };
// "37.5 x 8, 24 Nov" (heaviest set last time) or "45s, 24 Nov" for timed
function lastText(last, timed) {
  if (!last) return '';
  const sets = (last.sets || []).filter(x => timed ? (x.secs ?? x.reps) : parseWeight(x.weight) !== null || x.reps);
  if (!sets.length) return '';
  if (timed) return `${Math.max(...sets.map(x => parseFloat(x.secs ?? x.reps) || 0))}s, ${shortDate(last.date)}`;
  const top = sets.reduce((a, x) => (parseWeight(x.weight) || 0) > (parseWeight(a.weight) || 0) ? x : a, sets[0]);
  const w = parseWeight(top.weight);
  return `${w !== null ? num(w) + ' x ' : ''}${top.reps || '?'}, ${shortDate(last.date)}`;
}

function build(snap) {
  if (!snap || snap.app !== 'fitness-tracker' || !snap.data) throw new Error('That is not a Reps backup.');
  const plan = parse(snap, 'fitness_workout_plan', {});
  const prog = parse(snap, 'fitness_programme_state', null);
  const sessions = parse(snap, 'fitness_sessions', []);
  ALIASES = parse(snap, 'fitness_exercise_aliases', {});
  const restSecs = parse(snap, 'fitness_prefs', {}).restSecs || 90;
  if (!prog || !plan[String(prog.week)]) throw new Error('No current programme week found in Reps.');
  const wk = plan[String(prog.week)];
  const names = Object.keys(wk).filter(n => wk[n]?.length);
  const done = new Set(sessions.filter(s => sessionTime(s) >= prog.weekSince &&
    (s.programmeId ? s.programmeId === prog.id && s.week === prog.week : names.includes(s.day))).map(s => s.day));
  const lastDate = n => sessions.filter(s => s.day === n).map(s => s.date).sort().pop() || '';
  // remaining first, longest-rested first (Reps' suggestOrder), then done ones
  const order = names.map((n, i) => ({ n, i, d: lastDate(n), done: done.has(n) }))
    .sort((a, b) => (a.done - b.done) || ((a.d || '') === (b.d || '') ? a.i - b.i : (a.d || '').localeCompare(b.d || '')));

  const lines = [`WEEK|${prog.week}|${clean(prog.name || 'Programme')}|${prog.id}|${restSecs}${prog.easeBack ? '|eased' : ''}`];
  for (const { n, done: isDone } of order) {
    lines.push(`SESSION|${clean(n)}${isDone ? '|done' : ''}`);
    for (const p of wk[n]) {
      const timed = TIMED_RE.test(p.exercise);
      const last = lastEntry(sessions, p.exercise);
      const lastSet = last ? last.sets[last.sets.length - 1] : null;
      const sets = parseInt(p.sets) || (last ? last.sets.length : 3);
      if (timed) {
        const s = lastSet ? parseFloat(lastSet.secs ?? lastSet.reps) : NaN;
        lines.push(`EX|${clean(p.exercise)}|${sets}|T${!isNaN(s) ? Math.round(s) : (parseInt(p.reps) || 30)}|0|${restFor(p.exercise)}|${clean(lastText(last, true))}|${stepFor(p.exercise)}`);
      } else {
        const lastW = lastSet ? parseWeight(lastSet.weight) : null, planW = parseWeight(p.weight);
        let w = lastW !== null && planW !== null ? Math.max(lastW, planW) : (lastW ?? planW ?? 0);
        if (prog.easeBack && w) w = easeWeight(w);
        const reps = parseInt(p.reps) || (lastSet ? parseInt(lastSet.reps) : 0) || 8;
        lines.push(`EX|${clean(p.exercise)}|${sets}|${reps}|${num(w)}|${restFor(p.exercise)}|${clean(lastText(last, false))}|${stepFor(p.exercise)}`);
      }
    }
  }
  // Exercise library for swapping or adding on the iPod: Reps' built-ins, his own, and everything he has logged.
  const lib = new Map();
  const builtin = SRC.slice(SRC.indexOf('const BUILTIN_EXERCISES = `') + 27, SRC.indexOf('`', SRC.indexOf('const BUILTIN_EXERCISES = `') + 27));
  for (const l of builtin.split('\n')) { const [n, m] = l.split('|'); if (n && n.trim()) lib.set(key(n), [n.trim(), (m || 'Other').trim()]); }
  for (const x of parse(snap, 'fitness_exercise_library', [])) if (x.name && !lib.has(key(x.name))) lib.set(key(x.name), [x.name, x.muscle || 'Mine']);
  for (const se of sessions) for (const e of se.exercises || []) if (e.exercise && !lib.has(key(e.exercise))) lib.set(key(e.exercise), [e.exercise, 'Mine']);
  for (const [, [n, m]] of [...lib].sort((a, b) => a[1][1].localeCompare(b[1][1]) || a[1][0].localeCompare(b[1][0])))
  {
    const timed = TIMED_RE.test(n), last = lastEntry(sessions, n);
    const lw = last && !timed ? Math.max(0, ...last.sets.map(x => parseWeight(x.weight) || 0)) : 0;
    lines.push(`LIB|${clean(n)}|${clean(m)}|${timed ? 'T' : ''}|${restFor(n)}|${num(lw)}|${clean(lastText(last, timed))}|${stepFor(n)}`);
  }
  return lines.join('\n') + '\n';
}

// ── find the iPod ──────────────────────────────────────────────────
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

let snap, text;
try { snap = await loadSnapshot(); text = build(snap); }
catch (e) { console.error(e.message); process.exit(1); }
if (flag('--dry')) { process.stdout.write(text); process.exit(0); }
const ipod = findIpod();
if (!ipod) { console.error('No Rockbox iPod found. Plug it in, or pass --ipod PATH.'); process.exit(1); }
const gym = path.join(ipod, '.rockbox', 'gym');
fs.mkdirSync(path.join(gym, 'logs'), { recursive: true });
fs.writeFileSync(path.join(gym, 'plan.txt'), text);
const app = path.join(ROOT, 'ipod', 'gym.lua');
const apps = path.join(ipod, '.rockbox', 'rocks', 'apps');
if (fs.existsSync(app)) { fs.mkdirSync(apps, { recursive: true }); fs.copyFileSync(app, path.join(apps, 'gym.lua')); }
const week = text.split('\n')[0].split('|');
console.log(`Week ${week[1]} of "${week[2]}" is on the iPod (${(text.match(/^SESSION/mg) || []).length} sessions). Eject it, then open Plugins > Applications > gym.`);
