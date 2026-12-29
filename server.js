
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { gunaMilan, roles, manglikNote } = require('./guna');
const { db, save, secret } = require('./store');

const PORT = +process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const SECRET = secret();
const CORS = process.env.CORS_ORIGIN || '';           // e.g. https://localhost for a Capacitor app
const GKEY = process.env.GOOGLE_TRANSLATE_KEY || '';  // optional: Google Cloud Translation API key

/* ---------- helpers ---------- */
class HttpErr extends Error { constructor(st, msg, extra) { super(msg); this.st = st; this.extra = extra || {}; } }
const bad = (m, st) => { throw new HttpErr(st || 400, m); };
const b64u = b => Buffer.from(b).toString('base64url');
function sign(uid) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), p = b64u(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1e3) + 60 * 864e2 }));
  return h + '.' + p + '.' + crypto.createHmac('sha256', SECRET).update(h + '.' + p).digest('base64url');
}
function verifyTok(tok) {
  try {
    const [h, p, s] = String(tok).split('.'); const e = crypto.createHmac('sha256', SECRET).update(h + '.' + p).digest(), g = Buffer.from(s, 'base64url');
    if (e.length !== g.length || !crypto.timingSafeEqual(e, g)) return null;
    const pl = JSON.parse(Buffer.from(p, 'base64url')); return pl.exp > Date.now() / 1e3 ? pl : null;
  } catch (e) { return null; }
}
function hashPw(pw) { const salt = crypto.randomBytes(16).toString('hex'); return 'scrypt$' + salt + '$' + crypto.scryptSync(pw, salt, 64).toString('hex'); }
function checkPw(pw, stored) {
  const [, salt, hex] = String(stored).split('$'); if (!salt) return false;
  const a = crypto.scryptSync(pw, salt, 64), b = Buffer.from(hex, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const normPhone = p => String(p || '').replace(/[^0-9]/g, '');
const hits = new Map();
function limit(ip, key, max, ms) {
  const k = key + ip, n = Date.now(), a = (hits.get(k) || []).filter(t => n - t < ms); a.push(n); hits.set(k, a);
  if (a.length > max) bad('Too many attempts. Please wait a few minutes and try again.', 429);
}

/* ---------- domain logic (same rules as the app's demo mode) ---------- */
const ageOf = dob => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || ''); if (!m) return null; const t = new Date(); let a = t.getFullYear() - +m[1]; if (t.getMonth() + 1 < +m[2] || (t.getMonth() + 1 === +m[2] && t.getDate() < +m[3])) a--; return a; };
const hasChart = d => !!(d && d.rashi && d.nakshatra);
const rowOf = id => db.profiles.find(p => p.id === id);
const userOf = row => row.userId ? db.users.find(u => u.id === row.userId) : null;
const phoneOf = row => { const u = userOf(row); return u ? u.phone : '9876500000'; };
const interestOf = (a, b) => db.interests.find(x => x.from === a && x.to === b);
const sent = (a, b) => { const x = interestOf(a, b); return !!x && x.status === 'sent'; };
const isMutual = (a, b) => sent(a, b) && sent(b, a);
const blocked = (a, b) => db.blocks.some(x => (x.by === a && x.target === b) || (x.by === b && x.target === a));
const unreadFrom = (peer, me) => db.messages.filter(x => x.from === peer && x.to === me && !x.read).length;
function activeText(row) {
  const m = (Date.now() - (row.lastSeen || 0)) / 6e4;
  if (m < 5) return 'Online now'; if (m < 60 * 24) return m < 60 * 3 ? 'Active ' + Math.max(1, Math.round(m / 60)) + ' hours ago' : 'Active today';
  if (m < 60 * 48) return 'Active yesterday'; return 'Active ' + Math.round(m / 1440) + ' days ago';
}
function matchObj(meD, d, age) {
  if (!meD || !meD.prefAge) return null;
  const parts = String(meD.prefAge).split('-').map(Number), hits = [], misses = []; let pts = 0, tot = 0;
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) { tot += 30; if (age != null && age >= Math.min(...parts) && age <= Math.max(...parts)) { pts += 30; hits.push('Age'); } else misses.push('Age'); }
  for (const [pref, val, w, lab] of [[meD.prefReligion, d.religion, 20, 'Religion'], [meD.prefCommunity, d.community, 15, 'Community'], [meD.prefLocation, d.location, 15, 'Location'], [meD.prefEducation, d.education, 10, 'Education']]) {
    const any = !pref || /^any$/i.test(String(pref).trim()); tot += w;
    if (any || (val && String(pref).toLowerCase().includes(String(val).toLowerCase()))) { pts += w; hits.push(lab); } else misses.push(lab);
  }
  return tot ? { pct: Math.round(pts / tot * 100), hits, misses } : null;
}
function gunaFor(meD, d) {
  if (!hasChart(meD) || !hasChart(d)) return null;
  const r = roles(meD.gender, d.gender, meD, d);
  try { return { ...gunaMilan(r.bride, r.groom), assumedRoles: r.assumed, manglik: manglikNote(meD.manglik, d.manglik) }; } catch (e) { return null; }
}
const photoLocked = (row, mine) => row.photoPrivacy === 'matches' && !(mine && (mine.id === row.id || isMutual(mine.id, row.id)));
const isPro = row => { const u = userOf(row); return !!u && planOf(u) === 'pro'; };
function card(row, mine) {
  const d = row.data, age = ageOf(d.dob), other = mine && mine.id !== row.id, mutual = !!other && isMutual(mine.id, row.id), lock = photoLocked(row, mine);
  const m = other ? matchObj(mine.data, d, age) : null;
  const g = other && hasChart(mine.data) && hasChart(d) ? ((gunaFor(mine.data, d) || {}).total ?? null) : null;
  return { id: row.id, name: d.fullName, age, gender: d.gender, location: d.location || d.workingLocation || '', education: d.education || '', occupation: d.occupation || '', job: d.job || '',
    height: d.height ?? null, income: d.income ?? null, marital: d.marital || '', religion: d.religion || '', bio: (d.bio || '').slice(0, 160), photo: lock ? null : (row.photos[0] || null), locked: lock,
    featured: isPro(row), verified: !!row.verified, match: m ? m.pct : null, guna: g, manglik: d.manglik || '', saved: !!mine && db.saved.some(s => s.by === mine.id && s.target === row.id),
    demo: !!row.demo, active: activeText(row), phone: mutual ? phoneOf(row) : undefined, unread: mutual ? unreadFrom(row.id, mine.id) : 0 };
}
function detail(row, mine) {
  const d0 = row.data, age = ageOf(d0.dob), owner = !!mine && mine.id === row.id, mutual = !owner && !!mine && isMutual(mine.id, row.id), visible = owner || mutual, d = { ...d0 };
  if (!visible) { delete d.motherPhone; delete d.fatherPhone; delete d.email; delete d.address; } else d.phone = phoneOf(row);
  const gm = mine && !owner ? gunaFor(mine.data, d0) : null, lock = photoLocked(row, mine);
  return { id: row.id, data: d, age, photos: lock ? [] : row.photos, photoLocked: lock, mine: owner, contactVisible: visible, mutual, verified: !!row.verified,
    saved: !!mine && db.saved.some(s => s.by === mine.id && s.target === row.id), match: mine && !owner ? matchObj(mine.data, d0, age) : null, guna: gm,
    gunaNeeds: mine && !owner && !gm ? (!hasChart(mine.data) ? 'mine' : !hasChart(d0) ? 'theirs' : null) : null, interestSent: !!mine && sent(mine.id, row.id) };
}
/* ---------- plans and usage limits ----------
   Free: 2 searches + 2 filter uses per rolling hour. Plus: 200 each per rolling 30 days. Pro: unlimited, shown first with a Featured badge. */
