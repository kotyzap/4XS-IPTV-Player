/* Passkey login for invited people (WebAuthn / Face ID / Touch ID).
   Adapted from rumdoctor-site/src/auth.js. The owner keeps the ME_KEY cookie and is
   the only one who can create invites; an invite is good for one passkey on one device
   and expires after 7 days. Everything lives in the PRIVATE KV namespace:
     session_secret · chal:<c> · invite:<code> · cred:<id> · user:<id> · use:<id>:<day>
   Log every invited device out at once: delete the "session_secret" key. */

const SESSION_DAYS = 90;
const CHALLENGE_TTL = 900;
const COOKIE = 'iptv_session';

const b64uToBytes = s => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const bytesToB64u = bytes => {
  let bin = ''; const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const randomB64u = (n = 32) => bytesToB64u(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const bytesEqual = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const rpIdFor = u => new URL(u).hostname;

/* ---------- session cookie: payload.hmac — key cached per isolate (the relay checks it on every request) ---------- */
let keyCache = null;
async function sessionKey(env) {
  if (keyCache && Date.now() - keyCache.at < 300000) return keyCache.key;
  let secret = await env.PRIVATE.get('session_secret');
  if (!secret) { secret = randomB64u(32); await env.PRIVATE.put('session_secret', secret); }
  const key = await crypto.subtle.importKey('raw', b64uToBytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  keyCache = { key, at: Date.now() };
  return key;
}
async function signSession(env, payload) {
  const body = bytesToB64u(new TextEncoder().encode(JSON.stringify(payload)));
  const mac = await crypto.subtle.sign('HMAC', await sessionKey(env), new TextEncoder().encode(body));
  return body + '.' + bytesToB64u(mac);
}
export async function readSession(env, request) {
  const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  const [body, mac] = decodeURIComponent(m[1]).split('.');
  if (!body || !mac) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await sessionKey(env), b64uToBytes(mac), new TextEncoder().encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(b64uToBytes(body)));
    return p.exp && p.exp > Date.now() / 1000 ? p : null;
  } catch { return null; }
}
async function sessionResponse(env, userId, label) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const token = await signSession(env, { sub: userId, label, exp });
  return json({ ok: true, label }, 200, {
    'set-cookie': `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}` });
}

