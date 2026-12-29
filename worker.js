// iptv.4xs.dev — static player + optional private area.
//   /            public player (assets), streams go straight from broadcasters to the viewer
//   /csfd.json   ČSFD ratings for the public player and epg.4xs.dev; only while the CSFD_PUBLIC var is "1"
//   /me/         private player: channel list from KV + HLS relay. Two ways in:
//                  · owner: the ME_KEY secret cookie (open /me?key=<ME_KEY> once)
//                  · invited people: a passkey (Face ID / Touch ID) set up from a one-device invite link
//   /me/invite   admins: create / revoke invite links (one device, 7 days) and remove invited people.
//                Behind Cloudflare Access (email code); the Worker also verifies the Access token (ACCESS_* vars).
// Secrets / bindings (not in the repo): ME_KEY (secret), PRIVATE (KV namespace with "channels.js" and "csfd.json"),
// optional MEMBER_DAILY (var, relay requests per invited person per day, default 30000).
// IPTV_DAILY (var, default 50000): relay budget for everyone together — the sum of the per-person counters, owner included — so the account's 100k
// Worker requests/day still cover the other Workers (their busiest day in Dec 2026: ~44k).
// Usage box on /me/invite: CF_API_TOKEN (secret, "Account Analytics: Read") + CF_ACCOUNT_ID (var).
// Friends' local-app usage there: WATCH_KEY (secret = the Mac's .watch-key): npx wrangler secret put WATCH_KEY < .watch-key
import { handleAuth, readSession, createInvite, overCap, usedToday, listAll, revokeInvite, removeUser, userExists } from './auth.js';
import { loginPage, invitePage } from './pages.js';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const COOKIE = 'iptv_me';

