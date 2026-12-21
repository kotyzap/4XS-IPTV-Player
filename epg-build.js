#!/usr/bin/env node
// Builds epg.json — a small now/next schedule for the player — from a free public XMLTV feed.
// Run: node epg-build.js [out=epg.json]   (GitHub Action runs it every 12 h → branch "epg")
// Output: { generated, ch: { <epgKey>: [[startSec, stopSec, title, rating?, tmdbId?], …] },
//          films: { <tmdbId>: { t: original title, y: year, g: [genres, cs], o: overview (cs), p: poster path } } }
// Films get their TMDB rating (0–10) when the TMDB_TOKEN secret is set (API Read Access Token from themoviedb.org).
// Lookups are cached in ratings.json next to the output (kept on the "epg" branch), so each film is asked once.
// This product uses the TMDB API but is not endorsed or certified by TMDB.
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const NOT_FILM = /zpráv|sport|dokument|děti|dět|animovan|hudb|magazín|soutěž|reality|zábav|publicist|nábožensk|vzděl/i;
// series may be animated (Simpsonovi) or documentary — only news, sport, weather, quizzes… are skipped
const NOT_SHOW_CAT = /zpráv|sport|počasí|soutěž|reality|publicist|nábožensk|vzděl|magazín|hudb/i;
const NOT_SHOW = /^(zprávy|události|počasí|sport|branky|studio |hlavní zprávy|interview|teleshopping|hydepark|týden|90'|168 hodin|otázky|nedělní|showtime|noční|ranní|dobré ráno|polední|odpolední|večerní|zpravodaj|regiony|zajímavosti)/i;
const CACHE_URL = 'https://raw.githubusercontent.com/kotyzap/4XS-IPTV-Player/epg/ratings.json';
const FEED = 'https://epgshare01.online/epgshare01/epg_ripper_CZ1.xml.gz';
const BEFORE = 3600, AHEAD = 48 * 3600; // keep programmes overlapping [now-1h, now+48h] (a skipped run still leaves 24 h)

// MUST match epgKey() in index.html
const key = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '').replace(/(hd|fhd|uhd|sd|4k)$/, '');
// App channel name → feed display-name(s) where the names differ (several = merged, e.g. ČT:D by day, ČT art by night)
const ALIASES = {
  'ČT:D / ČT art': ['ČT :D', 'ČT art'], 'Televize Seznam': ['Seznam.cz TV'], 'TV Barrandov': ['Barrandov'],
  'Kino Barrandov': ['Barrandov Kino'], 'TV Paprika': ['Paprika'], 'AMC Europe': ['AMC'],
  'FilmBox+ Love & Crime': ['Filmbox+ love&crime'], 'Investigation Discovery': ['ID'], 'History': ['History Channel'],
  'Retro Music TV': ['Retro Music'], 'Jihočeská TV': ['Jihočeská televize'], 'Polar TV': ['POLAR'],
  'TV Noe': ['Noe'], 'TV Noe+': ['Noe+'],
};

