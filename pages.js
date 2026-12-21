// Small standalone pages served by the Worker: passkey login / invite acceptance, and the owner's invite maker.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const shell = (title, body, script = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title><style>
:root{--bg:#f6f7f9;--card:#fff;--text:#16181d;--muted:#5f6672;--line:#dfe3ea;--accent:#2f6df6}
html.dark{--bg:#0f1115;--card:#181b22;--text:#e8eaef;--muted:#9aa1ad;--line:#2a2f39;--accent:#6b9bff}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:16px/1.5 -apple-system,system-ui,sans-serif}
.card{width:min(420px,92vw);background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px}
h1{margin:0 0 6px;font-size:1.3rem}p{color:var(--muted);margin:0 0 18px}
button,.btn{display:block;width:100%;padding:13px;border:0;border-radius:10px;background:var(--accent);color:#fff;font:600 1rem/1.2 -apple-system,system-ui,sans-serif;cursor:pointer}
input{width:100%;padding:12px;margin:0 0 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--text);font:inherit}
.link{word-break:break-all;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);margin:0 0 12px;font:13px ui-monospace,monospace}
#msg{margin-top:14px;min-height:1.5em;color:var(--muted)}#msg.err{color:#d33}
#theme{position:fixed;top:14px;right:14px;width:auto;padding:8px 12px;background:var(--card);color:var(--text);border:1px solid var(--line)}
</style><script>try{if(localStorage.getItem('iptv-theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}</script></head>
<body><button id="theme" aria-label="Toggle theme">◐</button><div class="card">${body}</div>
<script>
document.getElementById('theme').onclick=()=>{const d=document.documentElement.classList.toggle('dark');try{localStorage.setItem('iptv-theme',d?'dark':'light')}catch(e){}};
${script}
</script></body></html>`;

export const loginPage = shell('4XS IPTV', `
<h1>📺 4XS IPTV</h1><p id="lead">Private — unlock with the passkey on this device.</p>
<button id="go">Unlock with Face ID</button><div id="msg"></div>`, `
const b2u=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const b=atob(s),a=new Uint8Array(b.length);for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a};
const u2b=buf=>{const a=new Uint8Array(buf);let s='';for(let i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'')};
const msg=(t,err)=>{const m=document.getElementById('msg');m.textContent=t;m.className=err?'err':''};
const post=async(u,b)=>{const r=await fetch(u,{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(b||{})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||"That didn't work.");return d};
const code=new URLSearchParams(location.search).get('invite');
const ok=()=>{location.replace('/me/')};
const fail=e=>msg(e.name==='NotAllowedError'?'Cancelled.':e.message,true);
if(!window.PublicKeyCredential){document.getElementById('go').disabled=true;msg('This browser does not support passkeys.',true)}
if(code){
  document.getElementById('lead').textContent="You've been invited. Set up Face ID / Touch ID on this device — the link works once.";
  document.getElementById('go').textContent='Set up this device';
  document.getElementById('go').onclick=async()=>{try{
    const label=prompt('Your name (so Pavel knows which device this is):')||'Guest';
    msg('Setting up…');
    const o=await post('/me/auth/register/options',{code,label});
    const c=await navigator.credentials.create({publicKey:{challenge:b2u(o.challenge),rp:o.rp,user:{id:b2u(o.user.id),name:o.user.name,displayName:o.user.displayName},pubKeyCredParams:o.pubKeyCredParams,authenticatorSelection:o.authenticatorSelection,attestation:o.attestation,timeout:o.timeout}});
    const pub=c.response.getPublicKey&&c.response.getPublicKey();if(!pub)throw new Error('This browser is too old to set up a passkey.');
    await post('/me/auth/register/verify',{challenge:o.challenge,credentialId:c.id,publicKey:u2b(pub),alg:c.response.getPublicKeyAlgorithm?c.response.getPublicKeyAlgorithm():-7,clientDataJSON:u2b(c.response.clientDataJSON)});
    ok()}catch(e){fail(e)}};
}else{
  document.getElementById('go').onclick=async()=>{try{
    msg('Waiting for Face ID…');
    const o=await post('/me/auth/login/options');
    const c=await navigator.credentials.get({publicKey:{challenge:b2u(o.challenge),rpId:o.rpId,userVerification:'required',timeout:o.timeout}});
    await post('/me/auth/login/verify',{challenge:o.challenge,credentialId:c.id,authenticatorData:u2b(c.response.authenticatorData),clientDataJSON:u2b(c.response.clientDataJSON),signature:u2b(c.response.signature)});
    ok()}catch(e){fail(e)}};
}`);

// Cloudflare Workers Free plan, per day for the whole account (all Workers), reset 00:00 UTC = 01:00 Prague
const LIMITS = { requests: 100000, read: 100000, write: 1000, delete: 1000, list: 1000 };
const bar = (label, used, max, note = '', mark = 0) => { const pct = Math.min(100, used / max * 100);
  return `<div class="u"><div class="ul"><span>${label}</span><b>${used.toLocaleString('en')} / ${max.toLocaleString('en')}</b></div>
<div class="ub">${mark ? `<s style="left:${(mark / max * 100).toFixed(1)}%"></s>` : ''}<i style="width:${pct.toFixed(1)}%;background:${pct > 85 ? '#d33' : pct > 60 ? '#e8a317' : 'var(--accent,#5b5bf0)'}"></i></div>${note ? `<small>${note}</small>` : ''}</div>`; };
// Past days as stacked bars (IPTV on top of the other Workers) against the 100k line; Graph / Table switch, remembered.
const histGraph = h => {
  const W = 480, H = 170, top = 14, base = 140, bw = W / h.length, sc = v => (base - top) * v / 100000;
  const k = v => v >= 1000 ? Math.round(v / 1000) + 'k' : String(v);
  return `<svg class="hg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Requests per day">
<line x1="0" x2="${W}" y1="${top}" y2="${top}" class="lim"/><text x="${W - 2}" y="${top - 3}" text-anchor="end" class="lt">100k limit</text>
<line x1="0" x2="${W}" y1="${base}" y2="${base}" class="ax"/>` + h.map(([d, v], i) => {
    const x = i * bw + bw * .2, w = bw * .6, ho = sc(v.other), hi = sc(v.iptv);
    return `<g><title>${esc(d)}: IPTV ${v.iptv.toLocaleString('en')}, other ${v.other.toLocaleString('en')}</title>
<rect x="${x}" y="${base - ho}" width="${w}" height="${ho}" class="o"/><rect x="${x}" y="${base - ho - hi}" width="${w}" height="${hi}" class="i"/>
<text x="${x + w / 2}" y="${base - ho - hi - 4}" text-anchor="middle" class="vt">${k(v.iptv + v.other)}</text>
<text x="${x + w / 2}" y="${base + 16}" text-anchor="middle" class="dt">${esc(d.slice(5))}</text></g>`; }).join('') + `</svg>
<div class="lg"><span><i class="i"></i>IPTV</span><span><i class="o"></i>Other Workers</span></div>`;
};
const histTable = h => `<table class="hist"><tr><th>Day (UTC)</th><th>IPTV</th><th>Other Workers</th><th>Total</th></tr>${h.map(([d, v]) =>
  `<tr><td>${esc(d.slice(5))}</td><td>${v.iptv.toLocaleString('en')}</td><td>${v.other.toLocaleString('en')}</td><td>${(v.iptv + v.other).toLocaleString('en')}</td></tr>`).join('')}</table>`;
const history = h => `<div class="hv"><div class="sw"><button type="button" data-v="graph">Graph</button><button type="button" data-v="table">Table</button></div>
<div data-p="graph">${histGraph(h)}</div><div data-p="table" hidden>${histTable(h)}</div></div>
<script>(()=>{const r=document.currentScript.previousElementSibling,set=v=>{r.querySelectorAll('[data-p]').forEach(p=>p.hidden=p.dataset.p!==v);r.querySelectorAll('[data-v]').forEach(b=>b.classList.toggle('on',b.dataset.v===v));try{localStorage.setItem('iptv-hist',v)}catch(e){}};
r.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>set(b.dataset.v));let v='graph';try{v=localStorage.getItem('iptv-hist')||v}catch(e){}set(v)})()</script>`;
const usageBox = u => `<h2>Cloudflare today <small style="font-weight:400;color:var(--muted)">· free plan, resets 01:00 Prague</small></h2>` + (!u
  ? '<p>Not set up: add the <code>CF_API_TOKEN</code> secret (Account Analytics: Read).</p>'
  : u.error ? `<p>Stats unavailable: ${esc(u.error)}</p>`
  : bar('Worker requests (all Workers)', u.requests, LIMITS.requests,
      `IPTV ${u.iptv.toLocaleString('en')} · ` + u.top.filter(([n]) => n !== 'iptv-4xs').map(([n, v]) => `${esc(n)} ${v.toLocaleString('en')}`).join(' · '))
    + bar('KV reads', u.kv.read || 0, LIMITS.read)
    + bar('KV writes', u.kv.write || 0, LIMITS.write)
    + ((u.kv.delete || u.kv.list) ? bar('KV deletes', u.kv.delete || 0, LIMITS.delete) + bar('KV lists', u.kv.list || 0, LIMITS.list) : '')
    + `<small style="color:var(--muted)">As of ${esc(new Date(u.at).toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague', hour: '2-digit', minute: '2-digit' }))} · Cloudflare analytics lag a few minutes</small>`);

const freeBox = f => `<h2>Free today <small style="font-weight:400;color:var(--muted)">· local apps stream straight from the broadcasters, the watch via your Mac — not counted by Cloudflare</small></h2>` + (!f
  ? '<p>Your Mac (watch.4xs.dev) is not answering.</p>'
  : [...Object.entries(f.local || {}).map(([n, v]) => [n, typeof v === 'object' ? v : { requests: +v || 0 }]).sort((a, b) => b[1].requests - a[1].requests),
      ['⌚ Apple Watch (via your Mac)', { requests: f.watch || 0 }]].map(([n, v]) =>
      `<div class="row"><div><b>${esc(n)}</b>${(v.minutes || v.cc) ? `<small>${[where(v), v.minutes ? hm(v.minutes) + ' watched' : ''].filter(Boolean).join(' · ')}</small>` : ''}</div><b style="font-variant-numeric:tabular-nums">${(+v.requests || 0).toLocaleString('en')}</b></div>`).join('')
    + `<small style="color:var(--muted)">Local apps report every 10 min — add <code>"reportAs": "Name"</code> to their config.json.</small>`);
// Country (flag + name) and city, from Cloudflare's view of where the request came from (approximate, by IP).
const flag = cc => /^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map(c => 127397 + c.charCodeAt(0))) : '';
const cname = cc => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc); } catch { return cc; } };
const where = g => g?.cc && flag(g.cc) ? `${flag(g.cc)} ${esc(g.city ? g.city + ', ' : '')}${esc(cname(g.cc))}` : '';
const hm = m => m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
// Watching today: private player (Cloudflare) + local apps (free), minutes per person and per channel (tile-minutes).
const watchBox = (w, free) => {
  const who = Object.entries(w.who || {}).map(([n, m]) => [n, m, '', w.geo?.[n]]), ch = { ...(w.ch || {}) };
  for (const [n, v] of Object.entries(free?.local || {})) if (typeof v === 'object' && v.minutes) {
    who.push([n, v.minutes, 'local', v]); for (const [c, m] of Object.entries(v.ch || {})) ch[c] = (ch[c] || 0) + m;
  }
  who.sort((a, b) => b[1] - a[1]);
  const top = Object.entries(ch).sort((a, b) => b[1] - a[1]), max = top[0]?.[1] || 1, total = who.reduce((s, x) => s + x[1], 0);
  return `<h2>Watching today <small style="font-weight:400;color:var(--muted)">· ${hm(total)} in all, updated every ~10 min</small></h2>` + (!total ? '<p>Nothing watched yet today.</p>' :
    who.map(([n, m, k, g]) => `<div class="row"><div><b>${esc(n)}</b><small>${[k ? 'local app · free' : 'via Cloudflare', where(g)].filter(Boolean).join(' · ')}</small></div><b style="font-variant-numeric:tabular-nums">${hm(m)}</b></div>`).join('')
    + `<div class="tc">${top.map(([c, m], i) => `<div class="tr" data-i="${i}"><span class="tn">${i + 1}. ${esc(c)}</span><span class="tb"><i style="width:${(m / max * 100).toFixed(1)}%"></i></span><span class="tm">${hm(m)}</span></div>`).join('')}
<div class="pg"${top.length > 10 ? '' : ' hidden'}><button type="button" data-d="-1">‹</button><span></span><button type="button" data-d="1">›</button></div></div>
<script>(()=>{const r=document.currentScript.previousElementSibling,rows=[...r.querySelectorAll('.tr')],n=Math.ceil(rows.length/10);let p=0;
const show=()=>{rows.forEach((x,i)=>x.hidden=Math.floor(i/10)!==p);r.querySelector('.pg span').textContent=(p+1)+' / '+n};
r.querySelectorAll('.pg button').forEach(b=>b.onclick=()=>{p=(p+ +b.dataset.d+n)%n;show()});show()})()</script>`);
};
// Minutes watched today by device: private player (browser type), local apps (their own computer's model, other devices
// on that network by type) and the Apple Watch (via the Mac). The public site reports nothing.
const DEV = [[/watch/i, '⌚', '#f59e0b'], [/iphone|android phone/i, '📱', '#16a34a'], [/ipad|tablet/i, '📲', '#0891b2'],
  [/windows/i, '🪟', '#0ea5e9'], [/mac|imac/i, '💻', '#7c3aed'], [/./, '🖥️', '#64748b']];
const devBox = (w, free) => {
  const d = {}, add = (k, m) => { if (m > 0) d[k] = (d[k] || 0) + m; };
  for (const [k, m] of Object.entries(w.dev || {})) add(k, m);
  for (const v of Object.values(free?.local || {})) if (typeof v === 'object') for (const [k, m] of Object.entries(v.dev || {})) add(k, m);
  for (const [k, m] of Object.entries(free?.wdev || {})) add(k, m);
  const L = Object.entries(d).sort((a, b) => b[1] - a[1]), max = L[0]?.[1] || 1, tot = L.reduce((s, x) => s + x[1], 0);
  return `<h2>Devices today <small style="font-weight:400;color:var(--muted)">· minutes watched</small></h2>` + (!L.length ? '<p>No device data yet today.</p>' :
    `<div class="tc">${L.map(([k, m]) => { const [, ic, col] = DEV.find(([re]) => re.test(k)), ua = /watch/i.test(k) ? free?.ua?.[k] : '';
      return `<div class="tr"${ua ? ` title="${esc(ua)}"` : ''}><span class="tn">${ic} ${esc(k)}</span><span class="tb"><i style="width:${(m / max * 100).toFixed(1)}%;background:${col}"></i></span><span class="tm">${hm(m)} · ${Math.round(m / tot * 100)} %</span></div>`; }).join('')}</div>`
    + '<small style="color:var(--muted)">Browsers only tell the type; the computer running the local app reports its model.</small>');
};
// Stats first (above the fold), then the invite form, people and pending invites.
// Wide screens: two columns — today's limits | 7-day graph, then watching | free usage.
const stats = ({ usage, budget, watching }) => `<div class="dash">
<div>${usageBox(usage) + bar('IPTV daily limit (everyone)', budget.used, budget.max, 'Leaves room for your other Workers; all counters added up, about a minute behind')}</div>
<div>${usage?.history?.length ? `<h2>Last 7 days <small style="font-weight:400;color:var(--muted)">· Worker requests per day (UTC)</small></h2>` + history(usage.history) : ''}</div>
<div>${watchBox(watching || {}, usage?.free)}</div>
<div>${usage && !usage.error ? freeBox(usage.free) : ''}</div>
<div>${devBox(watching || {}, usage?.free)}</div></div>`;
const manage = ({ invites, people, cap, watching }) => `
<h2>People</h2>${people.length ? people.map(p => `
<div class="row"><div><b>${esc(p.label)}</b><small>${where(watching?.geo?.[p.label]) ? where(watching.geo[p.label]) + ' · ' : ''}${p.devices} device${p.devices > 1 ? 's' : ''} · since ${esc(p.created)} · today ${p.usedToday.toLocaleString('en')} / ${cap.toLocaleString('en')}</small></div>
<form method="post" onsubmit="return confirm('Remove this person? Their devices stop working within ~5 minutes.')"><input type="hidden" name="act" value="remove"><input type="hidden" name="user" value="${esc(p.userId)}"><button class="sm">Remove</button></form></div>`).join('') : '<p>Nobody has set up a device yet.</p>'}
<h2>Pending invites</h2>${invites.length ? invites.map(v => `
<div class="row"><div><b>${esc(v.label || '—')}</b><small>expires ${esc(v.expires)}</small></div>
<form method="post"><input type="hidden" name="act" value="revoke"><input type="hidden" name="code" value="${esc(v.code)}"><button class="sm">Revoke</button></form></div>`).join('') : '<p>No open invites.</p>'}`;

export const invitePage = (link, label, data) => shell('Invite · 4XS IPTV', `<style>
.card{width:min(1100px,96vw);margin:16px 0} h2{font-size:1rem;margin:26px 0 8px}
.dash{display:grid;grid-template-columns:1fr 1fr;gap:0 40px} .dash>div>h2:first-child{margin-top:18px}
@media (max-width:820px){.dash{grid-template-columns:1fr}}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
.row small{display:block;color:var(--muted);font-size:.8rem} .row form{margin:0}
.u{margin:10px 0} .ul{display:flex;justify-content:space-between;font-size:.9rem} .ul b{font-variant-numeric:tabular-nums}
.ub{position:relative;height:8px;border-radius:99px;background:var(--line);overflow:hidden;margin-top:4px} .ub i{display:block;height:100%}
.ub s{position:absolute;top:0;bottom:0;width:2px;background:#d33}
.u small{color:var(--muted);font-size:.78rem}
.hd{display:flex;align-items:baseline;justify-content:space-between;gap:12px} .hd a{font-size:.9rem}
.tc{margin-top:12px} .tr{display:grid;grid-template-columns:minmax(0,1.4fr) 1fr auto;gap:8px;align-items:center;font-size:.85rem;padding:3px 0}
.tn{white-space:nowrap;overflow:hidden;text-overflow:ellipsis} .tm{color:var(--muted);font-variant-numeric:tabular-nums;font-size:.8rem}
.tb{height:6px;border-radius:99px;background:var(--line);overflow:hidden} .tb i{display:block;height:100%;background:var(--accent)}
.pg{display:flex;align-items:center;justify-content:center;gap:12px;margin-top:8px;font-size:.85rem;color:var(--muted)}
.tr[hidden],.pg[hidden]{display:none}
.pg button{width:auto;padding:4px 12px;background:transparent;color:var(--text);border:1px solid var(--line)}
.sw{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden;margin:10px 0 4px}
.sw button{width:auto;padding:5px 12px;border-radius:0;background:transparent;color:var(--muted);font-size:.8rem;font-weight:600}
.sw button.on{background:var(--accent);color:#fff}
.hg{width:100%;height:auto;display:block;margin-top:6px} .hg .o{fill:#9aa6bd} .hg .i{fill:var(--accent)}
.hg .lim{stroke:#d33;stroke-dasharray:4 3} .hg .ax{stroke:var(--line)} .hg text{font:11px -apple-system,system-ui,sans-serif;fill:var(--muted)}
.hg .lt{fill:#d33} .hg .vt{fill:var(--text);font-weight:600}
.lg{display:flex;gap:14px;font-size:.78rem;color:var(--muted);margin:4px 0 8px} .lg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.lg i.i{background:var(--accent)} .lg i.o{background:#9aa6bd}
.hist{width:100%;border-collapse:collapse;font-size:.8rem;margin:8px 0;font-variant-numeric:tabular-nums} .hist th,.hist td{text-align:right;padding:3px 4px;border-top:1px solid var(--line)} .hist th:first-child,.hist td:first-child{text-align:left} .hist th{color:var(--muted);font-weight:500}
button.sm{width:auto;padding:7px 12px;font-size:.85rem;background:transparent;color:#d33;border:1px solid var(--line)}
</style>` + (link ? `
<h1>Invite for ${esc(label || 'a friend')}</h1><p>Good for one device, expires in 7 days. Send this link:</p>
<div class="link" id="l">${esc(link)}</div><button id="cp">Copy link</button>
<p style="margin-top:16px"><a href="/me/invite">Create another</a> · <a href="/me/">Back to TV</a></p>` + stats(data) + manage(data) : `
<div class="hd"><h1>IPTV usage</h1><a href="/me/">Back to TV</a></div>` + stats(data) + `<div class="dash"><div>
<h2>Invite someone</h2><p>They set up Face ID / Touch ID on their device with the link. Each invite works for one device and expires in 7 days.</p>
<form method="post"><input name="label" placeholder="Who is it for? (e.g. Jiří)" required><button>Create invite link</button></form></div>
<div>${manage(data)}</div></div>`),
link ? `document.getElementById('cp').onclick=async()=>{await navigator.clipboard.writeText(document.getElementById('l').textContent);document.getElementById('cp').textContent='Copied ✓'};` : '');