export default {
  // Cron (wrangler.jsonc "triggers"): starts the GitHub EPG build — GitHub's own schedule often skips runs.
  // Needs the GH_TOKEN secret (fine-grained token, this repo only, Actions: read and write).
  async scheduled(ev, env, ctx) {
    if (!env.GH_TOKEN) return console.log('[epg] GH_TOKEN not set');
    ctx.waitUntil(fetch('https://api.github.com/repos/kotyzap/4XS-IPTV-Player/actions/workflows/epg.yml/dispatches', {
      method: 'POST', body: JSON.stringify({ ref: 'main' }),
      headers: { Authorization: 'Bearer ' + env.GH_TOKEN.trim(), Accept: 'application/vnd.github+json', 'User-Agent': 'iptv-4xs-worker' },
    }).then(async r => console.log('[epg] dispatch ' + r.status + (r.ok ? '' : ' ' + await r.text()))));
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const isOwner = () => {
      const c = (req.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
      return !!env.ME_KEY && !!c && c.slice(COOKIE.length + 1) === env.ME_KEY;
    };
    // Logged in on this browser → the root address opens your private channel list.
    if (url.pathname === '/' && (isOwner() || await readSession(env, req))) return new Response(null, { status: 302, headers: { Location: '/me/' + url.search, 'Cache-Control': 'no-store' } });   // keeps ?mark-local / ?web
    if (url.pathname === '/csfd.json') return publicCsfd(env);
    if (url.pathname !== '/me' && !url.pathname.startsWith('/me/')) return env.ASSETS.fetch(req);

    // ── owner auth: ?key=… once → cookie for a year ──
    const key = url.searchParams.get('key');
    if (key) {
      if (!env.ME_KEY || key !== env.ME_KEY) return deny();
      return new Response(null, { status: 302, headers: {
        Location: '/me/', 'Set-Cookie': cookieFor(env) } });
    }
    if (url.pathname.startsWith('/me/auth/')) return handleAuth(req, env, url.pathname);
    if (url.pathname === '/me/invite') {
      const admin = await accessEmail(req, env);
      if (!admin && !isOwner()) return deny();
      let link = null, label = '';
      if (req.method === 'POST') {
        const f = await req.formData(), act = f.get('act');
        if (act === 'revoke') await revokeInvite(env, String(f.get('code')));
        else if (act === 'remove') await removeUser(env, String(f.get('user')));
        else { label = String(f.get('label') || ''); link = await createInvite(env, url.origin, label); }
      }
      const watching = await env.PRIVATE.get('watch:' + new Date().toISOString().slice(0, 10), { type: 'json' }) || { who: {}, ch: {} };
      const pend = hbAgg.get(new Date().toISOString().slice(0, 10));   // this isolate's not-yet-saved minutes
      watching.dev ??= {}; watching.hr ??= {}; if (pend) { for (const f of ['who', 'ch', 'dev']) for (const [k, v] of Object.entries(pend[f] || {})) watching[f][k] = (watching[f][k] || 0) + v;
        for (const [h, o] of Object.entries(pend.hr || {})) { const t = watching.hr[h] ??= {}; for (const [k, v] of Object.entries(o)) t[k] = (t[k] || 0) + v; } }
      const usage = await usageToday(env);
      return new Response(invitePage(link, label, { ...await listAll(env), watching, cap: +env.MEMBER_DAILY || 30000, usage, days: await statsDays(env, watching, usage),
        budget: { used: await usedToday(env), max: +env.IPTV_DAILY || 50000 } }), { headers: { ...priv('text/html; charset=utf-8'), 'X-Admin-Via': admin ? 'access' : 'owner' } });
    }

    const owner = isOwner();
    let member = owner ? null : await readSession(env, req);
    if (member && !(await userExists(env, member.sub))) member = null;   // removed on the invite page
    if (!owner && !member) {
      // the login / invite page instead of a bare 403
      if (url.pathname === '/me' || url.pathname === '/me/') return new Response(loginPage, { headers: priv('text/html; charset=utf-8') });
      return deny();
    }

    if (url.pathname === '/me') return Response.redirect(url.origin + '/me/', 302);
    if (url.pathname === '/me/') {
      const page = await (await env.ASSETS.fetch(new Request(url.origin + '/'))).text();
      const html = page.replace('<script src="channels.example.js"></script>',
        '<script>window.PROXY_BASE = "/me/proxy?url=";</script>\n<script src="channels.example.js"></script>');
      const h = priv('text/html; charset=utf-8');
      // re-issue the owner cookie for the whole site (older logins were scoped to /me only)
      if (owner) h['Set-Cookie'] = cookieFor(env);
      return new Response(html, { headers: h });
    }
    if (url.pathname === '/me/channels.js') {
      const js = await env.PRIVATE.get('channels.js');
      return new Response(js || '', { headers: priv('text/javascript; charset=utf-8') });
    }
    if (url.pathname === '/me/channels.example.js') return env.ASSETS.fetch(new Request(url.origin + '/channels.example.js'));
    // ČSFD ratings: the owner's computer uploads its csfd.json (server.js), everyone let into /me/ reads it. The public part of it: publicCsfd().
    if (url.pathname === '/me/csfd') {
      if (req.method === 'POST') {
        if (!owner) return deny();
        const body = await req.text();
        try { const j = JSON.parse(body); if (body.length > 2e6 || !Array.isArray(j.tips) || !j.films) throw 0; } catch { return new Response('Bad request', { status: 400 }); }
        await env.PRIVATE.put('csfd.json', body);
        return new Response('ok', { headers: priv('text/plain') });
      }
      return new Response(await env.PRIVATE.get('csfd.json') || '{"tips":[],"films":{}}', { headers: priv('application/json') });
    }
    if (url.pathname === '/me/hb' && req.method === 'POST') return heartbeat(req, env, ctx, owner ? 'Pavel' : (member.label || 'Guest'));
    if (url.pathname === '/me/proxy') {
      // everyone has a counter of their own (the owner too, without a cap); the budget is their sum
      const overOwn = await overCap(env, ctx, owner ? 'owner' : member.sub, owner ? Infinity : +env.MEMBER_DAILY || 30000);
      if (await usedToday(env) > (+env.IPTV_DAILY || 50000))
        return new Response('IPTV daily budget used up — back after 01:00 Prague time', { status: 429, headers: { 'Cache-Control': 'no-store' } });
      if (overOwn)
        return new Response('Daily limit reached — back after 01:00 Prague time', { status: 429, headers: { 'Cache-Control': 'no-store' } });
      return relay(req, url, env);
    }
    return new Response('Not found', { status: 404 });
  },
};

// Public ČSFD ratings: only programmes from the last 12 h on that have a rating, without ČSFD's descriptions.
// To turn it off: CSFD_PUBLIC in wrangler.jsonc to "0" and deploy — both public sites then show TMDB again.
async function publicCsfd(env) {
  const h = { 'Access-Control-Allow-Origin': '*', 'X-Robots-Tag': 'noindex' };
  if (env.CSFD_PUBLIC !== '1') return new Response('Not found', { status: 404, headers: { ...h, 'Cache-Control': 'no-store' } });
  const j = await env.PRIVATE.get('csfd.json', { type: 'json' }) || { tips: [], films: {} }, films = {}, from = Date.now() / 1000 - 12 * 3600;
  const tips = j.tips.filter(t => t.s > from && j.films[t.u]).map(({ s, t, y, c, g, u }) => { films[u] = { p: j.films[u].p }; return { s, t, y, c, g, u }; });
  return new Response(JSON.stringify({ tips, films }), { headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' } });
}

const cookieFor = env => `${COOKIE}=${env.ME_KEY}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
const deny = () => new Response('Private', { status: 403, headers: { 'X-Robots-Tag': 'noindex' } });
const priv = ct => ({ 'Content-Type': ct, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });

// Cloudflare Access token (Cf-Access-Jwt-Assertion): RS256 signature from the team's keys, this app's AUD,
// not expired, and the email on the ADMIN_EMAILS list. Returns the email or null.
let certs = null;
async function accessEmail(req, env) {
  const jwt = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt || !env.ACCESS_TEAM || !env.ACCESS_AUD) return null;
  try {
    const [h, p, sig] = jwt.split('.'), dec = s => JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
    const head = dec(h), pay = dec(p);
    if (!certs || Date.now() - certs.at > 3600e3) certs = { at: Date.now(), keys: (await (await fetch(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`)).json()).keys };
    const jwk = certs.keys.find(k => k.kid === head.kid); if (!jwk) { certs = null; return null; }
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const raw = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, raw, new TextEncoder().encode(h + '.' + p))) return null;
    const aud = [].concat(pay.aud || []);
    if (!aud.includes(env.ACCESS_AUD) || pay.iss !== `https://${env.ACCESS_TEAM}` || pay.exp * 1000 < Date.now()) return null;
    const email = String(pay.email || '').toLowerCase();
    return String(env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).includes(email) ? email : null;
  } catch { return null; }
}

