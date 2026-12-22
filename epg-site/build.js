#!/usr/bin/env node
// Builds the data for https://epg.4xs.dev from the same free XMLTV feed as epg-build.js, but richer (5 days,
// descriptions, cast, episodes, stills) and only for the curated channels below.
// Run: node epg-site/build.js <outDir> [epg.json] [ratings.json] [feed.xml.gz]
//   guide.json    { generated, ch: [{ k, n, g, w, x: key in epg.json (the page's fallback) }], pr: { k: [[startMin, durMin, title, cat, %, tmdbId, ep, sub, year]] }, films }
//   d-<day>.json  { k: { startMin: [description, cast, director, country, genres, still] } }   day = UTC day number of the start
// epg.json (from epg-build.js) supplies the US / AU channels, ratings.json the TMDB ratings. No token needed here.
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const FEED = 'https://epgshare01.online/epgshare01/epg_ripper_CZ1.xml.gz';
const RAW = 'https://raw.githubusercontent.com/kotyzap/4XS-IPTV-Player/epg/';
const [outDir = 'data', epgFile, ratingsFile, feedFile] = process.argv.slice(2);

// Channels by group, in guide order. "Feed name=Shown name" where they differ.
const GROUPS = {
  cz: 'ČT1|ČT2|Nova|Prima|ČT24|CNN Prima News|ČT sport|ČT :D=ČT :D|ČT art|Nova Cinema|Nova Action|Nova Fun|Nova Krimi|Nova Lady|Prima Cool|Prima MAX|Prima Krimi|Prima LOVE|Prima ZOOM|Prima Show|Prima Star|Barrandov=TV Barrandov|Barrandov Kino=Kino Barrandov|Barrandov Krimi|Seznam.cz TV=Televize Seznam|DVTV Extra|Relax|Rebel|Noe=TV Noe|Praha TV|TV Brno 1|Polar=TV Polar|Jihočeská televize|Slovácko=TV Slovácko|Šlágr Originál|Šlágr Muzika|Retro Music|KVIFF.TV|Home TV',
  film: 'HBO|HBO2|HBO3|Cinemax|Cinemax 2|AXN|AXN Black|AXN White|AMC|Film+|Filmbox+ one=FilmBox+ One|Filmbox+ hits=FilmBox+ Hits|Filmbox+ emotion=FilmBox+ Emotion|Filmbox+ comedy=FilmBox+ Comedy|Filmbox+ love&crime=FilmBox+ Love & Crime|Filmbox+ festival=FilmBox+ Festival|Warner TV|Film Europe|Film Europe +|JOJ Cinema|CS Film|CS Horror|CS Mystery|Starmax Comedy|Starmax Family|Epic Drama|BBC First|13 Ulica|Canal+ Action|Canal+ Drama|Canal+ Crime|Canal+ Classics|Film Mánia|TCM',
  sport: 'Nova Sport 1|Nova Sport 2|Nova Sport 3|Nova Sport 4|Nova Sport 5|Nova Sport 6|Prima sport|Eurosport 1|Eurosport 2|Canal+ Sport|Canal+ Sport 2|Canal+ Sport 3|Canal+ Sport 4|Canal+ Sport 5|Canal+ Sport 6|Oneplay Sport 1|Oneplay Sport 2|Oneplay Sport 3|Oneplay Sport 4|Premier Sport 1|Premier Sport 2|Premier Sport 3|JOJ Šport|JOJ Šport 2|STVR Šport|Auto Motor Sport|Golf Channel|Extreme Sports|FightBox|Red Bull TV|Fast&Funbox HD=Fast & FunBox|Motorvision+',
  doc: 'Discovery Channel=Discovery|National Geographic HD=National Geographic|National Geographic Wild=Nat Geo Wild|Animal Planet|BBC Earth|History Channel=History|History2|CS History|Viasat History|Viasat Explore|Viasat Nature|Viasat True Crime|Crime and Investigation|ID=Investigation Discovery|TLC|HGTV|Food Network|Paprika=TV Paprika|Spektrum|Spektrum Home|Travel Channel|Travelxp 4K=Travelxp|DocuBox HD=DocuBox|Love Nature|CBS Reality|Fishing & Hunting|DISC. TURBO EXTRA(DTX)=DTX|NASA TV',
  kids: 'Nickelodeon|Nick Jr.|Nicktoons|Disney Channel|Disney Junior|Cartoon Network|Cartoonito|Minimax|Jim Jam|Ťuki=Ťuki TV|duck.tv|Baby TV|JOJKO',
  music: 'Óčko|Óčko Star|Óčko Expres|Óčko Black|Mezzo|Mezzo Live HD|MTV|MTV 80s|MTV 90s|MTV 00s|MTV Hits|MTV Live|Club MTV|DJazz|Stingray|360TuneBox|Rocková republika',
  news: 'CNN International|BBC World News=BBC News|Sky News|Al Jazeera=Al Jazeera English|Euronews|Deutsche Welle=DW English|France24 EN=France 24 English|Bloomberg=Bloomberg TV|CNBC Europe|NHK World TV=NHK World-Japan|TRT World|CGTN English|Arirang|KBS World|Newsmax TV',
  sk: 'Jednotka|Dvojka|STVR 24|Markíza|Doma|Dajto|Markíza KRIMI|Markíza KLASIK|JOJ|JOJ Plus|WAU|JOJ 24|JOJ KRIMI|JOJ Family|TA3|Prima SK|TV Lux=Lux|Senzi',
  pl: 'TVP1|TVP2|Polsat|TVN|TVN7|TV4|TV Puls|Puls 2|TVN24|TVP Info|Polsat News|TV Republika=TV Republika|Telewizja Republika=TV Republika|TVP Sport|TVP Kultura|TVP Historia|TVP Seriale|Polsat 2|Polsat Film|Polsat Sport|Kino Polska|Stopklatka TV=Stopklatka|TTV|TVN Turbo|TVS',
  de: 'Das Erste|ZDF|RTL|SAT1|PRO7=ProSieben|Kabel1=Kabel Eins|RTL2=RTL Zwei|VOX|3SAT|ARTE|ZDFneo|ZDFinfo|n-tv|Phoenix|tagesschau24|BR|MDR|WDR Fernsehen|NDR Fernsehen|SWR Fernsehen|SPORT1 (DSF)=Sport1|Kika|ORF1|ORF2|ORF3=ORF III|ATV (de)=ATV Austria',
  uk: 'BBC One|BBC Two|ITV|Channel 4|Channel 5|BBC Four|ITV2|ITV3|ITV4|E4 HD UK=E4|More 4|CBBC|Sky Atlantic HD UK=Sky Atlantic|Sky Sports News',
};
// From epg.json ("~key"), 48 h ahead, titles only
const US = { abcnewslive: 'ABC News Live', nbcnewsnow: 'NBC News NOW', cbsnews247: 'CBS News 24/7', livenowfromfox: 'LiveNOW from FOX', scrippsnews: 'Scripps News', usatoday: 'USA TODAY',
  todayallday: 'TODAY All Day', cheddarnews: 'Cheddar News', foxweather: 'Fox Weather', weathernation: 'WeatherNation', accuweathernow: 'AccuWeather NOW', cnbcuk: 'CNBC UK', reuterstv: 'Reuters TV', abcnewsaustralia: 'ABC News Australia' };

