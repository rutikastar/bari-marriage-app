
'use strict';
// Tiny file-backed database: everything lives in one JSON file (DATA_DIR/db.json), written atomically.
// Fine for a few thousand profiles on a single server. To scale, replace this module with SQLite or Postgres:
// server.js only touches `db.<table>` arrays plus save().
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DIR, { recursive: true });
const FILE = path.join(DIR, 'db.json');
const db = { users: [], profiles: [], interests: [], messages: [], saved: [], blocks: [], views: [], reports: [], nextMsg: 1, nextUser: 1 };
try { Object.assign(db, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { if (e.code !== 'ENOENT') throw e; }

let timer = null;
function flush() { clearTimeout(timer); timer = null; const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, FILE); }
function save() { if (!timer) timer = setTimeout(flush, 250); }
process.on('exit', () => { if (timer) flush(); });
['SIGINT', 'SIGTERM'].forEach(s => process.on(s, () => { if (timer) flush(); process.exit(0); }));

function secret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const f = path.join(DIR, 'secret.key');
  try { return fs.readFileSync(f, 'utf8'); } catch (e) { const s = crypto.randomBytes(48).toString('hex'); fs.writeFileSync(f, s, { mode: 0o600 }); return s; }
}

if (!db.profiles.length && process.env.SEED_DEMO !== '0') {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8'));
  const now = Date.now();
  seed.forEach((p, i) => {
    const d = { ...p.data }; delete d.id; const photo = d.photo; delete d.photo;
    db.profiles.push({ id: p.id, userId: null, data: d, photos: photo ? [photo] : [], verified: !!p.verified, vstat: p.verified ? 'verified' : 'none',
      hidden: false, photoPrivacy: 'all', demo: true, created: now - (i + 1) * 864e5, lastSeen: now - [0, 2, 5, 20, 0, 70][i % 6] * 36e5 });
  });
  save();
}
module.exports = { db, save, flush, secret, DIR };