const WIN = { free: [36e5, 2], plus: [30 * 864e5, 200], pro: [0, null] };
const anon = new Map();                       // visitors without an account are treated as Free, tracked by IP
const holderOf = (user, ip) => user || (anon.get(ip) || (anon.set(ip, { plan: 'free' }), anon.get(ip)));
function planOf(h) { if (h.plan && h.plan !== 'free' && h.planUntil && h.planUntil < Date.now()) { h.plan = 'free'; h.planUntil = null; } return h.plan || 'free'; }
function usageObj(h) {
  const p = planOf(h), [win, lim] = WIN[p], now = Date.now(), u = h.usage || (h.usage = { s: [], f: [] });
  const mk = k => { if (lim === null) return { used: 0, limit: null, reset: null }; u[k] = u[k].filter(t => now - t < win); return { used: u[k].length, limit: lim, reset: u[k].length ? u[k][0] + win : null }; };
  return { plan: p, s: mk('s'), f: mk('f') };
}
function spend(h, kind, sig) {
  const [win, lim] = WIN[planOf(h)]; if (lim === null) return null;
  const u = h.usage || (h.usage = { s: [], f: [] }), now = Date.now(), last = kind === 's' ? 'lastS' : 'lastF';
  u[kind] = u[kind].filter(t => now - t < win);
  if (u[last] === sig && u[kind].length) return null;     // the same search or filter again is not counted twice
  if (u[kind].length >= lim) return kind;
  u[kind].push(now); u[last] = sig; save(); return null;
}
function meInfo(user, row) {
  return { phone: user.phone, push: false, pushAvailable: false, plan: planOf(user), planUntil: user.planUntil || null, usage: usageObj(user), lang: user.lang || 'en',
    profile: row ? { id: row.id, data: row.data, photos: row.photos, verified: !!row.verified, verifyStatus: row.verified ? 'verified' : (row.vstat || 'none'), settings: { hidden: !!row.hidden, photoPrivacy: row.photoPrivacy || 'all' } } : null };
}
function cleanData(d) {
  d = d && typeof d === 'object' ? d : {}; const out = {};
  for (const [k, v] of Object.entries(d)) {
    if (k === 'photo' || k === 'phone') continue;
    if (typeof v === 'string') out[k] = v.slice(0, 2000); else if (typeof v === 'number' && isFinite(v)) out[k] = v; else if (v === null) out[k] = null;
  }
  return out;
}
function cleanPhotos(p) {
  if (!Array.isArray(p)) return []; const out = [];
  for (const x of p.slice(0, 6)) { if (typeof x === 'string' && /^data:image\/(jpeg|png|webp|svg\+xml)[;,]/.test(x) && x.length < 2.5e6) out.push(x); }
  return out;
}
function validateProfile(d, creating) {
  if (!d.fullName || !String(d.fullName).trim()) bad('Please enter your full name.');
  const a = ageOf(d.dob); if (a === null) bad('Please enter a valid date of birth.'); if (a < 18) bad('You must be 18 or older to use Bari Marriage.'); if (a > 100) bad('Please enter a valid date of birth.');
  if (d.rashi && !d.nakshatra) bad('Choose your rashi together with your nakshatra.');
  if (creating && !['Man', 'Woman'].includes(d.gender) && !d.gender) bad('Please choose your gender.');
}
function cascadeDelete(row) {
  const id = row.id;
  db.profiles = db.profiles.filter(p => p.id !== id); db.interests = db.interests.filter(x => x.from !== id && x.to !== id);
  db.messages = db.messages.filter(x => x.from !== id && x.to !== id); db.saved = db.saved.filter(x => x.by !== id && x.target !== id);
  db.blocks = db.blocks.filter(x => x.by !== id && x.target !== id); db.views = db.views.filter(x => x.viewer !== id && x.target !== id);
}
function newProfileId() { let id; do { id = 'BM' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0'); } while (rowOf(id)); return id; }

/* ---------- translation proxy (keeps API keys on the server) ---------- */
async function translateMany(texts, to) {
  if (GKEY) {
    const r = await fetch('https://translation.googleapis.com/language/translate/v2?key=' + encodeURIComponent(GKEY), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: texts, target: to, format: 'text' }) });
    const j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'Translation failed');
    return { texts: j.data.translations.map(x => x.translatedText), provider: 'google-cloud' };
  }
  const out = await Promise.all(texts.map(async t => {
    const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' + to + '&dt=t&q=' + encodeURIComponent(t));
    if (!r.ok) throw new Error('Translation service unavailable'); const j = await r.json(); return (j[0] || []).map(x => x[0]).join('');
  }));
  return { texts: out, provider: 'free' };
}