// Today's account-wide use against the Workers Free plan's daily limits (reset 00:00 UTC), from the GraphQL
// Analytics API. Cached 5 min per isolate; analytics lag a few minutes. Returns null without the token.
// Watch minutes from the private player's once-a-minute heartbeat (who + channels on screen).
const hbAgg = new Map();
const devOf = ua => { ua = String(ua || '');   // device type from the User-Agent — no model: browsers don't send one
  const w = ua.match(/\b(Watch\d+,\d+)\b/); if (w || /Apple ?Watch|watchOS|\(Watch;/i.test(ua)) return w ? 'Apple Watch ' + w[1] : 'Apple Watch';
  if (/iPhone/.test(ua)) return 'iPhone'; if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows'; if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'; if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux'; return /AppleCoreMedia/.test(ua) ? 'Apple device' : 'Other'; };
async function heartbeat(req, env, ctx, who) {
  const geo = { cc: req.cf?.country, city: req.cf?.city };
  let ch = []; try { ch = (await req.json()).ch; } catch {}
  ch = (Array.isArray(ch) ? ch : []).slice(0, 18).map(s => String(s).slice(0, 60));
  const day = new Date().toISOString().slice(0, 10);
  let a = hbAgg.get(day); if (!a) { a = { who: {}, ch: {}, dev: {}, hr: {}, geo: {}, at: Date.now() }; hbAgg.set(day, a); }
  if (geo.cc) a.geo[who] = geo;
  if (ch.length) { const d = devOf(req.headers.get('user-agent')); a.dev[d] = (a.dev[d] || 0) + 1; const hh = (a.hr[new Date().toISOString().slice(11, 13)] ??= {}); hh[d] = (hh[d] || 0) + 1; a.who[who] = (a.who[who] || 0) + 1; for (const c of ch) a.ch[c] = (a.ch[c] || 0) + 1; }
  if (Date.now() - a.at > 600e3) {
    const add = { who: a.who, ch: a.ch, dev: a.dev, hr: a.hr, geo: a.geo }; a.who = {}; a.ch = {}; a.dev = {}; a.hr = {}; a.geo = {}; a.at = Date.now();
    ctx.waitUntil((async () => {
      const k = 'watch:' + day, cur = await env.PRIVATE.get(k, { type: 'json' }) || { who: {}, ch: {} }; cur.dev ??= {}; cur.hr ??= {};
      for (const [h, o] of Object.entries(add.hr || {})) { const t = cur.hr[h] ??= {}; for (const [k, v] of Object.entries(o)) t[k] = (t[k] || 0) + v; }
      for (const f of ['who', 'ch', 'dev']) for (const [n, v] of Object.entries(add[f])) cur[f][n] = (cur[f][n] || 0) + v;
      cur.geo = { ...cur.geo, ...add.geo };
      await env.PRIVATE.put(k, JSON.stringify(cur));   // kept for the season's stats (one small key a day)
    })());
  }
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

// Every day so far for the invite page's Today / 7 days / 30 days / All time: minutes per person, channel and device
// (private player from KV "watch:<day>", local apps + Apple Watch from the Mac's /history) and Worker requests
// ("cf:<day>", saved from the analytics once a day is over — they only go back a week). Past days are cached per isolate.
const dayCache = new Map();
async function statsDays(env, watchingToday, usage) {
  const today = new Date().toISOString().slice(0, 10), days = {};
  const day = d => days[d] ??= { who: {}, ch: {}, dev: {}, hr: {}, web: {} };
  const addHr = (D, hr) => { for (const [h, o] of Object.entries(hr || {})) { const t = D.hr[h] ??= {}; for (const [k, v] of Object.entries(o || {})) add(t, k, v); } };
  const add = (o, k, v) => { if (v > 0) o[k] = (o[k] || 0) + v; };
  const keys = async prefix => { const out = []; let cursor; do { const r = await env.PRIVATE.list({ prefix, cursor }); out.push(...r.keys.map(k => k.name)); cursor = r.list_complete ? null : r.cursor; } while (cursor); return out; };
  const get = async k => { if (k.slice(-10) !== today && dayCache.has(k)) return dayCache.get(k); const v = await env.PRIVATE.get(k, { type: 'json' }); if (k.slice(-10) !== today) dayCache.set(k, v); return v; };
  try {
    for (const k of await keys('watch:')) {
      const d = k.slice(6), w = d === today ? watchingToday : await get(k); if (!w) continue;
      const D = day(d); for (const [n, m] of Object.entries(w.who || {})) { add(D.who, n, m); D.web[n] = 1; }
      for (const [c, m] of Object.entries(w.ch || {})) add(D.ch, c, m); for (const [x, m] of Object.entries(w.dev || {})) add(D.dev, x, m); addHr(D, w.hr);
    }
    // Worker requests: past days from the analytics (7 days) saved once; older ones from KV
    for (const [d, v] of usage?.history || []) { day(d).cf = v; if (!dayCache.has('cf:' + d)) { dayCache.set('cf:' + d, v); if (!(await env.PRIVATE.get('cf:' + d))) await env.PRIVATE.put('cf:' + d, JSON.stringify(v)); } }
    for (const k of await keys('cf:')) { const d = k.slice(3); if (!days[d]?.cf) { const v = await get(k); if (v) day(d).cf = v; } }
    if (usage && !usage.error) day(today).cf = { iptv: usage.iptv, other: usage.requests - usage.iptv };
  } catch {}
  try {
    const h = env.WATCH_KEY && await fetch(`https://watch.4xs.dev/${env.WATCH_KEY.trim()}/history`, { signal: AbortSignal.timeout(3000) }).then(r => r.ok ? r.json() : null).catch(() => null);
    for (const [d, u] of Object.entries(h?.days || {})) {
      const D = day(d);
      for (const [n, v] of Object.entries(u.local || {})) { add(D.who, n, v.m); for (const [c, m] of Object.entries(v.ch || {})) add(D.ch, c, m); for (const [x, m] of Object.entries(v.dev || {})) add(D.dev, x, m); addHr(D, v.hr); }
      add(D.dev, 'Apple Watch', u.watch); addHr(D, Object.fromEntries(Object.entries(u.watchHr || {}).map(([h, m]) => [h, { 'Apple Watch': m }])));
    }
  } catch {}
  return { today, days };
}

let usageCache = null;
async function usageToday(env) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID) return null;
  if (usageCache && Date.now() - usageCache.at < 300e3) return usageCache.data;
  const now = new Date(), day = now.toISOString().slice(0, 10);
  const query = `query($a:String!,$s:Time!,$e:Time!,$d:Date!){viewer{accounts(filter:{accountTag:$a}){
    w:workersInvocationsAdaptive(limit:200,filter:{datetime_geq:$s,datetime_leq:$e}){sum{requests}dimensions{scriptName}}
    kv:kvOperationsAdaptiveGroups(limit:50,filter:{date_geq:$d,date_leq:$d}){sum{requests}dimensions{actionType}}
    h:workersInvocationsAdaptive(limit:2000,filter:{date_geq:$w,date_lt:$d}){sum{requests}dimensions{date scriptName}}}}}`;
  try {
    const r = await (await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST',
      headers: { Authorization: 'Bearer ' + env.CF_API_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { a: env.CF_ACCOUNT_ID, s: day + 'T00:00:00Z', e: now.toISOString(), d: day,
        w: new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10) } }) })).json();
    const acc = r.data?.viewer?.accounts?.[0];
    if (!acc) return { error: r.errors?.[0]?.message || 'no data' };
    const scripts = {}; for (const g of acc.w) scripts[g.dimensions.scriptName] = (scripts[g.dimensions.scriptName] || 0) + g.sum.requests;
    const kv = {}; for (const g of acc.kv) kv[g.dimensions.actionType] = (kv[g.dimensions.actionType] || 0) + g.sum.requests;
    const days = {};   // past 7 full days: IPTV vs everything else
    for (const g of acc.h || []) { const d = days[g.dimensions.date] ??= { iptv: 0, other: 0 }; d[g.dimensions.scriptName === 'iptv-4xs' ? 'iptv' : 'other'] += g.sum.requests; }
    const free = !env.WATCH_KEY ? null : await fetch(`https://watch.4xs.dev/${env.WATCH_KEY.trim()}/usage`, { signal: AbortSignal.timeout(3000) }).then(r => r.ok ? r.json() : null).catch(() => null);
    const data = { free, history: Object.entries(days).sort(), requests: Object.values(scripts).reduce((a, b) => a + b, 0), iptv: scripts['iptv-4xs'] || 0,
      top: Object.entries(scripts).sort((a, b) => b[1] - a[1]).slice(0, 4), kv, at: now.toISOString() };
    usageCache = { at: Date.now(), data };
    return data;
  } catch (e) { return { error: String(e.message || e) }; }
}

