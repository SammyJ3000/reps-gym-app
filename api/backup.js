// Online backup for Reps. One user, one passphrase.
//
//   GET  /api/backup?ping=1   -> { ok } (true once the store and passphrase are configured)
//   POST /api/backup          -> saves the snapshot (header x-backup-key)
//   GET  /api/backup          -> returns the latest snapshot (header x-backup-key)
//
// Needs two environment variables on the Vercel project:
//   BLOB_READ_WRITE_TOKEN  added automatically when a Blob store is connected
//   BACKUP_KEY             a passphrase you choose; type it into the app once per phone
//
// Blobs are private. Each push overwrites latest.json and that day's copy, so there
// is always a day-by-day history to roll back to.

const { put, get } = require('@vercel/blob');
const crypto = require('crypto');

const MAX_BYTES = 4 * 1024 * 1024;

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

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const configured = !!(process.env.BLOB_READ_WRITE_TOKEN && process.env.BACKUP_KEY);

  if (req.method === 'GET' && req.query.ping) return res.status(200).json({ ok: configured });
  if (!configured) return res.status(503).json({ error: 'not configured' });
  if (!keyOk(req.headers['x-backup-key'])) return res.status(401).json({ error: 'unauthorised' });

  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
      if (Buffer.byteLength(body) > MAX_BYTES) return res.status(413).json({ error: 'too large' });
      const snap = JSON.parse(body);
      if (snap.app !== 'fitness-tracker' || !snap.data) return res.status(400).json({ error: 'not a backup' });
      const day = new Date().toISOString().slice(0, 10);
      const opts = { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true };
      await Promise.all([
        put(`${folder()}/latest.json`, body, opts),
        put(`${folder()}/${day}.json`, body, opts),
      ]);
      return res.status(200).json({ ok: true, savedAt: new Date().toISOString() });
    }

    if (req.method === 'GET') {
      const result = await get(`${folder()}/latest.json`, { access: 'private', useCache: false });
      if (!result || !result.stream) return res.status(404).json({ error: 'no backup yet' });
      const text = await new Response(result.stream).text();
      res.setHeader('Content-Type', 'application/json');
      return res.status(200).send(text);
    }

    return res.status(405).json({ error: 'method not allowed' });
  } catch (err) {
    console.error('backup failed', err);
    return res.status(500).json({ error: 'backup failed' });
  }
};
