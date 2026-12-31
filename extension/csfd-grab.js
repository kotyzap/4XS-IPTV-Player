// "Get ČSFD" (popup button) — runs in the csfd.cz tab you have open, only when you click it: reads ČSFD's TV tips for
// today, +1 and +2 days, every film on the TV programme page for tonight and tomorrow, and each new
// film's rating (one page at a time, 0.7 s apart, max 80; known films are kept
// for 2 weeks), saves them for the extension player and hands them to the Mac app if it runs. Same as the bookmark.
(async () => {
  if (window.__4xsCsfd) return;
  if (!document.querySelector('.film-title-name, .channel')) return;   // not the real ČSFD page yet (e.g. its robot check) — the next load tries again
  window.__4xsCsfd = true;
  const done = () => { try { chrome.runtime.sendMessage({ csfdDone: true }); } catch {} };   // closes the small sync window, if that's where we run
  const toast = (t, keep) => {
    let el = document.getElementById('x4xs-toast');
    if (!el) { el = document.createElement('div'); el.id = 'x4xs-toast'; el.style.cssText = 'position:fixed;z-index:2147483647;right:16px;top:16px;max-width:340px;padding:12px 16px;border-radius:12px;background:#111;color:#fff;font:600 14px/1.35 -apple-system,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35)'; document.body.appendChild(el); }
    el.textContent = '📺 4XS IPTV — ' + t; clearTimeout(el._t); if (!keep) el._t = setTimeout(() => el.remove(), 15000);
  };
  try {
    toast('reading ČSFD TV tips…', true);
    const tips = [], txt = (el) => (el ? el.textContent : '').replace(/\s+/g, ' ').trim();
    const parse = (html, d) => {
      const doc = new DOMParser().parseFromString(html, 'text/html'), base = new Date(); base.setHours(0, 0, 0, 0); base.setDate(base.getDate() + d);
      for (const a of doc.querySelectorAll('article')) {
        const t = a.querySelector('.film-title-name'), m = a.textContent.match(/(\d{1,2}):(\d\d)\s*([AP]M)?\s*-\s*(\d{1,2}):(\d\d)\s*([AP]M)?\s*(?:na|on)\s+([^\n]+)/i);   // Czech 20:00 - 22:15 na ČT2 · English 08:00 PM - 10:15 PM on ČT2
        if (!t || !m) continue;
        const h24 = (h, ap) => (ap ? (+h % 12) + (/p/i.test(ap) ? 12 : 0) : +h);
      const s = new Date(base); s.setHours(h24(m[1], m[3]), +m[2]); const e = new Date(base); e.setHours(h24(m[4], m[6]), +m[5]); if (e <= s) e.setDate(e.getDate() + 1);
        const ic = a.querySelector('h3 i.icon'), r = ic ? (['red', 'blue', 'grey', 'gray'].find((c) => ic.classList.contains(c)) || '') : '';
        tips.push({ s: s / 1000, e: e / 1000, t: txt(t), y: txt(a.querySelector('.film-title-info .info')), c: m[7].trim(), r, u: t.getAttribute('href') || '',
          g: txt(a.querySelector('.film-origins-genres')), d: txt(a.querySelector('.p-tvtips-2row')).replace(/\s*(více|zobrazit více|more)\s*$/i, '') });
      }
    };
    await Promise.all([0, 1, 2].map((d) => fetch('/televize/' + (d ? '?day=' + d : ''), { credentials: 'include' }).then((r) => r.text()).then((h) => parse(h, d))));
    // plus every film of the TV programme page — tonight and tomorrow evening, the channels ČSFD shows there
    const red = (html, d) => {
      const doc = new DOMParser().parseFromString(html, 'text/html'), names = {};
      for (const el of doc.querySelectorAll('[data-id]:not(.channel)')) names[el.dataset.id] ??= txt(el);   // channel id → name (header)
      for (const chEl of doc.querySelectorAll('.channel')) {
        // the page is a timeline: top 0 px = 20:00 the evening before that day, 4 px per minute
        const base = new Date(); base.setHours(0, 0, 0, 0); base.setDate(base.getDate() + d);
        const t0 = base / 1000 - 4 * 3600, items = [];
        for (const pr of chEl.querySelectorAll('.program')) {
          const top = parseFloat(pr.style.top); if (!(top >= 0)) continue;
          items.push({ pr, s: Math.round(t0 + top / 4 * 60) });
        }
        items.forEach(({ pr, s }, i) => {
          const t = pr.querySelector('.film-title-name'), ic = pr.querySelector('i.icon-rounded-square');
          if (!t) return;   // every film of the evening, not just the red ones — each gets its own rating below
          const r = ic ? (['red', 'blue', 'grey', 'gray'].find((c) => ic.classList.contains(c)) || '') : '';
          tips.push({ s, e: items[i + 1]?.s || s + 5400, t: txt(t), y: txt(pr.querySelector('.film-title-info .info')), c: names[chEl.dataset.id] || '', r, u: t.getAttribute('href') || '',
            g: txt(pr.querySelector('.film-origins-genres')), d: '' });
        });
      }
    };
    await Promise.all([0, 1].map((d) => fetch('/televize/program/' + (d ? '?day=' + d : ''), { credentials: 'include' }).then((r) => r.text()).then((h) => red(h, d)).catch(() => {})));
    { const seen = new Set(); for (let i = tips.length - 1; i >= 0; i--) { const k = tips[i].u + '|' + tips[i].s; if (seen.has(k)) tips.splice(i, 1); else seen.add(k); } }   // tips + programme overlap
    if (!tips.length) throw new Error('no tips on the page');
    const old = (await chrome.storage.local.get('csfd')).csfd || {}, films = old.films || {};
    const todo = [...new Set(tips.map((t) => t.u))].filter((u) => u && !(films[u] && Date.now() - films[u].at < 14 * 864e5)).slice(0, 120);
    let n = 0, fresh = {};
    for (const u of todo) {
      toast(`ČSFD ratings ${++n}/${todo.length}…`, true);
      try {
        const h = await fetch(u).then((r) => r.text()), p = (new DOMParser().parseFromString(h, 'text/html').querySelector('.film-rating-average') || {}).textContent || '';
        if (/\d/.test(p)) { films[u] = { p: parseInt(p, 10), at: Date.now() }; fresh[u] = parseInt(p, 10); }
      } catch {}
      if (n % 10 === 0) await chrome.storage.local.set({ csfd: { ...old, films } });   // if the window is closed early, the next try goes on from here
      await new Promise((r) => setTimeout(r, 700));
    }
    for (const u of Object.keys(films)) if (Date.now() - films[u].at > 60 * 864e5) delete films[u];
    await chrome.storage.local.set({ csfd: { at: Date.now(), tips, films } });
    // the Mac app (if it runs on this computer) gets them too — for the deck, the local page and recordings
    let mac = '';
    try { const r = await fetch('http://localhost:8765/csfd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tips, films: Object.fromEntries(Object.entries(films).map(([u, f]) => [u, f.p])) }) }); if (r.ok) mac = ' + Mac app'; } catch {}
    toast(`${tips.length} ČSFD titles saved (tips for 3 days + all films from the TV programme), ${Object.keys(fresh).length} new ratings${mac}.`);
  } catch (e) { toast('could not read the ČSFD tips (' + e.message + ').'); }
  window.__4xsCsfd = false; setTimeout(done, 1500);
})();