const key = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9+]+/g, '');   // keeps "+": Film Europe ≠ Film Europe +
const appKey = s => key(s).replace(/\+/g, '').replace(/(hd|fhd|uhd|sd|4k)$/, '');   // = key() in epg-build.js
const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const ts = s => { const m = (s || '').match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\s*([+-]\d\d)(\d\d)/); return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7]}:${m[8]}`) / 60000 : NaN; };
const tag = (x, t) => ent(((x.match(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || '').trim());
const tags = (x, t) => [...x.matchAll(new RegExp(`<${t}\\b[^>]*>([^<]*)`, 'g'))].map(m => ent(m[1]).trim()).filter(Boolean);
const NEWS = /^(zprávy|události|počasí|branky|hlavní zprávy|televizní noviny|televízne noviny|noviny|střepiny|interview|hydepark|168 hodin|otázky|krimi zprávy|krimi noviny|sportovní noviny|studio 6|studio čt|zpravodaj|regiony|newsroom|správy|wiadomości|panorama|teleexpress|fakty|wydarzenia|tagesschau|heute|tagesthemen|zeit im bild|zib|news|polední zprávy|reportéři)/i;

// one letter per programme: f film, s series, k kids, d documentary, n news, p sport, m music, '' other
function kind(grp, cats, title, ep, year, dur, name) {
  const c = cats.join(' ').toLowerCase();
  if (/sport|fotbal/.test(c) || ((grp === 'sport' || name === 'ČT sport') && !/dokument/.test(c))) return 'p';
  if (/dokument|přírodověd/.test(c)) return 'd';
  if (year && !ep && dur >= 65 && !/seriál|reality|soutěž|zábava|hudební/.test(c)) return 'f';
  if (grp === 'kids' || /děti|loutk|pohádka/.test(c)) return 'k';
  if (grp === 'news' || /zpráv/.test(c) || NEWS.test(title) || /^(ČT24|CNN Prima News|JOJ 24|TA3|STVR 24|TVN24|TVP Info|Polsat News|n-tv)$/.test(name)) return 'n';
  if (grp === 'music' || /hudební/.test(c)) return 'm';
  if (ep || /seriál|animovan/.test(c)) return 's';
  return grp === 'doc' ? 'd' : '';
}
const load = async (file, url) => { if (file) return JSON.parse(fs.readFileSync(file, 'utf8')); const r = await fetch(url); return r.ok ? r.json() : {}; };

(async () => {
  let gz;
  if (feedFile) gz = fs.readFileSync(feedFile);
  else { const r = await fetch(FEED); if (!r.ok) throw new Error('feed HTTP ' + r.status); gz = Buffer.from(await r.arrayBuffer()); }
  const xml = zlib.gunzipSync(gz).toString('utf8');
  const rates = await load(ratingsFile, RAW + 'ratings.json'), epg = await load(epgFile, RAW + 'epg.json');
  const watch = {};   // public streams → "Watch" link on iptv.4xs.dev
  for (const m of fs.readFileSync(path.join(__dirname, '..', 'channels.example.js'), 'utf8').matchAll(/\{ n:"([^"]+)", u:"([^"]+)"/g)) watch[key(m[1])] = m[2];

  const byName = {};   // name key → { id }
  for (const m of xml.matchAll(/<channel\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/channel>/g))
    for (const n of tags(m[2], 'display-name')) byName[key(n)] ??= { id: m[1] };

  const ch = [], byId = new Map(), missing = [];
  for (const [g, list] of Object.entries(GROUPS)) for (const e of list.split('|')) {
    const [feed, name = feed] = e.split('='), f = byName[key(feed)];
    if (!f) { missing.push(feed); continue; }
    if (byId.has(f.id)) continue;
    const c = { k: key(name), n: name, g, w: watch[key(name)], x: appKey(feed) };
    ch.push(c); byId.set(f.id, c);
  }

  const now = Date.now() / 60000, lo = now - 180, pr = {}, det = {}, films = {};
  for (const m of xml.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)) {
    const c = byId.get((m[1].match(/\bchannel="([^"]+)"/) || [])[1]); if (!c) continue;
    const s = ts((m[1].match(/\bstart="([^"]+)"/) || [])[1]), e = ts((m[1].match(/\bstop="([^"]+)"/) || [])[1]), x = m[2];
    if (!(e > lo) || !(e > s)) continue;
    const title = tag(x, 'title'), sub = tag(x, 'sub-title'), cats = tags(x, 'category'), ep = tag(x, 'episode-num'), year = +tag(x, 'date').slice(0, 4) || 0;
    const kd = kind(c.g, cats, title, ep, year, e - s, c.n);
    const r = kd === 'f' ? rates[title + '|' + year] : 'skd'.includes(kd || '-') ? rates['S|' + title] : null;
    const p = [s, e - s, title, kd, r?.r ? Math.round(r.r * 10) : 0, r?.r ? r.id : 0, ep, sub !== title ? sub : '', year];
    while (!p[p.length - 1]) p.pop();
    (pr[c.k] ||= []).push(p);
    if (r?.r) films[r.id] ??= { t: r.t, p: r.p || '' };
    let desc = tag(x, 'desc').replace(/\s+/g, ' ') || (r?.r && r.o) || '';
    if (desc.length > 700) desc = desc.slice(0, 700).replace(/\s\S*$/, '') + '…';
    const d = [desc, tags(x, 'actor').slice(0, 8).join(', '), tags(x, 'director').slice(0, 2).join(', '), tag(x, 'country'), [...new Set(cats)].slice(0, 3).join(', '), (x.match(/<icon src="([^"]+)"/) || [])[1] || ''];
    if (d.some(Boolean)) { while (!d[d.length - 1]) d.pop(); ((det[Math.floor(s / 1440)] ||= {})[c.k] ||= {})[s] = d; }
  }
  for (const [k, n] of Object.entries(US)) {
    const l = epg.ch?.['~' + k]; if (!l) { missing.push(n); continue; }
    ch.push({ k: '~' + k, n, g: 'us', w: watch[key(n)], x: '~' + k });
    pr['~' + k] = l.map(p => [Math.round(p[0] / 60), Math.round((p[1] - p[0]) / 60), p[2], 'n']);
  }
  // sort, drop duplicates, cut overlaps at the next start
  for (const k in pr) {
    const l = [...new Map(pr[k].map(p => [p[0], p])).values()].sort((a, b) => a[0] - b[0]);
    l.forEach((p, i) => { if (l[i + 1] && p[0] + p[1] > l[i + 1][0]) p[1] = l[i + 1][0] - p[0]; if (p[1] > 480) p[1] = 60; });   // 8 h+ = the feed's filler for a channel that is off air (ČT art by day)
    pr[k] = l;
  }
  const chans = ch.filter(c => pr[c.k]);
  if (chans.length < 100) throw new Error(`only ${chans.length} channels — feed looks broken, keeping the old guide`);
  fs.mkdirSync(outDir, { recursive: true });
  const put = (f, o) => { const s = JSON.stringify(o); fs.writeFileSync(path.join(outDir, f), s); console.log(f, (s.length / 1e6).toFixed(2) + ' MB', '→ gz', (zlib.gzipSync(s).length / 1e3 | 0) + ' kB'); };
  put('guide.json', { generated: Math.round(now * 60), days: Object.keys(det).map(Number), ch: chans, pr, films });
  for (const d in det) put(`d-${d}.json`, det[d]);
  const all = Object.values(pr).flat(), n = {}; for (const p of all) n[p[3] || '-'] = (n[p[3] || '-'] || 0) + 1;
  console.log(`${chans.length} channels, ${all.length} programmes`, n, `rated ${all.filter(p => p[4]).length}`);
  console.log('no feed channel:', missing.join(', ') || '–', '\nno programmes:', ch.filter(c => !pr[c.k]).map(c => c.n).join(', ') || '–');
})().catch(e => { console.error(e.message); process.exit(1); });
