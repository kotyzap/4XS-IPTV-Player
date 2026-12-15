// iptv.4xs.dev — static player + optional private area.
//   /            public player (assets), streams go straight from broadcasters to the viewer
//   /me/         private player: channel list from KV + HLS relay, unlocked by a secret key cookie
// Secrets / bindings (not in the repo): ME_KEY (secret), PRIVATE (KV namespace with "channels.js").
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const COOKIE = 'iptv_me';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const authed = () => {
      const c = (req.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
      return !!env.ME_KEY && !!c && c.slice(COOKIE.length + 1) === env.ME_KEY;
    };
    // Logged in on this browser → the root address opens your private channel list.
    if (url.pathname === '/' && authed()) return new Response(null, { status: 302, headers: { Location: '/me/', 'Cache-Control': 'no-store' } });
    if (url.pathname !== '/me' && !url.pathname.startsWith('/me/')) return env.ASSETS.fetch(req);

    // ── auth: ?key=… once → cookie for a year ──
    const key = url.searchParams.get('key');
    if (key) {
      if (!env.ME_KEY || key !== env.ME_KEY) return deny();
      return new Response(null, { status: 302, headers: {
        Location: '/me/', 'Set-Cookie': cookieFor(env) } });
    }
    if (!authed()) return deny();

    if (url.pathname === '/me') return Response.redirect(url.origin + '/me/', 302);
    if (url.pathname === '/me/') {
      const page = await (await env.ASSETS.fetch(new Request(url.origin + '/'))).text();
      const html = page.replace('<script src="channels.example.js"></script>',
        '<script>window.PROXY_BASE = "/me/proxy?url=";</script>\n<script src="channels.example.js"></script>');
      // re-issue the cookie for the whole site (older logins were scoped to /me only)
      return new Response(html, { headers: { ...priv('text/html; charset=utf-8'), 'Set-Cookie': cookieFor(env) } });
    }
    if (url.pathname === '/me/channels.js') {
      const js = await env.PRIVATE.get('channels.js');
      return new Response(js || '', { headers: priv('text/javascript; charset=utf-8') });
    }
    if (url.pathname === '/me/channels.example.js') return env.ASSETS.fetch(new Request(url.origin + '/channels.example.js'));
    if (url.pathname === '/me/proxy') return relay(req, url, env);
    return new Response('Not found', { status: 404 });
  },
};

const cookieFor = env => `${COOKIE}=${env.ME_KEY}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
const deny = () => new Response('Private', { status: 403, headers: { 'X-Robots-Tag': 'noindex' } });
const priv = ct => ({ 'Content-Type': ct, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });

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
