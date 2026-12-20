// "Get ČSFD" (popup button) — runs in the csfd.cz tab you have open, only when you click it: reads ČSFD's TV tips for
// today, +1 and +2 days and each new film's rating (one page at a time, 0.7 s apart, max 40; known films are kept
// for 2 weeks), saves them for the extension player and hands them to the Mac app if it runs. Same as the bookmark.
(async () => {
  if (window.__4xsCsfd) return; window.__4xsCsfd = true;
  const toast = (t, keep) => {
    let el = document.getElementById('x4xs-toast');
    if (!el) { el = document.createElement('div'); el.id = 'x4xs-toast'; el.style.cssText = 'position:fixed;z-index:2147483647;right:16px;top:16px;max-width:340px;padding:12px 16px;border-radius:12px;background:#111;color:#fff;font:600 14px/1.35 -apple-system,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35)'; document.body.appendChild(el); }
    el.textContent = '📺 4XS IPTV — ' + t; clearTimeout(el._t); if (!keep) el._t = setTimeout(() => el.remove(), 6000);
  };
  try {
    toast('reading ČSFD TV tips…', true);
    const tips = [], txt = (el) => (el ? el.textContent : '').replace(/\s+/g, ' ').trim();
    const parse = (html, d) => {
      const doc = new DOMParser().parseFromString(html, 'text/html'), base = new Date(); base.setHours(0, 0, 0, 0); base.setDate(base.getDate() + d);
      for (const a of doc.querySelectorAll('article')) {
        const t = a.querySelector('.film-title-name'), m = a.textContent.match(/(\d\d):(\d\d)\s*-\s*(\d\d):(\d\d)\s*na\s+([^\n]+)/);
        if (!t || !m) continue;
        const s = new Date(base); s.setHours(+m[1], +m[2]); const e = new Date(base); e.setHours(+m[3], +m[4]); if (e <= s) e.setDate(e.getDate() + 1);
        const ic = a.querySelector('h3 i.icon'), r = ic ? (['red', 'blue', 'grey', 'gray'].find((c) => ic.classList.contains(c)) || '') : '';
        tips.push({ s: s / 1000, e: e / 1000, t: txt(t), y: txt(a.querySelector('.film-title-info .info')), c: m[5].trim(), r, u: t.getAttribute('href') || '',
          g: txt(a.querySelector('.film-origins-genres')), d: txt(a.querySelector('.p-tvtips-2row')).replace(/\s*(více|zobrazit více)\s*$/i, '') });
      }
    };
    await Promise.all([0, 1, 2].map((d) => fetch('/televize/' + (d ? '?day=' + d : ''), { credentials: 'include' }).then((r) => r.text()).then((h) => parse(h, d))));
    if (!tips.length) throw new Error('no tips on the page');
    const old = (await chrome.storage.local.get('csfd')).csfd || {}, films = old.films || {};
    const todo = [...new Set(tips.map((t) => t.u))].filter((u) => u && !(films[u] && Date.now() - films[u].at < 14 * 864e5)).slice(0, 40);
    let n = 0, fresh = {};
    for (const u of todo) {
      toast(`ČSFD ratings ${++n}/${todo.length}…`, true);
      try {
        const h = await fetch(u).then((r) => r.text()), p = (new DOMParser().parseFromString(h, 'text/html').querySelector('.film-rating-average') || {}).textContent || '';
        if (/\d/.test(p)) { films[u] = { p: parseInt(p, 10), at: Date.now() }; fresh[u] = parseInt(p, 10); }
      } catch {}
      await new Promise((r) => setTimeout(r, 700));
    }
    for (const u of Object.keys(films)) if (Date.now() - films[u].at > 60 * 864e5) delete films[u];
    await chrome.storage.local.set({ csfd: { at: Date.now(), tips, films } });
    // the Mac app (if it runs on this computer) gets them too — for the deck, the local page and recordings
    let mac = '';
    try { const r = await fetch('http://localhost:8765/csfd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tips, films: Object.fromEntries(Object.entries(films).map(([u, f]) => [u, f.p])) }) }); if (r.ok) mac = ' + Mac app'; } catch {}
    toast(`${tips.length} ČSFD tips saved (today + 2 days), ${Object.keys(fresh).length} new ratings${mac}.`);
  } catch (e) { toast('could not read the ČSFD tips (' + e.message + ').'); }
  window.__4xsCsfd = false;
})();
