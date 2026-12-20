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
// Czech: Watch / TV guide also refresh ČSFD ratings in the background (at most every 6 h, background.js); other languages use TMDB
const LANG = get('iptv-lang', null) || ((navigator.language || '').toLowerCase().startsWith('cs') ? 'cs' : 'en');
const csfdSync = () => { if (LANG === 'cs') chrome.runtime.sendMessage({ csfdSync: true }).catch?.(() => {}); };
$('open').onclick = () => { csfdSync(); openPlayer(''); };
$('guide').onclick = () => { csfdSync(); openPlayer('guide=1'); };
if (LANG !== 'cs') $('csfd').parentElement.hidden = true;   // ČSFD is for Czech users
// ČSFD ratings: on the ČSFD page you have open, run the same reader as the bookmark (only when you click); elsewhere open ČSFD first
$('csfd').onclick = async () => {
  const st = $('csfd-st'); st.hidden = false;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!/^https:\/\/www\.csfd\.cz\//.test(tab?.url || '')) {
    await chrome.tabs.create({ url: 'https://www.csfd.cz/televize/' });
    st.textContent = 'ČSFD is opening — click "ČSFD ratings" again there.'; return;
  }
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['csfd-grab.js'] });
  st.textContent = 'Reading on the ČSFD page — a note there shows when it\'s done (about 30 s the first time).';
};

const favs = get('iptv-favs', []), names = get('iptv-favnames', {});
const list = favs.filter(u => names[u]), nm = u => [].concat(names[u])[0], ek = u => Array.isArray(names[u]) ? names[u][1] : epgKey(names[u]);   // [name, guide key]
$('favs').innerHTML = list.length ? list.map(u => `<button class="ch" data-u="${esc(u)}"><b>${esc(nm(u))}</b><span data-k="${esc(ek(u))}">&nbsp;</span></button>`).join('')
  : '<div class="empty">No favorites yet — in the player, press ☆ on a channel.</div>';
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