/* ---------- routes ---------- */
const routes = [];
const R = (method, re, fn, auth) => routes.push({ method, re, fn, auth });
const needProfile = c => { if (!c.me) bad('Create your profile first.', 401); return c.me; };

R('GET', /^\/api\/stats$/, () => ({ profiles: db.profiles.filter(p => !p.hidden).length }));
R('GET', /^\/api\/summary$/, c => {
  if (!c.me) return { unread: 0, newInterests: 0, usage: usageObj(holderOf(c.user, c.ip)) };
  const me = c.me.id;
  return { unread: db.messages.filter(x => x.to === me && !x.read).length,
    newInterests: db.interests.filter(x => x.to === me && x.status === 'sent' && !x.seen && !isMutual(me, x.from)).length, usage: usageObj(holderOf(c.user, c.ip)) };
});
R('POST', /^\/api\/me\/seen$/, c => { if (c.me) { db.interests.forEach(x => { if (x.to === c.me.id) x.seen = true; }); save(); } return { ok: true }; });

R('POST', /^\/api\/profile\/create$/, c => {
  limit(c.ip, 'create', 10, 6e5);
  const b = c.body, phone = normPhone(b.phone);
  if (phone.length < 10 || phone.length > 15) bad('Enter a valid mobile number.');
  if (String(b.password || '').length < 6 || String(b.password).length > 72) bad('Password must be 6 to 72 characters.');
  if (!b.consent || !b.consent.terms || !b.consent.privacy || !b.consent.over18) bad('Please accept the Terms, the Privacy Policy and confirm you are 18 or older.');
  const data = cleanData(b.data); validateProfile(data, true);
  if (db.users.some(u => u.phone === phone)) bad('This mobile number already has an account. Please sign in.', 409);
  const user = { id: db.nextUser++, phone, hash: hashPw(String(b.password)), lang: 'en', created: Date.now(), consent: { ...b.consent, ts: Date.now() } };
  db.users.push(user);
  const row = { id: newProfileId(), userId: user.id, data, photos: cleanPhotos(b.photos), verified: false, vstat: 'none', hidden: false, photoPrivacy: 'all', demo: false, created: Date.now(), lastSeen: Date.now() };
  db.profiles.push(row); save();
  return { token: sign(user.id), id: row.id };
});
R('POST', /^\/api\/auth\/login$/, c => {
  limit(c.ip, 'login', 15, 6e5);
  const phone = normPhone(c.body.phone), u = db.users.find(x => x.phone === phone);
  if (!u || !checkPw(String(c.body.password || ''), u.hash)) bad('Mobile number or password is incorrect.', 401);
  return { token: sign(u.id), hasProfile: db.profiles.some(p => p.userId === u.id) };
});
R('GET', /^\/api\/me$/, c => meInfo(c.user, c.me), true);
R('DELETE', /^\/api\/me$/, c => { if (c.me) cascadeDelete(c.me); db.users = db.users.filter(u => u.id !== c.user.id); save(); return { ok: true }; }, true);
R('PUT', /^\/api\/me\/profile$/, c => {
  const row = needProfile(c), data = { ...row.data, ...cleanData(c.body.data) }; validateProfile(data, false);
  row.data = data; if (Array.isArray(c.body.photos)) row.photos = cleanPhotos(c.body.photos); save(); return { ok: true };
}, true);
R('PUT', /^\/api\/me\/settings$/, c => {
  const row = needProfile(c); row.hidden = !!c.body.hidden; row.photoPrivacy = c.body.photoPrivacy === 'matches' ? 'matches' : 'all'; save();
  return { ok: true, hidden: row.hidden, photoPrivacy: row.photoPrivacy, push: false };
}, true);
R('POST', /^\/api\/me\/lang$/, c => { if (['en', 'hi', 'mr'].includes(c.body.lang)) { c.user.lang = c.body.lang; save(); } return { ok: true }; }, true);
R('POST', /^\/api\/me\/push-token$/, () => ({ ok: true }), true);
R('POST', /^\/api\/me\/password$/, c => {
  if (!checkPw(String(c.body.old || ''), c.user.hash)) bad('Your current password is incorrect.', 401);
  const p = String(c.body.password || ''); if (p.length < 6 || p.length > 72) bad('Password must be 6 to 72 characters.');
  c.user.hash = hashPw(p); save(); return { ok: true };
}, true);
R('POST', /^\/api\/me\/verify$/, c => {
  const row = needProfile(c); if (row.verified) return { ok: true, status: 'verified' };
  row.vstat = 'pending'; save();
  // Real deployments: review the selfie/ID manually, then set verified=true from an admin tool. For testing, set AUTO_VERIFY=1.
  if (process.env.AUTO_VERIFY === '1') setTimeout(() => { row.verified = true; row.vstat = 'verified'; save(); }, 6000);
  return { ok: true, status: 'pending' };
}, true);
R('POST', /^\/api\/plan\/request$/, c => {
  const plan = c.body.plan; if (!['free', 'plus', 'pro'].includes(plan)) bad('Unknown plan.');
  if (plan !== 'free' && process.env.REQUIRE_PAYMENT === '1') {
    db.reports.push({ by: c.me ? c.me.id : null, target: null, reason: 'PLAN REQUEST: ' + plan, ts: Date.now() }); save();
    return { message: 'Request received. Your plan will be activated after payment is confirmed.', activated: false };
  }
  // Test mode (default): activate straight away. Set REQUIRE_PAYMENT=1 once a payment gateway is connected.
  c.user.plan = plan; c.user.planUntil = plan === 'free' ? null : Date.now() + 30 * 864e5; if (plan !== 'free') c.user.usage = { s: [], f: [] }; save();
  const nm = { free: 'Free', plus: 'Plus', pro: 'Pro' }[plan];
  return { message: plan === 'free' ? 'You are on the Free plan: 2 searches and 2 filter uses per hour.' : nm + ' plan activated for 30 days (test mode: no payment taken). Sample profiles are now hidden.', activated: true };
}, true);
R('POST', /^\/api\/translate$/, async c => {
  limit(c.ip, 'tr', 40, 6e5);
  const texts = Array.isArray(c.body.texts) ? c.body.texts.map(String) : [], to = c.body.to;
  if (!['en', 'hi', 'mr'].includes(to)) bad('Unsupported language.'); if (!texts.length || texts.length > 40 || texts.some(t => t.length > 2000)) bad('Too much text to translate at once.');
  try { return await translateMany(texts, to); } catch (e) { throw new HttpErr(502, 'Translation is not available right now.'); }
}, true);
R('GET', /^\/api\/gunamilan$/, c => {
  try { return gunaMilan({ rashi: c.q.get('bRashi'), nakshatra: c.q.get('bNak') }, { rashi: c.q.get('gRashi'), nakshatra: c.q.get('gNak') }); } catch (e) { bad(e.message); }
});