const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const t = s => { const m = s.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\s*([+-]\d\d)(\d\d)/);
  return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7]}:${m[8]}`) / 1000 : NaN; };

(async () => {
  const r = await fetch(FEED);
  if (!r.ok) throw new Error('feed HTTP ' + r.status);
  const xml = zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString('utf8');
  const now = Date.now() / 1000, lo = now - BEFORE, hi = now + AHEAD;

  const names = {}; // feed id → display names
  for (const m of xml.matchAll(/<channel\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/channel>/g))
    names[m[1]] = [...m[2].matchAll(/<display-name[^>]*>([^<]*)/g)].map(d => ent(d[1]).trim()).filter(Boolean);
  const progs = {}, films = [], shows = [];
  for (const m of xml.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)) {
    const a = m[1], id = (a.match(/\bchannel="([^"]+)"/) || [])[1];
    const s = t((a.match(/\bstart="([^"]+)"/) || [])[1] || ''), e = t((a.match(/\bstop="([^"]+)"/) || [])[1] || '');
    if (!id || !(e > lo) || !(s < hi)) continue;
    const title = ent(((m[2].match(/<title\b[^>]*>([\s\S]*?)<\/title>/) || [])[1] || '').replace(/<[^>]*>/g, '').trim());
    const p = [s, e, title];
    // a film: has a year, no episode number, runs 65+ min and isn't news / sport / documentary / kids
    const year = +((m[2].match(/<date>(\d{4})/) || [])[1] || 0), cat = (m[2].match(/<category[^>]*>([^<]*)/) || [])[1] || '';
    if (year > 1900 && !/<episode-num/.test(m[2]) && e - s >= 65 * 60 && !NOT_FILM.test(cat)) films.push([p, title, year]);
    // anything else of 15+ min that isn't news / sport / weather… may be a series: rated as the whole show
    else if (e - s >= 15 * 60 && title.length > 2 && !NOT_SHOW_CAT.test(cat) && !NOT_SHOW.test(title)) shows.push([p, title]);
    (progs[id] || (progs[id] = [])).push(p);
  }
  const byName = {}; // display-name key → programmes (first feed channel wins)
  for (const [id, list] of Object.entries(progs)) for (const n of names[id] || [id]) if (!/\([a-z.]{2,3}\)$/i.test(n)) byName[key(n)] ??= list; // skip "(pl)", "(hr)"… variants

  const ch = {};
  for (const [k, list] of Object.entries(byName)) ch[k] = list;
  for (const [app, feed] of Object.entries(ALIASES)) {
    const merged = feed.flatMap(n => byName[key(n)] || []);
    if (merged.length) ch[key(app)] = merged;
  }
  await addExtra(ch, lo, hi);
  for (const k in ch) ch[k] = [...new Map(ch[k].map(p => [p[0], p])).values()].sort((a, b) => a[0] - b[0]);
  const out = process.argv[2] || 'epg.json';
  const info = process.env.TMDB_TOKEN ? await rate(films, shows, path.join(path.dirname(out), 'ratings.json')) : {};
  fs.writeFileSync(out, JSON.stringify({ generated: Math.round(now), ch, films: info }));
  console.log(`${out}: ${Object.keys(ch).length} keys, ${fs.statSync(out).size} bytes`);
})().catch(e => { console.error(e.message); process.exit(1); });

// Foreign channels: the guides of the free streaming services their streams come from (i.mjh.nz — Roku, Plex,
// Samsung TV Plus UK, Australian TV). Exact app channel → feed channel pairs only, stored as "~" + key: the player
// uses them only for channels flagged with a foreign country (so a Czech channel of the same name never gets them).
const EXTRA_FEEDS = {
  roku: 'https://i.mjh.nz/Roku/all.xml.gz', plex: 'https://i.mjh.nz/Plex/us.xml.gz',
  samsunggb: 'https://i.mjh.nz/SamsungTVPlus/gb.xml.gz', au: 'https://i.mjh.nz/au/all/epg.xml.gz',
};
const EXTRA = [   // [app channel name(s), feed, feed display-name]
  [['ABC News Live'], 'roku', 'ABC News Live'], [['CBS News 24/7'], 'roku', 'CBS News 24/7'], [['CBS News Texas'], 'roku', 'CBS News Texas'],
  [['LiveNOW from FOX'], 'roku', 'LiveNOW from FOX'], [['Scripps News'], 'roku', 'Scripps News'], [['Fox Weather'], 'roku', 'FOX Weather'],
  [['WeatherNation'], 'roku', 'Weathernation'],
  [['NBC News NOW'], 'plex', 'NBC News NOW'], [['TODAY All Day'], 'plex', 'TODAY All Day'], [['USA TODAY'], 'plex', 'USA TODAY'],
  [['Cheddar News'], 'plex', 'Cheddar'], [['AccuWeather NOW'], 'plex', 'AccuWeather NOW'],
  [['CNBC UK'], 'samsunggb', 'CNBC'], [['Reuters TV'], 'samsunggb', 'Reuters'],
  [['ABC News (Australia)', 'ABC News Australia'], 'au', 'ABC NEWS'],
];
async function addExtra(ch, lo, hi) {
  for (const [feed, url] of Object.entries(EXTRA_FEEDS)) {
    const pairs = EXTRA.filter(e => e[1] === feed);
    try {
      const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status);
      const xml = zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString('utf8');
      const ids = {};   // feed display-name → id
      for (const m of xml.matchAll(/<channel\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/channel>/g))
        for (const d of m[2].matchAll(/<display-name[^>]*>([^<]*)/g)) ids[ent(d[1]).trim()] ??= m[1];
      const want = new Map(pairs.filter(p => ids[p[2]]).map(p => [ids[p[2]], p[0]])), got = {};
      for (const m of xml.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)) {
        const a = m[1], id = (a.match(/\bchannel="([^"]+)"/) || [])[1]; if (!want.has(id)) continue;
        const s = t((a.match(/\bstart="([^"]+)"/) || [])[1] || ''), e = t((a.match(/\bstop="([^"]+)"/) || [])[1] || '');
        if (!(e > lo) || !(s < hi)) continue;
        (got[id] ||= []).push([s, e, ent(((m[2].match(/<title\b[^>]*>([\s\S]*?)<\/title>/) || [])[1] || '').replace(/<[^>]*>/g, '').trim())]);
      }
      for (const [id, apps] of want) if (got[id]) for (const n of apps) ch['~' + key(n)] = got[id];
      console.log(`extra ${feed}: ${Object.keys(got).length}/${pairs.length} channels`);
    } catch (e) { console.log(`extra ${feed}: skipped (${e.message})`); }   // one feed down never breaks the guide
  }
}

// TMDB rating for every film in the window: search the Czech title (+ year, then ±1), take the first hit with
// enough votes. Cache: "title|year" → { r: rating | null, at: day } — misses are retried after a week.
async function rate(films, shows, cacheFile) {
  let cache = {};
  try { const r = await fetch(CACHE_URL); if (r.ok) cache = await r.json(); } catch {}
  const today = Math.floor(Date.now() / 864e5), todo = new Map();
  for (const [, title, year] of films) {
    const k = title + '|' + year, c = cache[k];
    if (!c || (c.r == null && (today - c.at > 7 || c.v !== 3)) || (c.r != null && !c.id)) todo.set(k, [title, year]);
  }
  const ask = async (q, kind = 'movie') => {
    const r = await fetch(`https://api.themoviedb.org/3/search/${kind}?include_adult=false&language=cs-CZ&` + q,
      { headers: { Authorization: 'Bearer ' + process.env.TMDB_TOKEN, accept: 'application/json' } });
    return r.ok ? (await r.json()).results || [] : [];
  };
  const genres = {}, tvGenres = {};
  for (const [kind, into] of [['movie', genres], ['tv', tvGenres]]) try {
    const r = await fetch(`https://api.themoviedb.org/3/genre/${kind}/list?language=cs`, { headers: { Authorization: 'Bearer ' + process.env.TMDB_TOKEN } });
    for (const g of (await r.json()).genres || []) into[g.id] = g.name;
  } catch {}
  // series: one lookup per title ("S|title"), exact name match with 5+ votes, else 30+ votes and one name starting
  // with the other ("Simpsonovi" ~ "Simpsonovi: …") — never just any popular hit ("Fotbal" ≠ All American). v2 = that rule.
  for (const [, title] of shows) {
    const k = 'S|' + title, c = cache[k];
    if (!c || (c.r == null && today - c.at > 14) || (c.r != null && c.v !== 2)) todo.set(k, [title, 0]);
  }
  const list = [...todo]; let n = 0, hit = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (n < list.length) {
      const [k, [title, year]] = list[n++];
      let best = null;
      if (k.startsWith('S|')) {
        const res = await ask(`query=${encodeURIComponent(title)}`, 'tv'), low = t => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();   // 'Doblba' = 'Doblba!'
        const near = (a, b) => (a = low(a), b = low(b), a && b && (a.startsWith(b + ' ') || b.startsWith(a + ' ')));
        best = res.find(f => f.vote_count >= 5 && (low(f.name) === low(title) || low(f.original_name) === low(title)))
          || res.find(f => f.vote_count >= 30 && (near(f.name, title) || near(f.original_name, title)));
        cache[k] = best ? { r: Math.round(best.vote_average * 10) / 10, at: today, v: 2, id: 'tv' + best.id, t: best.original_name,
          y: +(best.first_air_date || '').slice(0, 4) || 0, g: (best.genre_ids || []).map(i => tvGenres[i]).filter(Boolean).slice(0, 3),
          o: (best.overview || '').slice(0, 400), p: best.poster_path || '', s: 1 } : { r: null, at: today };
        if (best) hit++;
        continue;
      }
      for (const y of [year, year - 1, year + 1]) {
        // Czech films have few TMDB votes: an exact title match needs only 2, anything else 15
        const res = await ask(`query=${encodeURIComponent(title)}&primary_release_year=${y}`), low = t => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();   // 'Doblba' = 'Doblba!'
        best = res.find(f => f.vote_count >= 2 && (low(f.title) === low(title) || low(f.original_title) === low(title))) || res.find(f => f.vote_count >= 15);
        if (best) break;
      }
      cache[k] = best ? { r: Math.round(best.vote_average * 10) / 10, at: today, id: best.id, t: best.original_title,
        y: +(best.release_date || '').slice(0, 4) || year, g: (best.genre_ids || []).map(i => genres[i]).filter(Boolean).slice(0, 3),
        o: (best.overview || '').slice(0, 400), p: best.poster_path || '' } : { r: null, at: today, v: 3 };
      if (best) hit++;
    }
  }));
  for (const k in cache) if (today - cache[k].at > 120) delete cache[k];      // forget films not seen for ~4 months
  const info = {};
  for (const [p, title, year] of films) {
    const c = cache[title + '|' + year]; if (!c || !c.r) continue;
    p[3] = c.r; p[4] = c.id;
    info[c.id] ??= { t: c.t, y: c.y, g: c.g, o: c.o, p: c.p };
  }
  for (const [p, title] of shows) {
    const c = cache['S|' + title]; if (!c || !c.r) continue;
    p[3] = c.r; p[4] = c.id;
    info[c.id] ??= { t: c.t, y: c.y, g: c.g, o: c.o, p: c.p, s: 1 };
  }
  fs.writeFileSync(cacheFile, JSON.stringify(cache));
  console.log(`ratings: ${films.length} film + ${shows.length} show slots, ${todo.size} looked up (${hit} found), cache ${Object.keys(cache).length}`);
  return info;
}
