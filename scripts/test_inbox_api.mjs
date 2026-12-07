// Test for api/inbox.js, run against an in-memory stand-in for @vercel/blob. Nothing is installed and nothing leaves
// this machine: the real store, the live site and the online backup are never touched.
//   node scripts/test_inbox_api.mjs
// Also checks that api/inbox.js uses the passphrase check and folder of api/backup.js, character for character.
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = new Map();
const blob = {
  put: async (key, body) => { store.set(key, String(body)); return { pathname: key }; },
  get: async key => store.has(key) ? { stream: new Response(store.get(key)).body } : null,
};
const realLoad = Module._load;
Module._load = function (request, ...rest) { return request === '@vercel/blob' ? blob : realLoad.call(this, request, ...rest); };
const require = createRequire(import.meta.url);

process.env.BLOB_READ_WRITE_TOKEN = 'test-token';
process.env.BACKUP_KEY = 'test passphrase';
const handler = require(path.join(ROOT, 'api/inbox.js'));
const KEY = { 'x-backup-key': 'test passphrase' };
async function call(method, { headers = KEY, body, query = {} } = {}) {
  let status = 200, json = null;
  const res = { setHeader() {}, status(c) { status = c; return this; }, json(j) { json = j; return this; }, send(t) { json = t; return this; } };
  await handler({ method, headers, body, query }, res);
  return { status, json };
}

const checks = [];
const ok = (name, cond, detail = '') => { checks.push({ check: name, pass: !!cond }); if (!cond) console.log('  FAIL', name, detail); };
const sess = (id, day = 'Legs') => ({ id, date: '2026-11-25', day, programmeId: 'p1', week: 3, startedAt: Number(id), finishedAt: Number(id) + 3600000, source: 'ipod',
  exercises: [{ exercise: 'Leg Press', sets: [{ reps: '8', weight: '105', done: true, at: Number(id) + 60000 }] }, { exercise: 'Plank Hold', sets: [{ secs: '45', done: true, at: Number(id) + 120000 }] }] });
const folder = 'backups/' + crypto.createHash('sha256').update('fitness:test passphrase').digest('hex').slice(0, 24);

// The passphrase check and the folder are the backup's own.
const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const fn = (text, name) => { const a = text.indexOf(`function ${name}(`); return text.slice(a, text.indexOf('\n}\n', a) + 3); };
ok('keyOk is the same code as api/backup.js', fn(src('api/inbox.js'), 'keyOk') === fn(src('api/backup.js'), 'keyOk'));
ok('folder is the same code as api/backup.js', fn(src('api/inbox.js'), 'folder') === fn(src('api/backup.js'), 'folder'));

let r = await call('GET', { headers: {} });
ok('no passphrase: 401', r.status === 401);
r = await call('GET', { headers: { 'x-backup-key': 'wrong' } });
ok('wrong passphrase: 401', r.status === 401);
r = await call('POST', { headers: { 'x-backup-key': 'wrong' }, body: { sessions: [sess('1')] } });
ok('wrong passphrase cannot write', r.status === 401 && store.size === 0);

r = await call('GET');
ok('empty inbox: 200 and an empty list', r.status === 200 && Array.isArray(r.json.sessions) && r.json.sessions.length === 0, JSON.stringify(r));
r = await call('POST', { body: { sessions: [sess('1795714920000'), sess('1795801320000', 'Chest & Triceps')] } });
ok('POST adds two', r.status === 200 && r.json.added === 2 && r.json.pending === 2, JSON.stringify(r));
ok('written to <folder>/inbox.json and nowhere else', store.size === 1 && store.has(`${folder}/inbox.json`), [...store.keys()].join());
r = await call('POST', { body: { sessions: [{ ...sess('1795714920000'), day: 'CHANGED' }, sess('1795887720000')] } });
ok('POST again: the id already waiting is skipped, not overwritten', r.json.added === 1 && r.json.pending === 3, JSON.stringify(r));
r = await call('GET');
ok('GET returns all three, the first unchanged', r.json.sessions.length === 3 && r.json.sessions[0].day === 'Legs' && JSON.stringify(r.json.sessions[0]) === JSON.stringify(sess('1795714920000')));
r = await call('POST', { body: JSON.stringify({ sessions: [sess('1795887720000')] }) });
ok('a body sent as a string is read too', r.status === 200 && r.json.added === 0 && r.json.pending === 3, JSON.stringify(r));
r = await call('POST', { body: { sessions: 'nope' } });
ok('POST without a list: 400', r.status === 400);
r = await call('POST', { body: { sessions: [{ day: 'no id' }] } });
ok('POST a session with no id: 400, nothing stored', r.status === 400 && JSON.parse(store.get(`${folder}/inbox.json`)).length === 3);
r = await call('DELETE', { body: { ids: ['1795714920000', 'not-there'] } });
ok('DELETE removes the ids given', r.status === 200 && r.json.removed === 1 && r.json.pending === 2, JSON.stringify(r));
r = await call('GET');
ok('GET after DELETE', r.json.sessions.map(s => s.id).join() === '1795801320000,1795887720000');
r = await call('DELETE', { body: {} });
ok('DELETE without ids: 400', r.status === 400);
r = await call('DELETE', { body: { ids: ['1795801320000', '1795887720000'] } });
r = await call('GET');
ok('inbox empty again', r.json.sessions.length === 0);
r = await call('PUT');
ok('other methods: 405', r.status === 405);
ok('the backup blobs were never written', ![...store.keys()].some(k => /latest\.json|\d{4}-\d{2}-\d{2}\.json/.test(k)));
delete process.env.BACKUP_KEY;
r = await call('GET');
ok('not configured: 503', r.status === 503);

const failed = checks.filter(c => !c.pass).length;
console.log(`inbox api: ${checks.length} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
