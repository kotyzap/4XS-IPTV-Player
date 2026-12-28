// Toolbar popup: Watch, TV guide, and your ★ favorites with what's on now — click one to watch it.
// Favorites live in the player's localStorage (same extension origin), names saved there as "iptv-favnames".
const $ = id => document.getElementById(id);
const get = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const epgKey = n => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/(hd|fhd|uhd|sd|4k)$/, '');
const hhmm = s => new Date(s * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// open the player (or reuse its tab) with an optional ?ch= / ?guide=1
async function openPlayer(q) {
  const base = chrome.runtime.getURL('index.html'), url = base + (q ? '?' + q : '');
  const tab = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).find(c => c.documentUrl.startsWith(base));   // the player tab, if open (no "tabs" permission needed)
  if (tab) { await chrome.tabs.update(tab.tabId, q ? { url, active: true } : { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); }
  else await chrome.tabs.create({ url });
  window.close();
}
$('open').onclick = () => openPlayer('');
$('guide').onclick = () => openPlayer('guide=1');
// Language: the same setting as the player's (they share this extension's storage). Czech: the first time the menu opens
// each day, background.js refreshes ČSFD ratings; English uses TMDB only.
const LANG = get('iptv-lang', null) || ((navigator.language || '').toLowerCase().startsWith('cs') ? 'cs' : 'en');
if (LANG === 'cs') {
  chrome.runtime.sendMessage({ csfdSync: true }).catch?.(() => {});
  // off by default: update ČSFD once a day without opening this menu
  const box = $('auto').querySelector('input'); $('auto').hidden = false;
  chrome.storage.local.get('csfdAuto').then((r) => { box.checked = !!r.csfdAuto; });
  box.onchange = () => chrome.runtime.sendMessage({ csfdAuto: box.checked }).catch?.(() => {});
}
const CS = { '▶ Watch': '▶ Sledovat', '📅 TV guide': '📅 TV program', '★ Favorites': '★ Oblíbené', 'No favorites yet — in the player, press ☆ on a channel.': 'Zatím žádné oblíbené — v přehrávači stiskněte ☆ u kanálu.' };
if (LANG === 'cs') for (const id of ['open', 'guide', 'fav-h']) $(id).textContent = CS[$(id).textContent] || $(id).textContent;
document.querySelectorAll('#lang button').forEach((b) => {
  b.classList.toggle('on', b.dataset.l === LANG);
  b.onclick = async () => {
    if (b.dataset.l === LANG) return;
    localStorage.setItem('iptv-lang', JSON.stringify(b.dataset.l));
    if (b.dataset.l !== 'cs') chrome.runtime.sendMessage({ csfdAuto: false }).catch?.(() => {});   // other languages never open ČSFD
    const base = chrome.runtime.getURL('index.html'), tab = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).find((c) => c.documentUrl.startsWith(base));
    if (tab) chrome.tabs.reload(tab.tabId);   // the player picks the new language up
    location.reload();
  };
});
$('ver').textContent = 'v' + chrome.runtime.getManifest().version;

const favs = get('iptv-favs', []), names = get('iptv-favnames', {});
const list = favs.filter(u => names[u]), nm = u => [].concat(names[u])[0], ek = u => Array.isArray(names[u]) ? names[u][1] : epgKey(names[u]);   // [name, guide key]
$('favs').innerHTML = list.length ? list.map(u => `<button class="ch" data-u="${esc(u)}"><b>${esc(nm(u))}</b><span data-k="${esc(ek(u))}">&nbsp;</span></button>`).join('')
  : `<div class="empty">${LANG === 'cs' ? CS['No favorites yet — in the player, press ☆ on a channel.'] : 'No favorites yet — in the player, press ☆ on a channel.'}</div>`;
$('favs').onclick = e => { const b = e.target.closest('[data-u]'); if (b) openPlayer('ch=' + encodeURIComponent(b.dataset.u)); };

// what's on now, from the same schedule the guide uses
if (list.length) fetch('https://raw.githubusercontent.com/kotyzap/4XS-IPTV-Player/epg/epg.json?t=' + Math.floor(Date.now() / 300e3))
  .then(r => r.json()).then(j => {
    const now = Date.now() / 1000;
    document.querySelectorAll('[data-k]').forEach(el => {
      const l = j.ch[el.dataset.k] || [], p = l.find(q => q[0] <= now && now < q[1]);
      if (p) el.textContent = `${hhmm(p[0])}–${hhmm(p[1])} · ${p[2]}${p[3] ? ` · ${Math.round(p[3] * 10)} %` : ''}`;
    });
  }).catch(() => {});

// light by default, toggle remembered
const th = get('iptv-popup-theme', 'light'); document.documentElement.dataset.theme = th;
$('theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; localStorage.setItem('iptv-popup-theme', JSON.stringify(t)); };