R('GET', /^\/api\/profiles$/, c => {
  const mine = c.me, holder = holderOf(c.user, c.ip); let rows = db.profiles.filter(p => (!mine || p.id !== mine.id) && !p.hidden && !(mine && blocked(mine.id, p.id)));
  if (planOf(holder) !== 'free') rows = rows.filter(p => !p.demo);   // paid plans see real members only
  if (mine && ['Man', 'Woman'].includes(mine.data.gender)) rows = rows.filter(p => p.data.gender !== mine.data.gender);
  const q = c.q, qs = (q.get('q') || '').toLowerCase();
  if (qs) rows = rows.filter(p => String(p.data.fullName || '').toLowerCase().includes(qs) || p.id.toLowerCase() === qs);
  const n = k => q.get(k) == null || q.get(k) === '' ? null : +q.get(k);
  const rng = (k0, k1, f) => { const lo = n(k0), hi = n(k1); if (lo != null) rows = rows.filter(p => f(p) != null && f(p) >= lo); if (hi != null) rows = rows.filter(p => f(p) != null && f(p) <= hi); };
  rng('minAge', 'maxAge', p => ageOf(p.data.dob)); rng('minHeight', 'maxHeight', p => p.data.height); rng('minIncome', 'maxIncome', p => p.data.income);
  for (const k of ['marital', 'religion', 'community', 'location', 'tongue', 'diet', 'smoking', 'drinking']) { const v = q.get(k); if (v) rows = rows.filter(p => String(p.data[k] || '').toLowerCase().includes(v.toLowerCase())); }
  const ed = q.getAll('education'); if (ed.length) rows = rows.filter(p => ed.includes(p.data.education));
  const oc = q.getAll('occupation'); if (oc.length) rows = rows.filter(p => oc.includes(p.data.occupation));
  const FK = ['minAge', 'maxAge', 'minHeight', 'maxHeight', 'minIncome', 'maxIncome', 'marital', 'education', 'occupation', 'religion', 'community', 'tongue', 'location', 'diet', 'smoking', 'drinking'];
  const hasF = FK.some(k => q.getAll(k).some(v => v !== '')), sig = [...q.entries()].filter(([k]) => !['sort', 'limit', 'offset'].includes(k)).map(e => e.join('=')).sort().join('&');
  const bust = (qs ? spend(holder, 's', sig) : null) || (hasF ? spend(holder, 'f', sig) : null);
  if (bust) { const l = WIN[planOf(holder)][1]; throw new HttpErr(429, 'You have used all ' + l + ' ' + (bust === 's' ? 'searches' : 'filter uses') + ' for now. Upgrade your plan for more.', { limit: bust, usage: usageObj(holder) }); }
  const sort = q.get('sort'); let cards = rows.map(p => card(p, mine));
  if (sort === 'match') cards.sort((a, b) => (b.match ?? -1) - (a.match ?? -1)); else if (sort === 'guna') cards.sort((a, b) => (b.guna ?? -1) - (a.guna ?? -1));
  else cards.sort((a, b) => (rowOf(b.id).created || 0) - (rowOf(a.id).created || 0));
  cards.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));   // Pro members first
  const lim = Math.min(100, +(q.get('limit') || 60)), off = +(q.get('offset') || 0);
  return { profiles: cards.slice(off, off + lim), hasProfile: !!mine, usage: usageObj(holder) };
});
R('GET', /^\/api\/profiles\/([A-Za-z0-9]+)$/, c => {
  const row = rowOf(c.m[1]); const mine = c.me;
  if (!row || (row.hidden && !(mine && mine.id === row.id)) || (mine && blocked(mine.id, row.id))) bad('Profile not found.', 404);
  if (mine && mine.id !== row.id) {
    const v = db.views.find(x => x.viewer === mine.id && x.target === row.id); if (v) v.ts = Date.now(); else db.views.push({ viewer: mine.id, target: row.id, ts: Date.now() }); save();
  }
  return detail(row, mine);
});
R('POST', /^\/api\/profiles\/([A-Za-z0-9]+)\/(interest|decline|shortlist|block|report)$/, c => {
  const mine = needProfile(c), id = c.m[1], act = c.m[2], row = rowOf(id); if (!row || id === mine.id) bad('Profile not found.', 404);
  if (act === 'interest') {
    if (blocked(mine.id, id)) bad('You cannot send interest to this profile.', 403);
    db.interests = db.interests.filter(x => !(x.from === mine.id && x.to === id)); db.interests.push({ from: mine.id, to: id, status: 'sent', ts: Date.now(), seen: false });
    save(); return { ok: true, mutual: isMutual(mine.id, id) };
  }
  if (act === 'decline') { const x = interestOf(id, mine.id); if (x) { x.status = 'declined'; save(); } return { ok: true }; }
  if (act === 'shortlist') {
    db.saved = db.saved.filter(s => !(s.by === mine.id && s.target === id)); if (c.body.on) db.saved.push({ by: mine.id, target: id, ts: Date.now() }); save(); return { ok: true };
  }
  if (act === 'block') {
    db.blocks = db.blocks.filter(s => !(s.by === mine.id && s.target === id)); if (c.body.on !== false) db.blocks.push({ by: mine.id, target: id, ts: Date.now() }); save(); return { ok: true };
  }
  db.reports.push({ by: mine.id, target: id, reason: String(c.body.reason || '').slice(0, 500), ts: Date.now() }); save(); return { ok: true };
}, true);
R('GET', /^\/api\/interests$/, c => {
  const mine = c.me; if (!mine) return { sent: [], received: [], mutual: [] };
  const out = db.interests.filter(x => x.from === mine.id), inc = db.interests.filter(x => x.to === mine.id && x.status === 'sent');
  const mutIds = out.filter(x => x.status === 'sent' && inc.some(y => y.from === x.to)).map(x => x.to);
  const by = (ids, f) => ids.map(rowOf).filter(r => r && !r.hidden && !blocked(mine.id, r.id)).map(r => ({ ...card(r, mine), ...(f ? f(r.id) : {}) }));
  return { mutual: by(mutIds), received: by(inc.filter(x => !mutIds.includes(x.from)).map(x => x.from)),
    sent: by(out.filter(x => !mutIds.includes(x.to)).map(x => x.to), id => ({ declined: interestOf(mine.id, id).status === 'declined' })) };
});
R('GET', /^\/api\/shortlist$/, c => ({ profiles: c.me ? db.saved.filter(s => s.by === c.me.id).map(s => rowOf(s.target)).filter(r => r && !r.hidden).map(r => card(r, c.me)) : [] }));
R('GET', /^\/api\/views$/, c => {
  if (!c.me) return { profiles: [] }; const since = Date.now() - 30 * 864e5;
  return { profiles: db.views.filter(v => v.target === c.me.id && v.ts > since && !blocked(c.me.id, v.viewer)).sort((a, b) => b.ts - a.ts).map(v => { const r = rowOf(v.viewer); return r ? { ...card(r, c.me), viewedAt: v.ts } : null; }).filter(Boolean) };
});
R('GET', /^\/api\/blocked$/, c => ({ profiles: c.me ? db.blocks.filter(b => b.by === c.me.id).map(b => rowOf(b.target)).filter(Boolean).map(r => card(r, c.me)) : [] }));
R('GET', /^\/api\/chats\/([A-Za-z0-9]+)$/, c => {
  const mine = needProfile(c), peer = rowOf(c.m[1]); if (!peer) bad('Profile not found.', 404);
  if (blocked(mine.id, peer.id) || !isMutual(mine.id, peer.id)) bad('You can message each other after both of you express interest.', 403);
  const after = +(c.q.get('after') || 0), all = db.messages.filter(x => (x.from === mine.id && x.to === peer.id) || (x.from === peer.id && x.to === mine.id));
  let ch = false; all.forEach(x => { if (x.to === mine.id && !x.read) { x.read = true; ch = true; } }); if (ch) save();
  return { peer: { id: peer.id, name: peer.data.fullName }, messages: all.filter(x => x.id > after).map(x => ({ id: x.id, mine: x.from === mine.id, text: x.text, ts: x.ts })) };
}, true);
R('POST', /^\/api\/chats\/([A-Za-z0-9]+)$/, c => {
  const mine = needProfile(c), peer = rowOf(c.m[1]); if (!peer) bad('Profile not found.', 404);
  if (blocked(mine.id, peer.id) || !isMutual(mine.id, peer.id)) bad('You can message each other after both of you express interest.', 403);
  const text = String(c.body.text || '').trim().slice(0, 2000); if (!text) bad('Write a message first.');
  limit(c.ip, 'msg' + mine.id, 40, 6e4);
  const id = db.nextMsg++; db.messages.push({ id, from: mine.id, to: peer.id, text, ts: Date.now(), read: false }); save(); return { id };
}, true);

