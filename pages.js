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
// Season stats: Today / 7 days / 30 days / All time — minutes per day (by device), people, channels, devices and
// Worker requests per day. Rendered in the browser from the per-day data (statsDays in worker.js).
const seasonBox = data => `<div class="ss"><div class="hd"><h2>Stats</h2><div class="sw" id="ssw"><button type="button" data-p="1">Today</button><button type="button" data-p="7">7 days</button><button type="button" data-p="30">30 days</button><button type="button" data-p="all">All time</button></div></div>
<div id="sbody"></div></div>
<script type="application/json" id="sdata">${JSON.stringify(data || { days: {} }).replace(/</g, '\\u003c')}</script>
<script>(()=>{
const S=JSON.parse(document.getElementById('sdata').textContent),D=S.days||{},T=S.today||new Date().toISOString().slice(0,10),$b=document.getElementById('sbody');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hm=m=>m>=60?Math.floor(m/60)+' h '+(m%60)+' min':m+' min';
const DEV=[[/^Unknown$/,'❔','Unknown','#c7cdd8'],[/watch/i,'⌚','Apple Watch','#f59e0b'],[/iphone|android phone/i,'📱','Phone','#16a34a'],[/ipad|tablet/i,'📲','Tablet','#0891b2'],[/windows/i,'🪟','Windows','#0ea5e9'],[/mac|imac/i,'💻','Mac','#7c3aed'],[/./,'🖥️','Other','#64748b']];
const kind=k=>DEV.find(([re])=>re.test(k));
const dayList=p=>{const all=Object.keys(D).sort();if(p==='all'){const f=all[0]||T,out=[];for(let d=new Date(f+'T00:00:00Z');d.toISOString().slice(0,10)<=T;d.setUTCDate(d.getUTCDate()+1))out.push(d.toISOString().slice(0,10));return out}
  const out=[];for(let i=p-1;i>=0;i--){const d=new Date(T+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-i);out.push(d.toISOString().slice(0,10))}return out};
const sum=(L,f)=>{const o={};for(const d of L)for(const[k,v]of Object.entries((D[d]||{})[f]||{}))o[k]=(o[k]||0)+v;return Object.entries(o).sort((a,b)=>b[1]-a[1])};
const rows=(L,tot,icon,col)=>{const mx=L[0]?.[1]||1;return '<div class="tc">'+L.map(([k,m],i)=>'<div class="tr"><span class="tn">'+(icon?icon(k)+' ':(i+1)+'. ')+esc(k)+'</span><span class="tb"><i style="width:'+(m/mx*100).toFixed(1)+'%'+(col?';background:'+col(k):'')+'"></i></span><span class="tm">'+hm(m)+(tot?' · '+Math.round(m/tot*100)+' %':'')+'</span></div>').join('')+'</div>'};
// stacked bars per day: segs(day) → [[label, value, colour]]
const isE=k=>k.startsWith('early');
const kb=k=>k.split('+')[0];
const lbl=(k,n)=>{if(isE(k))return '…';if(k.length===10)return k.slice(5).replace('-','/');const t=new Date(kb(k)+':00:00Z');return n<=25?String(t.getHours()).padStart(2,'0'):t.toLocaleDateString('en-GB',{weekday:'short'})};
const tip=k=>isE(k)?new Date(k.slice(6)+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})+' · before hourly counting (time not recorded)':k.length===10?new Date(k+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'}):k.includes('+')?(t=>t.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})+', '+t.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})+'–'+new Date(+t+ +k.split('+')[1]*36e5).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}))(new Date(kb(k)+':00:00Z')):new Date(k+':00:00Z').toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const chart=(L,segs,fmt,title,per)=>{const W=640,H=130,pad=18,n=L.length,bw=(W-2)/n,vals=L.map(d=>segs(d).reduce((s,x)=>s+x[1],0)),mx=Math.max(1,...vals);
  let g='',hit='';L.forEach((d,i)=>{let y=H-pad;const sg=segs(d).filter(x=>x[1]>0);for(const[l,v,c]of sg){const h=v/mx*(H-pad-14);y-=h;g+='<rect x="'+(1+i*bw+bw*.12).toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+(bw*.76).toFixed(1)+'" height="'+h.toFixed(1)+'" fill="'+c+'" rx="'+(n>60?0.5:2)+'"/>'}
    TIPS.push({t:tip(d),rows:sg,fmt});hit+='<rect class="hit" data-k="'+(TIPS.length-1)+'" x="'+(1+i*bw).toFixed(1)+'" y="0" width="'+bw.toFixed(2)+'" height="'+(H-pad)+'"/>'});
  const lab=i=>'<text x="'+(1+i*bw+bw/2).toFixed(1)+'" y="'+(H-4)+'" text-anchor="middle">'+lbl(L[i],n)+'</text>';
  let x='';if(L[0].length>10||isE(L[0])){const step=n<=25?3:24;for(let i=0;i<n;i++){const e=isE(L[i]),hh=e?-1:new Date(kb(L[i])+':00:00Z').getHours();if(e?n<=25:(n<=25?hh%step===0:hh===12))x+=lab(i)}}else{const step=Math.max(1,Math.ceil(n/10));for(let i=0;i<n;i+=step)x+=lab(i)}
  return '<div class="ct">'+title+' <small>max '+fmt(mx)+'/'+(per||'day')+'</small></div><svg class="hg" viewBox="0 0 '+W+' '+H+'"><line class="ax" x1="0" x2="'+W+'" y1="'+(H-pad)+'" y2="'+(H-pad)+'"/>'+g+x+hit+'</svg>'};
// hover box: the column's time, each part and the total
let TIPS=[];const tipEl=document.createElement('div');tipEl.className='stip';tipEl.hidden=true;document.body.appendChild(tipEl);
$b.addEventListener('mousemove',e=>{const r=e.target.closest&&e.target.closest('.hit');if(!r){tipEl.hidden=true;return}const T0=TIPS[+r.dataset.k];if(!T0)return;
  const tot=T0.rows.reduce((s,x)=>s+x[1],0);tipEl.innerHTML='<b>'+esc(T0.t)+'</b>'+(T0.rows.length?T0.rows.slice().reverse().map(([l,v,c])=>'<div><i style="background:'+c+'"></i>'+esc(l==='Unknown'?'Device not recorded':l)+'<span>'+T0.fmt(v)+'</span></div>').join('')+(T0.rows.length>1?'<div class="st"><i></i>Total<span>'+T0.fmt(tot)+'</span></div>':''):'<div>Nothing</div>');
  tipEl.hidden=false;const w=tipEl.offsetWidth,h=tipEl.offsetHeight;tipEl.style.left=Math.min(innerWidth-w-8,e.clientX+14)+'px';tipEl.style.top=(e.clientY+h+20>innerHeight?e.clientY-h-12:e.clientY+16)+'px'});
$b.addEventListener('mouseleave',()=>tipEl.hidden=true);
const render=p=>{TIPS=[];
  const L=dayList(p),who=sum(L,'who'),ch=sum(L,'ch'),dev=sum(L,'dev'),tot=who.reduce((s,x)=>s+x[1],0),dtot=dev.reduce((s,x)=>s+x[1],0),cats=[...new Set(DEV.map(x=>x[2]))];
  let h='<p class="sm2">'+(p==1?'Today':L[0]+' – '+L[L.length-1])+' · <b>'+hm(tot)+'</b> watched'+(p!=1&&L.length?' · '+hm(Math.round(tot/L.length))+' a day':'')+'</p>';
  const byCat=o=>cats.map(c=>{let v=0;for(const[k,m]of Object.entries(o||{}))if(kind(k)[2]===c)v+=m;return[c,v,DEV.find(x=>x[2]===c)[3]]});
  // a day's minutes: everyone's total (devices were only recorded from 21 Dec — the rest shows as Unknown)
  const dayDev=d=>{const x=D[d]||{},o={...(x.dev||{})},w=Object.values(x.who||{}).reduce((s,v)=>s+v,0)+(x.dev?.['Apple Watch']||0),k=Object.values(o).reduce((s,v)=>s+v,0);if(w>k)o.Unknown=w-k;return o};
  const hasHr=L.some(d=>Object.keys((D[d]||{}).hr||{}).length),first=Object.keys(D).sort().find(d=>Object.keys(D[d].hr||{}).length);
  if(p==1||p==7){   // hourly: keys "YYYY-MM-DDTHH" (UTC), shown in local time; hours only exist from when hourly counting started
    // minutes from before hourly counting: a "…" bar in front of that day's hours, split by device where known
    const earlyOf=d=>{const o={},all=dayDev(d),hr=(D[d]||{}).hr||{};for(const[k,m]of Object.entries(all)){let t=0;for(const x of Object.values(hr))t+=x[k]||0;if(m>t)o[k]=m-t}return o};
    const nowH=new Date().toISOString().slice(0,13),HL=[];
    for(const d of L){if(Object.keys(earlyOf(d)).length)HL.push('early:'+d);for(let i=0;i<24;i++){const k=d+'T'+String(i).padStart(2,'0');if(p==1||k<=nowH)HL.push(k)}}   // Today: the whole day, later hours empty
    const hrOf=k=>((D[k.slice(0,10)]||{}).hr||{})[k.slice(11)]||{};
    let keys=HL,segOf=k=>isE(k)?earlyOf(k.slice(6)):hrOf(k);
    if(p==7){   // a week of single hours is too thin: 3-hour blocks of local time (00–03, 03–06, …)
      const B=[];let cur=null;for(const k of HL){if(isE(k)){B.push(k);cur=null;continue}const lh=new Date(k+':00:00Z').getHours();if(!cur||lh%3===0){cur=[k];B.push(cur)}else cur.push(k)}
      const span={};keys=B.map(x=>{if(typeof x==='string')return x;const key=x[0]+'+'+x.length;span[key]=x;return key});
      segOf=k=>{if(isE(k))return earlyOf(k.slice(6));const o={};for(const hk of span[k])for(const[d,m]of Object.entries(hrOf(hk)))o[d]=(o[d]||0)+m;return o};
    }
    h+=chart(keys,k=>byCat(segOf(k)),hm,p==7?'Minutes watched per 3 hours':'Minutes watched per hour',p==7?'3 h':'hour');
    h+='<div class="lg">'+cats.filter(c=>c!=='Unknown'&&dev.some(([k])=>kind(k)[2]===c)).map(c=>'<span><i style="background:'+DEV.find(x=>x[2]===c)[3]+'"></i>'+c+'</span>').join('')+'</div>';
    const fh=first&&Object.keys(D[first].hr).sort()[0];
    h+='<p class="sm2">Hourly counting started '+(first?new Date(first+'T'+fh+':00:00Z').toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'21 Dec')+(hasHr?'':' — nothing watched since')+'; earlier minutes are in the daily totals'+(p==7?' below':'')+'.</p>';
  }
  if(p!=1){
    h+=chart(L,d=>byCat(dayDev(d)),hm,'Minutes watched per day');
    h+='<div class="lg">'+cats.filter(c=>c==='Unknown'?L.some(d=>dayDev(d).Unknown):dev.some(([k])=>kind(k)[2]===c)).map(c=>'<span><i style="background:'+DEV.find(x=>x[2]===c)[3]+'"></i>'+(c==='Unknown'?'Device not recorded':c)+'</span>').join('')+'</div>';
  }
  h+='<div class="sg"><div><h3>People</h3>'+(who.length?rows(who,tot):'<p>Nothing watched.</p>')+'</div><div><h3>Devices</h3>'+(dev.length?rows(dev,dtot,k=>kind(k)[1],k=>kind(k)[3]):'<p>No device data.</p>')+'</div></div>';
  h+='<h3>Top channels</h3>'+(ch.length?rows(ch.slice(0,15)):'<p>No channels.</p>');
  if(p!=1&&L.some(d=>(D[d]||{}).cf))h+=chart(L,d=>{const c=(D[d]||{}).cf||{};return[['IPTV',c.iptv||0,'var(--accent)'],['Other Workers',c.other||0,'#9aa6bd']]},v=>v>=1000?(v/1000).toFixed(v>=1e4?0:1)+'k':String(v),'Worker requests per day <small>(limit 100k)</small>')+'<div class="lg"><span><i style="background:var(--accent)"></i>IPTV</span><span><i style="background:#9aa6bd"></i>Other Workers</span></div>';
  $b.innerHTML=h;document.querySelectorAll('#ssw button').forEach(b=>b.classList.toggle('on',b.dataset.p==p));try{localStorage.setItem('iptv-period',p)}catch(e){}};
document.querySelectorAll('#ssw button').forEach(b=>b.onclick=()=>render(b.dataset.p==='all'?'all':+b.dataset.p));
let p0='7';try{p0=localStorage.getItem('iptv-period')||p0}catch(e){}render(p0==='all'?'all':+p0);
})()</script>`;
// Stats first (above the fold), then the invite form, people and pending invites.
// Wide screens: two columns — today's limits | 7-day graph, then watching | free usage.
const stats = ({ usage, budget, days }) => `<div class="dash">
<div class="full">${seasonBox(days)}</div>
<div>${usageBox(usage) + bar('IPTV daily limit (everyone)', budget.used, budget.max, 'Leaves room for your other Workers; all counters added up, about a minute behind')}</div>
<div>${usage && !usage.error ? freeBox(usage.free) : ''}</div></div>`;
const manage = ({ invites, people, cap, watching }) => `
<h2>People</h2>${people.length ? people.map(p => `
<div class="row"><div><b>${esc(p.label)}</b><small>${where(watching?.geo?.[p.label]) ? where(watching.geo[p.label]) + ' · ' : ''}${p.devices} device${p.devices > 1 ? 's' : ''} · since ${esc(p.created)} · today ${p.usedToday.toLocaleString('en')} / ${cap.toLocaleString('en')}</small></div>
<form method="post" onsubmit="return confirm('Remove this person? Their devices stop working within ~5 minutes.')"><input type="hidden" name="act" value="remove"><input type="hidden" name="user" value="${esc(p.userId)}"><button class="sm">Remove</button></form></div>`).join('') : '<p>Nobody has set up a device yet.</p>'}
<h2>Pending invites</h2>${invites.length ? invites.map(v => `
<div class="row"><div><b>${esc(v.label || '—')}</b><small>expires ${esc(v.expires)}</small></div>
<form method="post"><input type="hidden" name="act" value="revoke"><input type="hidden" name="code" value="${esc(v.code)}"><button class="sm">Revoke</button></form></div>`).join('') : '<p>No open invites.</p>'}`;