async function relay(req, url, env) {
  let target;
  try { target = new URL(url.searchParams.get('url')); } catch { return new Response('Bad url', { status: 400 }); }
  if (!/^https?:$/.test(target.protocol)) return new Response('Bad url', { status: 400 });
  const h = { 'User-Agent': UA };
  const range = req.headers.get('Range'); if (range) h.Range = range;
  // Workers may not fetch bare IP addresses (error 1003) — reach them through sslip.io, which maps
  // 88-212-15-50.sslip.io → 88.212.15.50.
  const via = new URL(target.href);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(via.hostname)) via.hostname = via.hostname.replace(/\./g, '-') + '.sslip.io';
  const up = await fetch(via.href, { headers: h, redirect: 'follow' });
  const ct = (up.headers.get('Content-Type') || '').toLowerCase();
  const isList = /\.(m3u8|m3u8s|m3u)$/i.test(target.pathname) || ct.includes('mpegurl');
  if (isList && up.ok) {
    const base = target.href, wrap = u => '/me/proxy?url=' + encodeURIComponent(new URL(u, base).href);
    const body = (await up.text()).split('\n').map(line => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (m, u) => `URI="${wrap(u)}"`);
      return wrap(t);
    }).join('\n');
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' } });
  }
  const out = new Headers();
  for (const k of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges']) { const v = up.headers.get(k); if (v) out.set(k, v); }
  out.set('Cache-Control', 'no-store');
  return new Response(up.body, { status: up.status, headers: out });
}