/* ---------- http server ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function readBody(req) {
  return new Promise((res, rej) => {
    const chunks = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > 12e6) { rej(new HttpErr(413, 'Upload is too large.')); req.destroy(); } else chunks.push(d); });
    req.on('end', () => { try { res(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { rej(new HttpErr(400, 'Invalid request.')); } });
    req.on('error', rej);
  });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
  if (CORS) { res.setHeader('Access-Control-Allow-Origin', CORS); res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type'); res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS'); }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    if (url.pathname.startsWith('/api/')) {
      const route = routes.map(r => ({ r, m: r.method === req.method ? r.re.exec(url.pathname) : null })).find(x => x.m);
      if (!route) { if (routes.some(r => r.re.test(url.pathname))) bad('Method not allowed.', 405); bad('Not found.', 404); }
      const hdr = req.headers.authorization || '', pl = hdr.startsWith('Bearer ') ? verifyTok(hdr.slice(7)) : null, user = pl ? db.users.find(u => u.id === pl.uid) : null;
      if (route.r.auth && !user) bad('Please sign in.', 401);
      const me = user ? db.profiles.find(p => p.userId === user.id) || null : null;
      if (me && Date.now() - (me.lastSeen || 0) > 6e4) { me.lastSeen = Date.now(); save(); }
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req);
      const out = await route.r.fn({ req, ip, q: url.searchParams, body, user, me, m: route.m });
      return json(res, out);
    }
    const sp = /^\/p\/([A-Za-z0-9]+)$/.exec(url.pathname);
    if (sp) {
      const row = rowOf(sp[1]), d = row && !row.hidden ? row.data : null, first = d ? String(d.fullName || '').split(' ')[0] : 'Bari Marriage';
      const desc = d ? [ageOf(d.dob) && ageOf(d.dob) + ' years', d.location].filter(Boolean).join(' · ') : 'A calm place to find a life partner.';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><meta charset="utf-8"><title>' + esc(first) + ' on Bari Marriage</title><meta property="og:title" content="' + esc(first) + ' on Bari Marriage"><meta property="og:description" content="' + esc(desc) + '"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=/"><p>Opening Bari Marriage… <a href="/">Continue</a></p>');
    }
    let f = path.normalize(path.join(PUB, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUB, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': f.endsWith('.html') ? 'no-cache' : 'public, max-age=3600' });
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    if (e instanceof HttpErr) return json(res, { error: e.message, ...e.extra }, e.st);
    console.error(e); json(res, { error: 'Something went wrong on the server.' }, 500);
  }
});
function json(res, obj, st) { const b = JSON.stringify(obj); res.writeHead(st || 200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(b); }
if (require.main === module) server.listen(PORT, () => console.log('Bari Marriage server running on http://localhost:' + PORT));
module.exports = server;
