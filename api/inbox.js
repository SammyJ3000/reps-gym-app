// iPod inbox for Reps. Sessions logged on the iPod are sent up by scripts/ipod_logs_up.mjs on your computer; the phone collects them when it opens.
// Same store, same passphrase and same folder as api/backup.js. It never reads or writes the backup itself.
//
//   POST   /api/inbox  { sessions: [...] }  -> adds them to <folder>/inbox.json, skipping any id already waiting
//   GET    /api/inbox                       -> { sessions: [...] }  everything waiting ([] when there is nothing)
//   DELETE /api/inbox  { ids: [...] }       -> removes those ids (the phone does this once they are safely merged)
//
// Every request needs the header x-backup-key. A session is whatever the computer sent, as long as it has a string id:
//   { id: String(startedAtMs), date: 'YYYY-MM-DD', day, programmeId, week, startedAt, finishedAt, source: 'ipod',
//     exercises: [{ exercise, swappedFrom?, sets: [{ reps: '8', weight: '37.5', done: true, at }] }] }
//   timed sets are { secs: '45', done: true, at }
//
// Needs the same two environment variables as the backup: BLOB_READ_WRITE_TOKEN and BACKUP_KEY.

const { put, get } = require('@vercel/blob');
const crypto = require('crypto');

const MAX_BYTES = 1024 * 1024;

function keyOk(given) {
  const expected = process.env.BACKUP_KEY || '';
  if (!expected || typeof given !== 'string') return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// Folder name derived from the passphrase, so a leaked store id alone finds nothing.
function folder() {
  return 'backups/' + crypto.createHash('sha256').update('fitness:' + process.env.BACKUP_KEY).digest('hex').slice(0, 24);
}

async function readInbox() {
  let result;
  try { result = await get(`${folder()}/inbox.json`, { access: 'private', useCache: false }); }
  catch (err) { if (err && (err.name === 'BlobNotFoundError' || err.status === 404)) return []; throw err; }
  if (!result || !result.stream) return [];
  const text = await new Response(result.stream).text();
  const list = JSON.parse(text || '[]');
  return Array.isArray(list) ? list : [];
}

function writeInbox(list) {
  return put(`${folder()}/inbox.json`, JSON.stringify(list), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
}

function bodyOf(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body) return JSON.parse(req.body);
  return {};
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const configured = !!(process.env.BLOB_READ_WRITE_TOKEN && process.env.BACKUP_KEY);
  if (!configured) return res.status(503).json({ error: 'not configured' });
  if (!keyOk(req.headers['x-backup-key'])) return res.status(401).json({ error: 'unauthorised' });

  try {
    if (req.method === 'GET') return res.status(200).json({ sessions: await readInbox() });

    if (req.method === 'POST') {
      let body;
      try { body = bodyOf(req); } catch { return res.status(400).json({ error: 'not json' }); }
      if (!Array.isArray(body.sessions)) return res.status(400).json({ error: 'sessions must be a list' });
      if (Buffer.byteLength(JSON.stringify(body)) > MAX_BYTES) return res.status(413).json({ error: 'too large' });
      const incoming = body.sessions.filter(s => s && typeof s.id === 'string' && s.id !== '');
      if (incoming.length !== body.sessions.length) return res.status(400).json({ error: 'every session needs a string id' });
      const waiting = await readInbox();
      const ids = new Set(waiting.map(s => s.id));
      let added = 0;
      for (const s of incoming) { if (ids.has(s.id)) continue; ids.add(s.id); waiting.push(s); added++; }
      if (Buffer.byteLength(JSON.stringify(waiting)) > MAX_BYTES) return res.status(413).json({ error: 'inbox full' });
      if (added) await writeInbox(waiting);
      return res.status(200).json({ ok: true, added, pending: waiting.length });
    }

    if (req.method === 'DELETE') {
      let body;
      try { body = bodyOf(req); } catch { return res.status(400).json({ error: 'not json' }); }
      if (!Array.isArray(body.ids)) return res.status(400).json({ error: 'ids must be a list' });
      const gone = new Set(body.ids.map(String));
      const waiting = await readInbox();
      const left = waiting.filter(s => !gone.has(String(s.id)));
      if (left.length !== waiting.length) await writeInbox(left);
      return res.status(200).json({ ok: true, removed: waiting.length - left.length, pending: left.length });
    }

    return res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    console.error('inbox failed', err);
    return res.status(500).json({ error: 'inbox failed' });
  }
};