/* ---------- registration: only with a live invite ---------- */
async function registerOptions(request, env) {
  const { code, label } = await request.json().catch(() => ({}));
  const invite = code && await env.PRIVATE.get('invite:' + code, { type: 'json' });
  if (!invite) return json({ error: 'forbidden', message: 'This invite link is used up or expired — ask Pavel for a new one.' }, 403);
  const userId = randomB64u(16), challenge = randomB64u(32);
  await env.PRIVATE.put('chal:' + challenge, JSON.stringify({ kind: 'reg', userId, code, label: label || invite.label || '' }), { expirationTtl: CHALLENGE_TTL });
  const name = label || invite.label || 'IPTV';
  return json({
    challenge,
    rp: { id: rpIdFor(request.url), name: '4XS IPTV' },
    user: { id: userId, name, displayName: name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    timeout: 120000, attestation: 'none',
  });
}
async function registerVerify(request, env) {
  const { challenge, credentialId, publicKey, alg, clientDataJSON } = await request.json().catch(() => ({}));
  if (!challenge || !credentialId || !publicKey) return json({ error: 'bad_request' }, 400);
  const pending = await env.PRIVATE.get('chal:' + challenge, { type: 'json' });
  if (!pending || pending.kind !== 'reg') return json({ error: 'challenge', message: 'That took too long — try again.' }, 400);
  try {
    const cd = JSON.parse(new TextDecoder().decode(b64uToBytes(clientDataJSON)));
    if (cd.type !== 'webauthn.create' || cd.challenge !== challenge) return json({ error: 'challenge' }, 400);
    if (new URL(cd.origin).hostname !== rpIdFor(request.url)) return json({ error: 'origin' }, 400);
  } catch { return json({ error: 'bad_request' }, 400); }
  // the invite must still be live at the moment it is spent
  if (!await env.PRIVATE.get('invite:' + pending.code)) return json({ error: 'forbidden', message: 'This invite link is used up or expired.' }, 403);
  await env.PRIVATE.delete('chal:' + challenge);
  await env.PRIVATE.delete('invite:' + pending.code);   // one invite = one passkey
  const label = String(pending.label || 'Guest').slice(0, 40);
  await env.PRIVATE.put('cred:' + credentialId, JSON.stringify({ userId: pending.userId, publicKey, alg: alg === -257 ? -257 : -7, label, created: new Date().toISOString().slice(0, 10) }));
  await env.PRIVATE.put('user:' + pending.userId, JSON.stringify({ label }));
  return sessionResponse(env, pending.userId, label);
}

/* ---------- login ---------- */
async function loginOptions(request, env) {
  const challenge = randomB64u(32);
  await env.PRIVATE.put('chal:' + challenge, JSON.stringify({ kind: 'auth' }), { expirationTtl: CHALLENGE_TTL });
  return json({ challenge, rpId: rpIdFor(request.url), userVerification: 'required', timeout: 120000 });
}
const ALG = {
  '-7': { name: 'ECDSA', namedCurve: 'P-256', verify: { name: 'ECDSA', hash: 'SHA-256' } },
  '-257': { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', verify: { name: 'RSASSA-PKCS1-v1_5' } },
};
async function loginVerify(request, env) {
  const { challenge, credentialId, authenticatorData, clientDataJSON, signature } = await request.json().catch(() => ({}));
  if (!challenge || !credentialId || !authenticatorData || !clientDataJSON || !signature) return json({ error: 'bad_request' }, 400);
  const pending = await env.PRIVATE.get('chal:' + challenge, { type: 'json' });
  if (!pending || pending.kind !== 'auth') return json({ error: 'challenge', message: 'That took too long — try again.' }, 400);
  const cred = await env.PRIVATE.get('cred:' + credentialId, { type: 'json' });
  if (!cred) return json({ error: 'unknown_key', message: "This device isn't invited yet — ask Pavel for an invite link." }, 403);
  const rpId = rpIdFor(request.url);
  let cd; try { cd = JSON.parse(new TextDecoder().decode(b64uToBytes(clientDataJSON))); } catch { return json({ error: 'bad_request' }, 400); }
  if (cd.type !== 'webauthn.get' || cd.challenge !== challenge) return json({ error: 'challenge' }, 400);
  if (new URL(cd.origin).hostname !== rpId) return json({ error: 'origin' }, 400);
  const authData = b64uToBytes(authenticatorData);
  if (authData.length < 37) return json({ error: 'bad_request' }, 400);
  if (!bytesEqual(authData.slice(0, 32), await sha256(new TextEncoder().encode(rpId)))) return json({ error: 'rpid' }, 400);
  if (!(authData[32] & 0x01)) return json({ error: 'presence' }, 400);
  if (!(authData[32] & 0x04)) return json({ error: 'verification', message: 'Face ID or Touch ID is required.' }, 403);
  const spec = ALG[String(cred.alg)] || ALG['-7'];
  let ok = false;
  try {
    const key = await crypto.subtle.importKey('spki', b64uToBytes(cred.publicKey), spec, false, ['verify']);
    const signed = new Uint8Array(authData.length + 32);
    signed.set(authData, 0); signed.set(await sha256(b64uToBytes(clientDataJSON)), authData.length);
    let sig = b64uToBytes(signature); if (spec.name === 'ECDSA') sig = derToRaw(sig);
    ok = await crypto.subtle.verify(spec.verify, key, sig, signed);
  } catch { ok = false; }
  if (!ok) return json({ error: 'signature', message: "That passkey didn't check out." }, 403);
  await env.PRIVATE.delete('chal:' + challenge);
  const counter = (authData[33] << 24) | (authData[34] << 16) | (authData[35] << 8) | authData[36];
  if (counter > 0 && cred.counter && counter <= cred.counter) return json({ error: 'replay' }, 403);
  if (counter > 0) await env.PRIVATE.put('cred:' + credentialId, JSON.stringify({ ...cred, counter }));
  return sessionResponse(env, cred.userId, cred.label);
}
function derToRaw(der) {
  if (der[0] !== 0x30) return der;
  let i = 2; if (der[1] & 0x80) i = 2 + (der[1] & 0x7f);
  const readInt = () => {
    if (der[i++] !== 0x02) throw new Error('bad DER');
    const len = der[i++]; let b = der.slice(i, i + len); i += len;
    while (b.length > 32 && b[0] === 0) b = b.slice(1);
    const out = new Uint8Array(32); out.set(b, 32 - b.length); return out;
  };
  const raw = new Uint8Array(64); raw.set(readInt(), 0); raw.set(readInt(), 32); return raw;
}

/* ---------- invites (owner only — the caller checks ME_KEY) ---------- */
export async function createInvite(env, origin, label) {
  const code = randomB64u(9);
  await env.PRIVATE.put('invite:' + code, JSON.stringify({ label: String(label || '').slice(0, 40) }), { expirationTtl: 7 * 86400 });
  return origin + '/me/?invite=' + code;
}

export async function handleAuth(request, env, path) {
  if (request.method !== 'POST') return json({ error: 'not_found' }, 404);
  if (path === '/me/auth/register/options') return registerOptions(request, env);
  if (path === '/me/auth/register/verify') return registerVerify(request, env);
  if (path === '/me/auth/login/options') return loginOptions(request, env);
  if (path === '/me/auth/login/verify') return loginVerify(request, env);
  return json({ error: 'not_found' }, 404);
}

/* ---------- owner management: list / revoke invites, remove people ---------- */
export async function listAll(env) {
  const day = new Date().toISOString().slice(0, 10);
  const inv = await env.PRIVATE.list({ prefix: 'invite:' });
  const invites = await Promise.all(inv.keys.map(async k => ({
    code: k.name.slice(7), expires: k.expiration ? new Date(k.expiration * 1000).toISOString().slice(0, 10) : '',
    label: ((await env.PRIVATE.get(k.name, { type: 'json' })) || {}).label || '' })));
  const creds = await env.PRIVATE.list({ prefix: 'cred:' });
  const people = new Map();
  for (const k of creds.keys) {
    const c = await env.PRIVATE.get(k.name, { type: 'json' }); if (!c) continue;
    const p = people.get(c.userId) || { userId: c.userId, label: c.label, created: c.created, devices: 0 };
    p.devices++; if (c.created < p.created) p.created = c.created; people.set(c.userId, p);
  }
  for (const p of people.values()) p.usedToday = +(await env.PRIVATE.get('use:' + p.userId + ':' + day)) || 0;
  return { invites, people: [...people.values()] };
}
export const revokeInvite = (env, code) => env.PRIVATE.delete('invite:' + code);
export async function removeUser(env, userId) {
  const creds = await env.PRIVATE.list({ prefix: 'cred:' });
  for (const k of creds.keys) { const c = await env.PRIVATE.get(k.name, { type: 'json' }); if (c && c.userId === userId) await env.PRIVATE.delete(k.name); }
  await env.PRIVATE.delete('user:' + userId);
  alive.delete(userId);
}
/* A removed person's cookie stops working: the relay checks the user still exists (cached 5 min per isolate). */
const alive = new Map();
export async function userExists(env, userId) {
  const a = alive.get(userId);
  if (a && Date.now() - a.at < 300000) return a.ok;
  const ok = !!(await env.PRIVATE.get('user:' + userId));
  alive.set(userId, { ok, at: Date.now() });
  return ok;
}

/* ---------- daily relay cap per invited person ----------
   Counted in memory and written to KV at most once a minute per isolate, so it stays far
   inside the free 1,000 KV writes a day. Approximate (a little over the cap is possible). */
const usage = new Map();
export async function overCap(env, ctx, userId, cap, every = 60000) {
  const k = 'use:' + userId + ':' + new Date().toISOString().slice(0, 10), now = Date.now();
  let u = usage.get(k);
  if (!u) { u = { base: +(await env.PRIVATE.get(k)) || 0, add: 0, at: now }; usage.set(k, u); }
  u.add++;
  if (now - u.at > every) {
    u.at = now;
    const total = (+(await env.PRIVATE.get(k)) || 0) + u.add;
    u.base = total; u.add = 0;
    ctx.waitUntil(env.PRIVATE.put(k, String(total), { expirationTtl: 2 * 86400 }).then(() => noteId(env, k.slice(-10), userId)));
  }
  return u.base + u.add > cap;
}

/* ---------- daily relay budget for everyone together ----------
   The sum of today's per-person counters above (the owner counts as "owner"). Who was counted today is kept in
   use:ids:<day> (re-checked at every save, so an id lost to a simultaneous write comes back within a minute).
   The sum is re-read from KV at most once a minute per isolate; what this isolate hasn't saved yet is added on top. */
async function noteId(env, day, id) {
  const k = 'use:ids:' + day, ids = await env.PRIVATE.get(k, { type: 'json' }) || [];
  if (!ids.includes(id)) await env.PRIVATE.put(k, JSON.stringify([...ids, id]), { expirationTtl: 2 * 86400 });
}
let sum = null;
export async function usedToday(env) {
  const day = new Date().toISOString().slice(0, 10), now = Date.now();
  if (!sum || sum.day !== day || now - sum.at > 60000) {
    sum = { day, at: now, n: sum && sum.day === day ? sum.n : 0 };   // set first: requests arriving meanwhile use the last sum instead of re-reading too
    const ids = await env.PRIVATE.get('use:ids:' + day, { type: 'json' }) || [];
    const vals = await Promise.all(ids.map(id => env.PRIVATE.get(`use:${id}:${day}`)));
    sum.n = vals.reduce((a, v) => a + (+v || 0), 0);
  }
  let unsaved = 0; for (const [k, u] of usage) if (k.endsWith(':' + day)) unsaved += u.add;
  return sum.n + unsaved;
}