export const invitePage = (link, label, data) => shell('Invite · 4XS IPTV', `<style>
.card{width:min(1100px,96vw);margin:16px 0} h2{font-size:1rem;margin:26px 0 8px}
.dash{display:grid;grid-template-columns:1fr 1fr;gap:0 40px} .dash>div>h2:first-child{margin-top:18px} .dash .full{grid-column:1/-1}
.ss .hd{margin-top:18px} .ss .hd h2{margin:0} .ss .sw{margin:0} .sm2{color:var(--muted);font-size:.85rem;margin:8px 0 4px} .sm2 b{color:var(--text)}
.ss h3{font-size:.9rem;margin:18px 0 4px} .sg{display:grid;grid-template-columns:1fr 1fr;gap:0 40px} @media (max-width:820px){.sg{grid-template-columns:1fr}}
.hg .hit{fill:transparent} .hg .hit:hover{fill:rgba(127,127,127,.12)}
.stip{position:fixed;z-index:20;min-width:170px;padding:8px 10px;border-radius:10px;background:var(--card);border:1px solid var(--line);box-shadow:0 8px 24px rgba(0,0,0,.18);font-size:.8rem;pointer-events:none}
.stip[hidden]{display:none} .stip b{display:block;margin-bottom:4px} .stip div{display:flex;align-items:center;gap:6px} .stip i{width:9px;height:9px;border-radius:2px;flex:none}
.stip span{margin-left:auto;padding-left:14px;font-variant-numeric:tabular-nums} .stip .st{border-top:1px solid var(--line);margin-top:4px;padding-top:4px;font-weight:600}
.ct{font-size:.85rem;font-weight:600;margin:14px 0 0} .ct small{font-weight:400;color:var(--muted)}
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
